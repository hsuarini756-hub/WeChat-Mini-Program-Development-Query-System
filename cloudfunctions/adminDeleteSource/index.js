// cloudfunctions/adminDeleteSource/index.js
// 后台侧：软删除公开来源，保留审计线索。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'data_admin')) return buildResponse(CODES.FORBIDDEN, null);

  const source_id = String(body.source_id || body._id || '');
  if (!source_id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 source_id');

  try {
    const db = getDB();
    const r = await db.collection('official_sources').doc(source_id).get();
    const src = r.data && r.data[0];
    if (!src) return buildResponse(CODES.NOT_FOUND, null);

    const now = Date.now();
    const update = {
      enabled: false,
      deleted: true,
      deleted_at: now,
      updated_at: now
    };
    await db.collection('official_sources').doc(source_id).update(update);
    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminDeleteSource',
      target: `official_sources:${source_id}`,
      before: src,
      after: update,
      result: 'deleted',
      created_at: now
    });
    return buildResponse(CODES.OK, { id: source_id });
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


