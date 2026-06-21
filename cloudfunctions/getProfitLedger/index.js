// cloudfunctions/getProfitLedger/index.js
// 用户侧：读取花销/中奖/利润台账，并返回汇总。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

const DEFAULT_PAGE_SIZE = 31;
const MAX_PAGE_SIZE = 100;

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `getProfitLedger:${openid}`, windowMs: 60000, max: 60 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const page = Math.max(1, parseInt(body.page, 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(body.pageSize, 10) || DEFAULT_PAGE_SIZE));
  const skip = (page - 1) * pageSize;
  const openid_hash = hashOpenid(openid);

  try {
    const db = getDB();
    const allRes = await db.collection('profit_ledger_records')
      .where({ openid_hash, deleted: false })
      .limit(10000)
      .get();
    const all = allRes.data || [];
    const summary = all.reduce((acc, x) => {
      acc.expense_amount += Number(x.expense_amount || 0);
      acc.prize_amount += Number(x.prize_amount || 0);
      acc.profit_amount += Number(x.profit_amount || 0);
      acc.ticket_count += Number(x.ticket_count || 0);
      return acc;
    }, { expense_amount: 0, prize_amount: 0, profit_amount: 0, ticket_count: 0 });

    const listRes = await db.collection('profit_ledger_records')
      .where({ openid_hash, deleted: false })
      .orderBy('record_date', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get();
    const records = (listRes.data || []).map(x => ({
      id: x._id,
      record_date: x.record_date,
      expense_amount: Number(x.expense_amount || 0),
      prize_amount: Number(x.prize_amount || 0),
      profit_amount: Number(x.profit_amount || 0),
      ticket_count: Number(x.ticket_count || 0),
      region_code: x.region_code || '',
      region_name: x.region_name || '',
      note: x.note || '',
      created_at: x.created_at
    }));

    return buildResponse(CODES.OK, {
      summary: {
        expense_amount: round2(summary.expense_amount),
        prize_amount: round2(summary.prize_amount),
        profit_amount: round2(summary.profit_amount),
        ticket_count: summary.ticket_count,
        record_count: all.length
      },
      records,
      page,
      pageSize,
      has_more: records.length === pageSize
    });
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


