const crypto = require('crypto');
const cloudbase = require('@cloudbase/node-sdk');

const SAMPLE_CHECKS = [
  {
    key: 'guangdong_95581455',
    label: '广东省 95581455',
    region_code: '440000',
    period: 'gd-2022-07-08',
    invoice_number: '95581455',
    expected_prize_amount: 100000
  },
  {
    key: 'shanghai_79300534',
    label: '上海市 79300534',
    region_code: '310000',
    period: 'sh-2020-06-05',
    invoice_number: '79300534'
  }
];

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorize(body)) {
    return response('ADMIN_AUTH_FAILED', '鉴权失败，请传 setup_token/admin_token/task_token', null);
  }

  const db = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV }).database();
  const data = {
    counts: {},
    checks: {},
    samples: [],
    deploy_hints: []
  };

  try {
    const scheduledRequired = body.scheduled_required === true || body.strict_scheduled === true;
    data.counts.regions = await countCollection(db, 'regions');
    data.counts.lottery_rules = await countCollection(db, 'lottery_rules');
    data.counts.lottery_periods = await countCollection(db, 'lottery_periods');
    data.counts.lottery_results = await countCollection(db, 'lottery_results');
    data.counts.lottery_result_shards = await countCollection(db, 'lottery_result_shards');
    data.counts.user_prize_records = await countCollection(db, 'user_prize_records');
    data.counts.profit_ledger_records = await countCollection(db, 'profit_ledger_records');

    const shenzhenRule = await findOne(db, 'lottery_rules', { region_code: '440300' });
    data.checks.shenzhen_instant = Boolean(shenzhenRule && shenzhenRule.draw_mode === 'instant');
    data.checks.region_count_ok = data.counts.regions >= 50;
    data.checks.rule_count_ok = data.counts.lottery_rules >= 48;
    data.checks.period_count_ok = data.counts.lottery_periods >= 4;
    data.checks.result_count_ok = data.counts.lottery_results >= 313;
    data.scheduled_checks = {
      scheduled_period_count_ok: data.counts.lottery_periods >= 139,
      scheduled_shard_count_ok: data.counts.lottery_result_shards >= 88306
    };
    if (scheduledRequired) {
      data.checks.scheduled_period_count_ok = data.scheduled_checks.scheduled_period_count_ok;
      data.checks.scheduled_shard_count_ok = data.scheduled_checks.scheduled_shard_count_ok;
    }

    data.samples = await Promise.all(SAMPLE_CHECKS.map(item => checkSample(db, item)));
    data.checks.samples_ok = data.samples.every(item => item.found && item.prize_amount_ok !== false);

    if (!data.checks.region_count_ok) data.deploy_hints.push('regions 数量不足：请重新部署 adminSeedDatabase 并运行 refresh_seed。');
    if (!data.checks.rule_count_ok) data.deploy_hints.push('lottery_rules 数量不足：请重新运行种子导入。');
    if (!data.checks.period_count_ok) data.deploy_hints.push('lottery_periods 数量不足：期次种子未导入或导入到其他云环境。');
    if (!data.checks.result_count_ok) data.deploy_hints.push('lottery_results 数量不足：真实明细种子未导入。');
    if (!data.checks.shenzhen_instant) data.deploy_hints.push('深圳规则不是即时开奖：请重新运行 refresh_seed 或 purge_demo_data。');
    if (!data.checks.samples_ok) data.deploy_hints.push('样例号码未命中：请确认 INVOICE_HASH_SECRET 与导入时一致，并重新导入。');

    if (scheduledRequired && !data.scheduled_checks.scheduled_period_count_ok) data.deploy_hints.push('lottery_periods scheduled import count is below 139; scheduled metadata is not fully imported to this cloud environment.');
    if (scheduledRequired && !data.scheduled_checks.scheduled_shard_count_ok) data.deploy_hints.push('lottery_result_shards count is below 88306; scheduled result shard import is not complete.');

    const ok = Object.keys(data.checks).every(key => data.checks[key] === true);
    return response(ok ? 'OK' : 'CHECK_FAILED', ok ? '自检通过' : '自检发现问题', data);
  } catch (e) {
    data.error = e.message || String(e);
    return response('INTERNAL', data.error, data);
  }
};

