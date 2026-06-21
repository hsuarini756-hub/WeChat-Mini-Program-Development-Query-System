// cloudfunctions/adminListRunLogs/index.js
// 后台侧：列出自动任务运行日志。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'readonly')) return buildResponse(CODES.FORBIDDEN, null);

  const limit = Math.min(100, Math.max(1, parseInt(body.limit, 10) || 50));
  const where = {};
  if (body.function) where.function = String(body.function).slice(0, 80);
  if (body.status) where.status = String(body.status).slice(0, 30);

  try {
    const db = getDB();
    let query = db.collection('auto_run_logs');
    if (Object.keys(where).length) query = query.where(where);
    const res = await query.orderBy('created_at', 'desc').limit(limit).get();
    return buildResponse(CODES.OK, res.data || []);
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


