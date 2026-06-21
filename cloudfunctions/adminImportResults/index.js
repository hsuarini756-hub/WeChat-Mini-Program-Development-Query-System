// Import manually reviewed winning results.
// Accepts admin_token(data_admin) or task_token. Plain invoice numbers are hashed
// before storage; phone fragments are stored only as an HMAC identity hash.

const { buildResponse, CODES } = require('./utils/errorCodes');
const { authorizeAdminOrTask, writeAudit } = require('./utils/adminAuth');
const {
  hashInvoiceCode,
  hashInvoiceNumber,
  hashCheckCode,
  hashIdentityFragment,
  normalizePhonePrefix3,
  normalizePhoneSuffix4,
  normalizeNameInitial
} = require('./utils/hash');
const { normalizeInvoiceDate, normalizeAmount, normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');
const cloudbase = require('@cloudbase/node-sdk');

exports.main = async (event) => {
  const body = parseBody(event);
  const auth = authorizeAdminOrTask(body, 'data_admin');
  if (!auth) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);

  const regionCode = normalizeRegionCode(body.region_code || '');
  const period = String(body.period || (body.period_meta && body.period_meta.period) || '').trim();
  const items = Array.isArray(body.winning_items) ? body.winning_items : [];

  if (!regionCode || !period) return buildResponse(CODES.PARAM_INVALID, null, 'missing region_code or period');
  if (!items.length) return buildResponse(CODES.PARAM_INVALID, null, 'winning_items is empty');
  if (items.length > 50000) return buildResponse(CODES.PARAM_INVALID, null, 'single batch limit is 50000 items');

  try {
    const db = getDB();
    const periodDoc = await ensurePeriod(db, regionCode, period, body.period_meta || body.period || {});
    const now = Date.now();
    let success = 0;
    let failed = 0;
    const failedDetails = [];

    for (let offset = 0; offset < items.length; offset += 1000) {
      const chunk = items.slice(offset, offset + 1000);
      const records = [];
      chunk.forEach((item, index) => {
        const built = buildResultRecord({
          item,
          regionCode,
          period,
          now,
          importBatchId: body.import_batch_id || '',
          publishedSource: body.published_source || `manual_import:${auth.username || auth.kind || 'task'}`
        });
        if (!built.ok) {
          failed += 1;
          failedDetails.push({ index: offset + index + 1, reason: built.reason });
          return;
        }
        records.push(built.record);
      });

      const added = await addRecords(db, 'lottery_results', records, failedDetails, offset);
      success += added.success;
      failed += added.failed;
    }

    await updatePeriodAfterImport(db, periodDoc, success, now);
    if (success > 0) {
      await activateRegionRule(db, {
        regionCode,
        drawMode: body.draw_mode || (body.period_meta && body.period_meta.draw_mode) || inferDrawMode(period),
        identityMode: items.some(isIdentityItem),
        ruleSummary: body.rule_summary || ''
      });
      await triggerPendingInvoiceMatch(regionCode, period, body.admin_token);
    }

    await writeAudit(db, {
      admin_username: auth.username || auth.kind || 'task',
      action: 'adminImportResults',
      target: `lottery_results:${regionCode}:${period}`,
      after: { success, failed },
      result: success > 0 ? 'imported' : 'failed',
      created_at: now
    });

    return buildResponse(success > 0 ? CODES.OK : CODES.IMPORT_FAILED, {
      region_code: regionCode,
      period,
      success,
      failed,
      failed_details: failedDetails.slice(0, 50)
    });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function buildResultRecord({ item, regionCode, period, now, importBatchId, publishedSource }) {
  const invoiceNumber = String(item.invoice_number || '').trim();
  const identityHash = buildIdentityHash(item, regionCode, period);
  if (!invoiceNumber && !identityHash) return { ok: false, reason: 'MISSING_MATCH_FIELD' };

  const invoiceDate = normalizeInvoiceDate(item.invoice_date) || 'unknown';
  const amount = item.invoice_amount === undefined || item.invoice_amount === null || item.invoice_amount === ''
    ? null
    : normalizeAmount(item.invoice_amount);
  if (item.invoice_amount !== undefined && item.invoice_amount !== null && item.invoice_amount !== '' && amount === null) {
    return { ok: false, reason: 'INVALID_AMOUNT' };
  }

  const prizeAmount = normalizeAmount(item.prize_amount);
  if (prizeAmount === null || prizeAmount < 0) return { ok: false, reason: 'INVALID_PRIZE_AMOUNT' };

  return {
    ok: true,
    record: {
      region_code: regionCode,
      period,
      invoice_code_hash: item.invoice_code ? hashInvoiceCode(item.invoice_code) : '',
      invoice_number_hash: invoiceNumber ? hashInvoiceNumber(invoiceNumber) : '',
      check_code_hash: item.check_code_last6 ? hashCheckCode(item.check_code_last6) : '',
      invoice_date: invoiceDate,
      invoice_amount: amount,
      prize_level: String(item.prize_level || 'prize').slice(0, 30),
      prize_amount: prizeAmount,
      is_full_match: item.is_full_match !== undefined ? Boolean(item.is_full_match) : Boolean(invoiceNumber),
      match_fields: Array.isArray(item.match_fields)
        ? item.match_fields.slice(0, 10)
        : (invoiceNumber ? ['invoice_number_hash'] : ['identity_fragment_hash']),
      published_source: String(item.published_source || publishedSource || 'manual_import').slice(0, 200),
      import_batch_id: String(item.import_batch_id || importBatchId || '').slice(0, 80),
      review_status: String(item.review_status || 'approved'),
      identity_fragment_hash: identityHash,
      identity_match_required: Boolean(identityHash || item.identity_match_required),
      deleted: false,
      created_at: now,
      updated_at: now
    }
  };
}

function buildIdentityHash(item, regionCode, period) {
  const phonePrefix = normalizePhonePrefix3(item.phone_prefix3);
  const phoneSuffix = normalizePhoneSuffix4(item.phone_suffix4);
  const nameInitial = normalizeNameInitial(item.name_initial);
  if (!phonePrefix && !phoneSuffix && !nameInitial) return '';
  return hashIdentityFragment({
    region_code: regionCode,
    period,
    phone_prefix3: phonePrefix,
    phone_suffix4: phoneSuffix,
    name_initial: nameInitial
  });
}

function isIdentityItem(item) {
  return Boolean(item && (item.phone_prefix3 || item.phone_suffix4 || item.name_initial));
}

async function ensurePeriod(db, regionCode, period, periodMeta) {
  const existing = await findOne(db, 'lottery_periods', { region_code: regionCode, period });
  if (existing) return existing;

  const now = Date.now();
  const meta = typeof periodMeta === 'object' && periodMeta ? periodMeta : {};
  const record = {
    region_code: regionCode,
    period,
    period_name: meta.period_name || period,
    invoice_date_from: normalizeDateOrUnknown(meta.invoice_date_from || meta.date_from || meta.start_date),
    invoice_date_to: normalizeDateOrUnknown(meta.invoice_date_to || meta.date_to || meta.end_date),
    draw_date: normalizeDateOrUnknown(meta.draw_date),
    status: meta.status || 'imported',
    result_count: 0,
    created_at: now,
    updated_at: now
  };
  const res = await db.collection('lottery_periods').add({ data: record });
  return { ...record, _id: res.id };
}

async function updatePeriodAfterImport(db, periodDoc, success, now) {
  if (!periodDoc || !periodDoc._id) return;
  await db.collection('lottery_periods').doc(periodDoc._id).update({
    status: success > 0 ? 'imported' : 'data_missing',
    result_count: Number(periodDoc.result_count || 0) + success,
    drawn_at: success > 0 ? now : (periodDoc.drawn_at || 0),
    updated_at: now
  });
}

async function activateRegionRule(db, { regionCode, drawMode, identityMode, ruleSummary }) {
  const now = Date.now();
  const existing = await findOne(db, 'lottery_rules', { region_code: regionCode });
  const patch = {
    region_code: regionCode,
    enabled: true,
    program_status: 'manual_only',
    draw_mode: normalizeDrawMode(drawMode),
    special_match_enabled: Boolean(identityMode),
    requires_phone_fragment: Boolean(identityMode),
    requires_name_initial: Boolean(identityMode),
    phone_prefix_length: 3,
    phone_suffix_length: 4,
    rule_summary: ruleSummary || 'Imported manually reviewed winning result data.',
    data_source_type: 'manual',
    auto_update_enabled: false,
    updated_at: now
  };
  if (existing && existing._id) {
    await db.collection('lottery_rules').doc(existing._id).update(patch);
    return;
  }
  await db.collection('lottery_rules').add({ data: { ...patch, created_at: now } });
}

async function addRecords(db, collectionName, records, failedDetails, offset) {
  if (!records.length) return { success: 0, failed: 0 };
  try {
    await db.collection(collectionName).add({ data: records });
    return { success: records.length, failed: 0 };
  } catch (e) {
    let success = 0;
    let failed = 0;
    for (let i = 0; i < records.length; i += 1) {
      try {
        await db.collection(collectionName).add({ data: records[i] });
        success += 1;
      } catch (inner) {
        failed += 1;
        failedDetails.push({ index: offset + i + 1, reason: 'IMPORT_FAILED' });
      }
    }
    return { success, failed };
  }
}

async function findOne(db, collectionName, where) {
  try {
    const res = await db.collection(collectionName).where(where).limit(1).get();
    return res.data && res.data[0] ? res.data[0] : null;
  } catch (e) {
    return null;
  }
}

async function triggerPendingInvoiceMatch(regionCode, period, adminToken) {
  try {
    const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
    await app.callFunction({ name: 'autoMatchPendingInvoices', data: { region_code: regionCode, period, admin_token: adminToken || '' } });
  } catch (e) {
    // Matching pending invoices is best-effort.
  }
}

function normalizeDateOrUnknown(value) {
  return normalizeInvoiceDate(value) || 'unknown';
}

function normalizeDrawMode(value) {
  const mode = String(value || '').toLowerCase();
  return ['instant', 'scheduled', 'hybrid'].includes(mode) ? mode : 'scheduled';
}

function inferDrawMode(period) {
  return String(period || '').startsWith('instant') ? 'instant' : 'scheduled';
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}
