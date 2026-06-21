// cloudfunctions/deletePrizeRecord/index.js
// 用户侧：删除某条中奖金额记录。软删除，不影响公开开奖结果数据。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `deletePrizeRecord:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }
  const body = parseBody(event);
  const id = String(body.id || '');
  if (!id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 id');

  try {
    const db = getDB();
    const r = await db.collection('user_prize_records').doc(id).get();
    const rec = r.data && r.data[0];
    if (!rec) return buildResponse(CODES.NOT_FOUND, null);
    if (rec.openid_hash !== hashOpenid(openid)) return buildResponse(CODES.FORBIDDEN, null);
    await db.collection('user_prize_records').doc(id).update({
      deleted: true,
      deleted_at: Date.now(),
      updated_at: Date.now()
    });
    return buildResponse(CODES.OK, { id });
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


