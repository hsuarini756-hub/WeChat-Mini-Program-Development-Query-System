// cloudfunctions/saveProfitLedger/index.js
// 用户侧：保存一条花销/中奖/利润台账。利润 = 中奖金额 - 花销金额。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { maskOpenid } = require('./utils/mask');
const { normalizeAmount, normalizeInvoiceDate, normalizeRegionCode } = require('./utils/normalize');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `saveProfitLedger:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const record_date = normalizeInvoiceDate(body.record_date || body.date);
  const expense_amount = normalizeAmount(body.expense_amount);
  const prize_amount = normalizeAmount(body.prize_amount);
  if (!record_date) return buildResponse(CODES.PARAM_INVALID, null, '日期格式不正确');
  if (expense_amount === null) return buildResponse(CODES.PARAM_INVALID, null, '花销金额必须是数字');
  if (prize_amount === null) return buildResponse(CODES.PARAM_INVALID, null, '中奖金额必须是数字');

  const now = Date.now();
  const rec = {
    openid_hash: hashOpenid(openid),
    openid_masked: maskOpenid(openid),
    record_date,
    expense_amount,
    prize_amount,
    profit_amount: round2(prize_amount - expense_amount),
    ticket_count: Math.max(0, parseInt(body.ticket_count, 10) || 0),
    region_code: normalizeRegionCode(body.region_code || '') || '',
    region_name: String(body.region_name || '').slice(0, 50),
    note: String(body.note || '').slice(0, 200),
    deleted: false,
    created_at: now,
    updated_at: now
  };

  try {
    const db = getDB();
    const r = await db.collection('profit_ledger_records').add({ data: rec });
    return buildResponse(CODES.OK, { id: r.id, profit_amount: rec.profit_amount, record_date });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function round2(n) { return Math.round(Number(n || 0) * 100) / 100; }

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}


