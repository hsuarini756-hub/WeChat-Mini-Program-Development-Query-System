// cloudfunctions/savePrizeRecord/index.js
// 用户侧：保存一条中奖金额记录。用于用户后台展示累计中奖金额和按地区统计。
// 只保存 openid_hash、发票 hash 和脱敏展示值，不保存完整发票号。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { HASH_VERSION, hashInvoiceNumber, hashOpenid } = require('./utils/hash');
const { maskInvoiceNumber, maskOpenid } = require('./utils/mask');
const { normalizeAmount, normalizeInvoiceDate, normalizeRegionCode } = require('./utils/normalize');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `savePrizeRecord:${openid}`, windowMs: 60000, max: 20 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const region_code = normalizeRegionCode(body.region_code || '');
  const prize_amount = normalizeAmount(body.prize_amount);
  const prize_date = normalizeInvoiceDate(body.prize_date || body.date) || new Date().toISOString().slice(0, 10);
  const invoice_number = String(body.invoice_number || '').trim();
  const invoice_number_hash = body.invoice_number_hash || (invoice_number ? hashInvoiceNumber(invoice_number) : '');

  if (!region_code) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');
  if (prize_amount === null) return buildResponse(CODES.PARAM_INVALID, null, '中奖金额必须是数字');
  if (prize_amount < 0) return buildResponse(CODES.PARAM_INVALID, null, '中奖金额不能为负数');

  const now = Date.now();
  const rec = {
    openid_hash: hashOpenid(openid),
    openid_masked: maskOpenid(openid),
    region_code,
    region_name: String(body.region_name || '').slice(0, 50),
    period: String(body.period || '').slice(0, 30),
    invoice_number_hash,
    invoice_number_hash_version: invoice_number_hash ? HASH_VERSION : '',
    invoice_number_masked: body.invoice_number_masked || (invoice_number ? maskInvoiceNumber(invoice_number) : ''),
    prize_level: String(body.prize_level || '未注明').slice(0, 30),
    prize_amount,
    prize_date,
    source_type: String(body.source_type || 'manual').slice(0, 30),
    source_result_id: String(body.source_result_id || '').slice(0, 80),
    note: String(body.note || '').slice(0, 200),
    deleted: false,
    created_at: now,
    updated_at: now
  };

  try {
    const db = getDB();
    const r = await db.collection('user_prize_records').add({ data: rec });
    return buildResponse(CODES.OK, { id: r.id, prize_amount, prize_date });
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


