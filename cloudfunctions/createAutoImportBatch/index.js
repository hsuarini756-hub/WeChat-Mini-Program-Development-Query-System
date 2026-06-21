// cloudfunctions/createAutoImportBatch/index.js
// 依据：开发指南第 737 行 createAutoImportBatch
// 流程：写入 auto_import_batches（status=pending_review）。
// 注意：未审核批次不得触发 autoMatchPendingInvoices，审核导入正式结果后才匹配用户历史。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { normalizeRegionCode, normalizePeriod } = require('./utils/normalize');
const { hashInvoiceNumber } = require('./utils/hash');
const { maskInvoiceNumber } = require('./utils/mask');
const { getDB } = require('./utils/cloudbase');
const { authorizeAdminOrTask } = require('./utils/adminAuth');

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const region_code = normalizeRegionCode(body.region_code || '');
  const periodObj = normalizePeriod(body.period);
  const items = Array.isArray(body.items) ? body.items : [];
  const snapshot_id = String(body.snapshot_id || '');

  if (!region_code || !periodObj || items.length === 0) {
    return buildResponse(CODES.PARAM_INVALID, null, '参数缺失');
  }

  try {
    const db = getDB();
    // 同一 region+period 已存在 pending_review 批次则不重复
    const existing = await db.collection('auto_import_batches')
      .where({ region_code, period: periodObj.period, status: 'pending_review' }).limit(1).get();
    if (existing.data && existing.data[0]) {
      return buildResponse(CODES.OK, { batch_id: existing.data[0]._id, skipped: 'existing_pending' });
    }

    const enriched = items.map(it => {
      const invoiceNumber = String(it.invoice_number || '').trim();
      const { invoice_number, raw_invoice_number, ...rest } = it;
      return {
        ...rest,
        invoice_number_hash: it.invoice_number_hash || hashInvoiceNumber(invoiceNumber),
        invoice_number_masked: it.invoice_number_masked || maskInvoiceNumber(invoiceNumber)
      };
    });

    const now = Date.now();
    const auto_score = computeAutoScore(enriched);
    const rec = {
      region_code,
      period: periodObj.period,
      snapshot_id,
      items: enriched,
      candidate_count: enriched.length,
      auto_score,
      status: 'pending_review',
      created_at: now,
      updated_at: now
    };
    const r = await db.collection('auto_import_batches').add({ data: rec });

    return buildResponse(CODES.OK, { batch_id: r.id, candidate_count: enriched.length, auto_score });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function computeAutoScore(items) {
  if (items.length === 0) return 0;
  const withDate = items.filter(x => x.invoice_date).length;
  const withAmount = items.filter(x => x.invoice_amount != null).length;
  const avgLen = items.reduce((s, x) => s + String(x.invoice_number || x.invoice_number_masked || '').length, 0) / items.length;
  let s = 0.4;
  if (withDate / items.length > 0.7) s += 0.2;
  if (withAmount / items.length > 0.5) s += 0.2;
  if (avgLen >= 8 && avgLen <= 12) s += 0.2;
  return Math.min(1, s);
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

