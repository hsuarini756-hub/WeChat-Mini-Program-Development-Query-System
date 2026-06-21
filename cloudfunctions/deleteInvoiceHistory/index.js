// cloudfunctions/deleteInvoiceHistory/index.js
// 依据：开发指南第 713 行 deleteInvoiceHistory + 第 920 行"历史记录能删除"
// 软删除：deleted=true；硬删除留给定期清理任务

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `deleteInvoiceHistory:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }
  const body = parseBody(event);
  const id = body.id;
  if (!id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 id');

  try {
    const db = getDB();
    // 先校验归属
    const r = await db.collection('invoice_histories').doc(id).get();
    const rec = r.data && r.data[0];
    if (!rec) return buildResponse(CODES.NOT_FOUND, null);
    if (rec.openid_hash !== hashOpenid(openid)) return buildResponse(CODES.FORBIDDEN, null);

    await db.collection('invoice_histories').doc(id).update({
      deleted: true,
      identity_fragment_deleted: true,
      deleted_at: Date.now()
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

