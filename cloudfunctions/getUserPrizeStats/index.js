// cloudfunctions/getUserPrizeStats/index.js
// 用户侧：返回当前中奖总金额、按地区中奖金额统计、中奖记录列表。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { hashOpenid } = require('./utils/hash');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `getUserPrizeStats:${openid}`, windowMs: 60000, max: 60 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const page = Math.max(1, parseInt(body.page, 10) || 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(body.pageSize, 10) || DEFAULT_PAGE_SIZE));
  const skip = (page - 1) * pageSize;
  const openid_hash = hashOpenid(openid);

  try {
    const db = getDB();
    const allRes = await db.collection('user_prize_records')
      .where({ openid_hash, deleted: false })
      .limit(10000)
      .get();
    const all = allRes.data || [];
    const total_prize_amount = round2(all.reduce((sum, x) => sum + Number(x.prize_amount || 0), 0));
    const regionMap = new Map();
    for (const x of all) {
      const key = x.region_code || 'unknown';
      const prev = regionMap.get(key) || {
        region_code: key,
        region_name: x.region_name || '',
        prize_amount: 0,
        record_count: 0
      };
      prev.prize_amount += Number(x.prize_amount || 0);
      prev.record_count += 1;
      if (!prev.region_name && x.region_name) prev.region_name = x.region_name;
      regionMap.set(key, prev);
    }
    const region_totals = Array.from(regionMap.values())
      .map(x => ({ ...x, prize_amount: round2(x.prize_amount) }))
      .sort((a, b) => b.prize_amount - a.prize_amount);

    const listRes = await db.collection('user_prize_records')
      .where({ openid_hash, deleted: false })
      .orderBy('prize_date', 'desc')
      .skip(skip)
      .limit(pageSize)
      .get();
    const records = (listRes.data || []).map(x => ({
      id: x._id,
      region_code: x.region_code,
      region_name: x.region_name,
      period: x.period,
      invoice_number_masked: x.invoice_number_masked,
      prize_level: x.prize_level,
      prize_amount: Number(x.prize_amount || 0),
      prize_date: x.prize_date,
      source_type: x.source_type,
      note: x.note || '',
      created_at: x.created_at
    }));

    return buildResponse(CODES.OK, {
      total_prize_amount,
      record_count: all.length,
      region_totals,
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


