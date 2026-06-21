// cloudfunctions/getInvoiceHistory/index.js
// 依据：开发指南第 712 行 getInvoiceHistory
// 返回：脱敏后的历史列表（仅 invoice_number_masked / region 等非敏感字段）

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `getInvoiceHistory:${openid}`, windowMs: 60000, max: 60 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const page = Math.max(1, parseInt(body.page, 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(body.pageSize, 10) || DEFAULT_PAGE_SIZE));
  const skip = (page - 1) * pageSize;

  try {
    const db = getDB();
    const q = db.collection('invoice_histories')
      .where({ openid_hash: hashOpenid(openid), deleted: false })
      .orderBy('created_at', 'desc')
      .skip(skip)
      .limit(pageSize);
    const r = await q.get();
    const list = (r.data || []).map(x => ({
      id: x._id,
      invoice_number_masked: x.invoice_number_masked,
      invoice_date: x.invoice_date,
      invoice_amount: x.invoice_amount,
      region_code: x.region_code,
      region_name: x.region_name,
      last_query_errcode: x.last_query_errcode,
      last_won: x.last_won,
      tags: x.tags || [],
      note: x.note || '',
      created_at: x.created_at
    }));
    return buildResponse(CODES.OK, { list, page, pageSize, has_more: list.length === pageSize });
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

