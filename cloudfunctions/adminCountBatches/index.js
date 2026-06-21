// cloudfunctions/adminCountBatches/index.js
// 后台侧：统计自动导入批次数量。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'readonly')) return buildResponse(CODES.FORBIDDEN, null);

  const statuses = Array.isArray(body.statuses) ? body.statuses.map(String).filter(Boolean).slice(0, 20) : [];
  try {
    const db = getDB();
    let query = db.collection('auto_import_batches');
    if (statuses.length) query = query.where({ status: db.command.in(statuses) });
    const res = await query.count();
    return buildResponse(CODES.OK, { count: res.total || 0 });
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


