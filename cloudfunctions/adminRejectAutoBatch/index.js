// cloudfunctions/adminRejectAutoBatch/index.js
// 依据：开发指南第 728 行 adminRejectAutoBatch
// 设计：驳回 = 标记 rejected + 写 notes；不下发到 lottery_results

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'reviewer')) return buildResponse(CODES.FORBIDDEN, null);

  const batch_id = String(body.batch_id || '');
  const reason = String(body.reason || '').slice(0, 500);
  if (!batch_id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 batch_id');

  try {
    const db = getDB();
    const r = await db.collection('auto_import_batches').doc(batch_id).get();
    const batch = r.data && r.data[0];
    if (!batch) return buildResponse(CODES.NOT_FOUND, null);
    if (batch.status !== 'pending_review') return buildResponse(CODES.CONFLICT, null, `当前状态 ${batch.status} 不可驳回`);

    const now = Date.now();
    await db.collection('auto_import_batches').doc(batch_id).update({
      status: 'rejected',
      reviewer: tokenInfo.username,
      reviewed_at: now,
      notes: reason || batch.notes || '',
      updated_at: now
    });

    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminRejectAutoBatch',
      target: `auto_import_batches:${batch_id}`,
      after: { reason, status: 'rejected' }, result: 'rejected',
      created_at: now
    });

    return buildResponse(CODES.OK, { id: batch_id, status: 'rejected' });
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

