// tests/security-smoke.test.js
// 快速校验反伪造、防逆向和审核高风险项。

const fs = require('fs');
const path = require('path');
const Module = require('module');

process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';
process.env.ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || 'test-admin-token-secret-only';
process.env.INTERNAL_TASK_TOKEN = process.env.INTERNAL_TASK_TOKEN || 'test-internal-task-token-only';

const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      getCloudInfo: () => ({ OPENID: 'trusted-openid', APPID: 'trusted-appid' }),
      init: () => ({
        database: () => ({
          command: {
            neq: (v) => ({ $ne: v }),
            in: (v) => ({ $in: v }),
            gt: (v) => ({ $gt: v })
          },
          collection: () => ({
            where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }) }),
            doc: () => ({ get: async () => ({ data: [] }), update: async () => ({}) }),
            add: async () => ({ id: 'mock-id' }),
            limit: () => ({ get: async () => ({ data: [] }) })
          })
        })
      })
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

const WORKSPACE = path.resolve(__dirname, '..');
const { getOpenid } = require('../utils/cloudbase');
const { authorizeAdminOrTask, signToken } = require('../utils/adminAuth');

const checks = [];
function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (e) {
    checks.push({ name, ok: false, err: e.message });
  }
}

check('getOpenid ignores forged event.openid', () => {
  const openid = getOpenid({ openid: 'forged-openid' }, {});
  if (openid !== 'trusted-openid') throw new Error(`expected trusted-openid, got ${openid}`);
});

check('internal task auth rejects missing token', () => {
  if (authorizeAdminOrTask({}, 'operator')) throw new Error('missing token should be rejected');
});

check('internal task auth accepts task token', () => {
  if (!authorizeAdminOrTask({ task_token: process.env.INTERNAL_TASK_TOKEN }, 'operator')) {
    throw new Error('task token should be accepted');
  }
});

check('admin token auth accepts signed operator token', () => {
  const token = signToken({
    username: 'op',
    role: 'operator',
    expiresAt: Date.now() + 60000
  }, process.env.ADMIN_TOKEN_SECRET);
  if (!authorizeAdminOrTask({ admin_token: token }, 'operator')) {
    throw new Error('signed admin token should be accepted');
  }
});

check('cloudfunctions do not trust event.openid directly', () => {
  const files = walk(path.join(WORKSPACE, 'cloudfunctions')).filter(f => f.endsWith('.js'));
  const offenders = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    if (/\bevent\s*&&\s*event\.openid\b|\bevent\.openid\b/.test(s)) offenders.push(path.relative(WORKSPACE, f));
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

check('user-facing cloudfunctions have rate limits', () => {
  const targets = [
    'login',
    'parseInvoice',
    'queryLottery',
    'saveInvoiceHistory',
    'getInvoiceHistory',
    'deleteInvoiceHistory',
    'savePrizeRecord',
    'getUserPrizeStats',
    'deletePrizeRecord',
    'saveProfitLedger',
    'getProfitLedger',
    'deleteProfitLedger',
    'submitFeedback',
    'subscribeDrawNotice',
    'trackAdEvent'
  ];
  const offenders = [];
  for (const name of targets) {
    const file = path.join(WORKSPACE, 'cloudfunctions', name, 'index.js');
    const s = fs.readFileSync(file, 'utf8');
    if (!/rateLimit\s*\(/.test(s)) offenders.push(name);
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

check('runtime code has no source map references', () => {
  const runtimeRoots = ['pages', 'admin', 'cloudfunctions', 'utils', 'common', 'parsers', 'db'].map(p => path.join(WORKSPACE, p));
  const files = runtimeRoots.flatMap(root => fs.existsSync(root) ? walk(root) : []).filter(f => /\.(js|wxml|wxss)$/.test(f));
  const offenders = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    if (/sourceMappingURL|["'`](?:[^"'`]+)?\.map(?:[?#][^"'`]*)?["'`]/.test(s)) {
      offenders.push(path.relative(WORKSPACE, f));
    }
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

check('frontend avoids sensitive permission and image upload APIs', () => {
  const files = walk(path.join(WORKSPACE, 'pages')).filter(f => /\.(js|wxml)$/.test(f));
  const patterns = [
    /getPhoneNumber/,
    /getUserProfile/,
    /wx\.authorize\s*\(/,
    /chooseImage\s*\(/,
    /chooseMedia\s*\(/,
    /uploadFile\s*\(/,
    /cloud\.uploadFile\s*\(/
  ];
  const offenders = [];
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    for (const p of patterns) {
      if (p.test(s)) offenders.push(path.relative(WORKSPACE, f));
    }
  }
  if (offenders.length) throw new Error([...new Set(offenders)].join(', '));
});

check('scan path parses invoice QR locally', () => {
  const indexJs = fs.readFileSync(path.join(WORKSPACE, 'pages', 'index', 'index.js'), 'utf8');
  if (/name\s*:\s*['"]parseInvoice['"]/.test(indexJs) || /raw_qr_text/.test(indexJs)) {
    throw new Error('pages/index/index.js sends invoice QR text to a cloud function');
  }
});

check('runtime code avoids high-risk review phrases', () => {
  const runtimeRoots = ['pages', 'admin', 'cloudfunctions', 'utils', 'common'].map(p => path.join(WORKSPACE, p));
  const files = runtimeRoots.flatMap(root => fs.existsSync(root) ? walk(root) : []).filter(f => /\.(js|json|wxml|wxss)$/.test(f));
  const requiredDisclaimer = '免责提示：本小程序仅人工整理各地税务局公开有奖发票活动公告，数据存在延迟、遗漏，查询结果仅供参考，不具备官方法律效力。发票真伪、兑奖资格请以当地税务大厅 / 国家税务总局官方渠道为准。本工具不提供发票核验、税务业务办理服务。';
  const banned = [
    '官方',
    '权威',
    '官方来源管理',
    '官方数据源',
    '税务局认证',
    '查验',
    '鉴定',
    '保真',
    '兑奖代办',
    '彩票',
    '兑奖代办',
    '中奖保证',
    '保证中奖',
    '一定能查到',
    '100% 准确',
    '100%准确',
    '政务平台',
    '核验'
  ];
  const offenders = [];
  for (const f of files) {
    let s = fs.readFileSync(f, 'utf8');
    s = s.split(requiredDisclaimer).join('');
    for (const word of banned) {
      if (s.includes(word)) offenders.push(`${path.relative(WORKSPACE, f)}:${word}`);
    }
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git'].includes(entry.name)) continue;
      out.push(...walk(abs));
    } else {
      out.push(abs);
    }
  }
  return out;
}

const failed = checks.filter(x => !x.ok);
console.log('========== SECURITY SMOKE ==========');
for (const c of checks) {
  console.log(`${c.ok ? '  ✓' : '  ✗'} ${c.name}${c.ok ? '' : '  ->  ' + c.err}`);
}
console.log('------------------------------------');
console.log(`security-smoke: ${checks.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
console.log('ALL GREEN ✓');
