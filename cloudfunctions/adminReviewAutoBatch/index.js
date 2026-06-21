// cloudfunctions/adminReviewAutoBatch/index.js
// 依据：开发指南第 727 行 adminReviewAutoBatch
// 流程：把 pending_review 的 auto_import_batches 标记为 approved，
//       然后把 batch.items 写入 lottery_results；更新期次状态为 drawn

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { hashInvoiceCode, hashInvoiceNumber, hashCheckCode } = require('./utils/hash');
const { normalizeInvoiceDate, normalizeAmount } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');
const cloudbase = require('@cloudbase/node-sdk');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'reviewer')) return buildResponse(CODES.FORBIDDEN, null);

  const batch_id = String(body.batch_id || '');
  if (!batch_id) return buildResponse(CODES.PARAM_INVALID, null, '缺少 batch_id');

  try {
    const db = getDB();
    const r = await db.collection('auto_import_batches').doc(batch_id).get();
    const batch = r.data && r.data[0];
    if (!batch) return buildResponse(CODES.NOT_FOUND, null);
    if (batch.status !== 'pending_review') return buildResponse(CODES.CONFLICT, null, `当前状态 ${batch.status} 不可审核`);

    const items = Array.isArray(batch.items) ? batch.items : [];
    let success = 0, failed = 0;
    const now = Date.now();
    const records = [];
    for (const it of items) {
      const number = String(it.invoice_number || '').trim();
      const invoiceNumberHash = it.invoice_number_hash || (number ? hashInvoiceNumber(number) : '');
      const date = normalizeInvoiceDate(it.invoice_date);
      const amount = normalizeAmount(it.invoice_amount);
      if (!invoiceNumberHash || !date || amount === null) { failed++; continue; }
      records.push({
        region_code: batch.region_code,
        period: batch.period,
        invoice_code_hash: hashInvoiceCode(it.invoice_code || ''),
        invoice_number_hash: invoiceNumberHash,
        check_code_hash: hashCheckCode(it.check_code_last6 || ''),
        invoice_date: date,
        invoice_amount: amount,
        prize_level: String(it.prize_level || '未注明'),
        prize_amount: Number(it.prize_amount || 0),
        is_full_match: Boolean(it.is_full_match),
        match_fields: Array.isArray(it.match_fields) ? it.match_fields.slice(0, 10) : ['invoice_number_hash'],
        published_source: `auto_batch:${batch._id}`,
        import_batch_id: batch._id,
        review_status: 'approved',
        created_at: now
      });
      success++;
    }

    if (records.length > 0) {
      try { await db.collection('lottery_results').add({ data: records }); }
      catch (e) {
        for (const r of records) {
          try { await db.collection('lottery_results').add({ data: r }); }
          catch (e2) { failed++; success--; }
        }
      }
    }

    await db.collection('auto_import_batches').doc(batch_id).update({
      status: success > 0 ? 'imported' : 'failed',
      reviewer: tokenInfo.username,
      reviewed_at: now,
      imported_count: success,
      rejected_count: failed,
      updated_at: now
    });

    // 同步期次状态
    const periodRes = await db.collection('lottery_periods').where({ region_code: batch.region_code, period: batch.period }).limit(1).get();
    if (periodRes.data && periodRes.data[0]) {
      await db.collection('lottery_periods').doc(periodRes.data[0]._id).update({
        status: success > 0 ? 'imported' : 'data_missing',
        drawn_at: success > 0 ? now : 0,
        updated_at: now
      });
    }

    if (success > 0) {
      try {
        const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
        await app.callFunction({ name: 'autoMatchPendingInvoices', data: { region_code: batch.region_code, period: batch.period, admin_token: body.admin_token } });
      } catch (e) { /* ignore notification trigger failure */ }
    }

    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminReviewAutoBatch',
      target: `auto_import_batches:${batch_id}`,
      after: { success, failed }, result: success > 0 ? 'approved' : 'failed',
      created_at: now
    });

    return buildResponse(CODES.OK, { imported: success, failed });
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


