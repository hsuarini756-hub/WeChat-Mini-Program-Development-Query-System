// cloudfunctions/adminGetBatch/index.js
// 后台侧：读取自动导入批次详情和候选行。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'reviewer')) return buildResponse(CODES.FORBIDDEN, null);

  const batch_id = String(body.batch_id || '');
  if (!batch_id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 batch_id');

  try {
    const db = getDB();
    const r = await db.collection('auto_import_batches').doc(batch_id).get();
    const batch = r.data && r.data[0];
    if (!batch) return buildResponse(CODES.NOT_FOUND, null);
    const rows = (batch.items || []).map((x, i) => ({
      _id: x._id || `row_${i}`,
      invoice_number_masked: x.invoice_number_masked || '',
      invoice_number_hash: x.invoice_number_hash || '',
      invoice_date: x.invoice_date || '',
      invoice_amount: x.invoice_amount == null ? null : Number(x.invoice_amount),
      prize_level: x.prize_level || '',
      prize_amount: x.prize_amount == null ? null : Number(x.prize_amount),
      auto_score: x.auto_score || 0,
      identity_fragment_hash: x.identity_fragment_hash || '',
      identity_match_required: x.identity_match_required === true
    }));
    return buildResponse(CODES.OK, { batch, rows });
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


