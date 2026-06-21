// cloudfunctions/autoMatchPendingInvoices/index.js
// 依据：开发指南第 738 行 autoMatchPendingInvoices
// 流程：遍历正式 lottery_results 中已审核的 invoice_number_hash，匹配 invoice_histories，
//      命中则写 user_hit_notifications；发送通知（通过 sendDrawNotifications）

const { buildResponse, CODES } = require('./utils/errorCodes');
const { normalizeRegionCode, normalizePeriod } = require('./utils/normalize');
const { maskInvoiceNumber } = require('./utils/mask');
const { getDB } = require('./utils/cloudbase');
const { authorizeAdminOrTask, getInternalTaskToken } = require('./utils/adminAuth');
const cloudbase = require('@cloudbase/node-sdk');

const BATCH_LOOKUP_SIZE = 100;

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const region_code = normalizeRegionCode(body.region_code || '');
  const periodObj = normalizePeriod(body.period);
  if (!region_code || !periodObj) return buildResponse(CODES.PARAM_INVALID, null);

  try {
    const db = getDB();
    const resultRes = await db.collection('lottery_results')
      .where({ region_code, period: periodObj.period, review_status: 'approved' })
      .limit(10000)
      .get();
    const results = resultRes.data || [];
    if (results.length === 0) return buildResponse(CODES.OK, { matched: 0, skipped: 'no_approved_results' });

    const now = Date.now();
    let matched = 0;

    for (let i = 0; i < results.length; i += BATCH_LOOKUP_SIZE) {
      const slice = results.slice(i, i + BATCH_LOOKUP_SIZE);
      const hashes = slice.map(x => x.invoice_number_hash).filter(Boolean);
      if (hashes.length === 0) continue;

      const hits = await db.collection('invoice_histories')
        .where({
          invoice_number_hash: db.command.in(hashes),
          region_code,
          period: periodObj.period,
          deleted: false
        })
        .limit(1000)
        .get();

      const histList = hits.data || [];
      for (const h of histList) {
        const item = slice.find(x => x.invoice_number_hash === h.invoice_number_hash);
        if (!item) continue;
        try {
          await db.collection('user_hit_notifications').add({
            data: {
              openid_hash: h.openid_hash || '',
              openid_masked: h.openid_masked,
              region_code,
              period: periodObj.period,
              invoice_number_masked: h.invoice_number_masked || maskInvoiceNumber(h.invoice_number_masked),
              invoice_number_hash: h.invoice_number_hash,
              prize_level: item.prize_level || '未注明',
              prize_amount: item.prize_amount || 0,
              sent: false,
              created_at: now
            }
          });
          await upsertPrizeRecord(db, {
            openid_hash: h.openid_hash || '',
            openid_masked: h.openid_masked,
            region_code,
            region_name: h.region_name || '',
            period: periodObj.period,
            invoice_number_hash: h.invoice_number_hash,
            invoice_number_masked: h.invoice_number_masked || maskInvoiceNumber(h.invoice_number_masked),
            prize_level: item.prize_level || '未注明',
            prize_amount: item.prize_amount || 0,
            source_result_id: item._id || '',
            now
          });
          matched++;
        } catch (e) { /* 去重可能重复插入 */ }
      }
    }

    // 触发通知推送
    try {
      const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
      await app.callFunction({
        name: 'sendDrawNotifications',
        data: { region_code, period: periodObj.period, task_token: body.task_token || getInternalTaskToken() }
      });
    } catch (e) { /* ignore */ }

    return buildResponse(CODES.OK, { matched });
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

async function upsertPrizeRecord(db, payload) {
  if (!payload.openid_hash || !payload.invoice_number_hash) return;
  const existing = await db.collection('user_prize_records')
    .where({
      openid_hash: payload.openid_hash,
      region_code: payload.region_code,
      period: payload.period,
      invoice_number_hash: payload.invoice_number_hash,
      deleted: false
    })
    .limit(1)
    .get();
  if (existing.data && existing.data[0]) return;
  await db.collection('user_prize_records').add({
    data: {
      openid_hash: payload.openid_hash,
      openid_masked: payload.openid_masked,
      region_code: payload.region_code,
      region_name: payload.region_name,
      period: payload.period,
      invoice_number_hash: payload.invoice_number_hash,
      invoice_number_masked: payload.invoice_number_masked,
      prize_level: payload.prize_level,
      prize_amount: Number(payload.prize_amount || 0),
      source_type: 'auto_match',
      source_result_id: payload.source_result_id,
      deleted: false,
      created_at: payload.now,
      updated_at: payload.now
    }
  });
}