async function countCollection(db, collectionName) {
  try {
    const collection = db.collection(collectionName);
    if (collection && typeof collection.count === 'function') {
      try {
        const counted = await collection.count();
        if (Number.isFinite(Number(counted.total))) return Number(counted.total);
      } catch (countError) {
        // Fall through for SDKs or test doubles without count support.
      }
    }
    const query = collection && typeof collection.where === 'function' ? collection.where({}) : collection;
    if (query && typeof query.count === 'function') {
      try {
        const counted = await query.count();
        if (Number.isFinite(Number(counted.total))) return Number(counted.total);
      } catch (countError) {
        // Fall through for SDKs or test doubles without count support.
      }
    }
    const res = await collection.limit(10000).get();
    return (res.data || []).filter(item => !item.deleted).length;
  } catch (e) {
    return 0;
  }
}

async function findOne(db, collectionName, where) {
  try {
    const res = await db.collection(collectionName).where(where).limit(1).get();
    return res.data && res.data[0] ? res.data[0] : null;
  } catch (e) {
    return null;
  }
}

async function checkSample(db, sample) {
  const out = {
    key: sample.key,
    label: sample.label,
    region_code: sample.region_code,
    period: sample.period,
    found: false
  };

  let invoiceNumberHash = '';
  try {
    invoiceNumberHash = hashInvoiceNumber(sample.invoice_number);
  } catch (e) {
    out.error = e.message || String(e);
    return out;
  }

  const result = await findOne(db, 'lottery_results', {
    region_code: sample.region_code,
    period: sample.period,
    invoice_number_hash: invoiceNumberHash
  });
  if (!result || result.deleted) return out;

  out.found = true;
  out.prize_level = result.prize_level || '';
  out.prize_amount = Number(result.prize_amount || 0);
  if (sample.expected_prize_amount !== undefined) {
    out.prize_amount_ok = out.prize_amount === Number(sample.expected_prize_amount);
  }
  return out;
}

function hashInvoiceNumber(number) {
  return hmacHex('invoice_number|' + normalize(number));
}

function hmacHex(input) {
  const secret = process.env.INVOICE_HASH_SECRET
    || process.env.SERVER_SECRET
    || process.env.INVOICE_HASH_SALT;
  if (!secret || String(secret).length < 16) {
    throw new Error('缺少 INVOICE_HASH_SECRET，样例号码无法校验');
  }
  return crypto.createHmac('sha256', String(secret)).update(String(input)).digest('hex');
}

function normalize(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—，,、_]+/g, '');
}

function authorize(body) {
  const setupToken = process.env.SETUP_TOKEN || process.env.ADMIN_SEED_TOKEN || process.env.ADMIN_TOKEN || '';
  if (setupToken && body && String(body.setup_token || '') === String(setupToken)) return true;
  if (verifyTaskToken(body && body.task_token)) return true;
  return Boolean(verifyAdminToken(body && body.admin_token));
}

function verifyTaskToken(token) {
  const expected = process.env.INTERNAL_TASK_TOKEN || '';
  return safeEqual(token, expected);
}

function verifyAdminToken(token) {
  const secret = process.env.ADMIN_TOKEN_SECRET || '';
  if (!token || !secret || String(secret).length < 16) return null;
  let raw;
  try {
    raw = Buffer.from(String(token), 'base64url').toString('utf8');
  } catch (e) {
    return null;
  }
  const parts = raw.split('|');
  if (parts.length !== 4) return null;
  const [username, role, expiresAt, sig] = parts;
  if (Number(expiresAt) < Date.now()) return null;
  const expected = crypto.createHmac('sha256', String(secret)).update(`${username}|${role}|${expiresAt}`).digest('hex');
  if (!safeEqual(sig, expected)) return null;
  if (!['data_admin', 'super_admin', 'super'].includes(role)) return null;
  return { username, role };
}

function safeEqual(a, b) {
  if (!a || !b) return false;
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function response(errcode, errmsg, data) {
  return {
    errcode,
    errmsg,
    data,
    timestamp: Date.now()
  };
}
