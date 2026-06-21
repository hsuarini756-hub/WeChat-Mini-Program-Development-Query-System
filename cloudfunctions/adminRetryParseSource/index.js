// cloudfunctions/adminRetryParseSource/index.js
// 依据：开发指南第 729 行 adminRetryParseSource
// 行为：从 source_snapshots 取快照 → 重新触发 parseNoticeContent + parseAttachment → 创建新批次

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'reviewer')) return buildResponse(CODES.FORBIDDEN, null);

  const snapshot_id = String(body.snapshot_id || '');
  if (!snapshot_id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 snapshot_id');

  try {
    const db = getDB();
    const r = await db.collection('source_snapshots').doc(snapshot_id).get();
    const snap = r.data && r.data[0];
    if (!snap) return buildResponse(CODES.NOT_FOUND, null);

    // 触发重解析（同步等待结果，便于人工立刻看到）
    let parsed = null;
    try {
      const app = require('@cloudbase/node-sdk').init({ env: require('@cloudbase/node-sdk').SYMBOL_CURRENT_ENV });
      const fn = app.callFunction({ name: 'parseNoticeContent', data: { snapshot_id, admin_token: body.admin_token } });
      const res = await fn;
      parsed = res && res.result ? res.result : null;
    } catch (e) {
      parsed = { errcode: 'PARSE_FAILED', errmsg: e.message };
    }

    const now = Date.now();
    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminRetryParseSource',
      target: `source_snapshots:${snapshot_id}`,
      after: parsed, result: parsed && parsed.errcode === 'OK' ? 'reparsed' : 'failed',
      created_at: now
    });

    return buildResponse(parsed && parsed.errcode === 'OK' ? CODES.OK : CODES.PARSE_FAILED, parsed && parsed.data);
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

