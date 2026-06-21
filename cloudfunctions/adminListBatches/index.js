// cloudfunctions/adminListBatches/index.js
// 后台侧：按状态列出自动导入批次。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'readonly')) return buildResponse(CODES.FORBIDDEN, null);

  const statuses = Array.isArray(body.statuses) ? body.statuses.map(String).filter(Boolean).slice(0, 20) : [];
  const limit = Math.min(100, Math.max(1, parseInt(body.limit, 10) || 50));

  try {
    const db = getDB();
    let query = db.collection('auto_import_batches');
    if (statuses.length) query = query.where({ status: db.command.in(statuses) });
    const res = await query.orderBy('created_at', 'desc').limit(limit).get();
    const list = (res.data || []).map(x => ({
      _id: x._id,
      region_code: x.region_code,
      period: x.period,
      detected_period: x.detected_period || x.period,
      status: x.status,
      candidate_count: x.candidate_count || 0,
      imported_count: x.imported_count || 0,
      rejected_count: x.rejected_count || 0,
      auto_score: x.auto_score || 0,
      source_snapshot_id: x.source_snapshot_id || x.snapshot_id || '',
      source_url: x.source_url || '',
      detected_draw_date: x.detected_draw_date || '',
      detected_claim_deadline: x.detected_claim_deadline || '',
      created_at: x.created_at,
      updated_at: x.updated_at
    }));
    return buildResponse(CODES.OK, list);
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


