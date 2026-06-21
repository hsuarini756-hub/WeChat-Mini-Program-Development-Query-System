// cloudfunctions/saveInvoiceHistory/index.js
// 依据：开发指南第 711 行 saveInvoiceHistory + 第 921 行"敏感字段不完整明文落库"
// 设计：写入时只存 hash + 脱敏展示值，明文号码不落库

const { buildResponse, CODES } = require('./utils/errorCodes');
const {
  HASH_VERSION,
  hashInvoiceCode,
  hashInvoiceNumber,
  hashCheckCode,
  hashOpenid,
  hashIdentityFragment,
  normalizePhonePrefix3,
  normalizePhoneSuffix4,
  normalizeNameInitial
} = require('./utils/hash');
const { maskInvoiceNumber, maskOpenid } = require('./utils/mask');
const { normalizeInvoiceDate, normalizeAmount, normalizeRegionCode } = require('./utils/normalize');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);

  if (!rateLimit({ key: `saveInvoiceHistory:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const invoice_number = String(body.invoice_number || '').trim();
  const invoice_date = normalizeInvoiceDate(body.invoice_date);
  const invoice_amount = normalizeAmount(body.invoice_amount);
  const region_code = normalizeRegionCode(body.region_code || '');

  if (!invoice_number || !invoice_date || invoice_amount === null || !region_code) {
    return buildResponse(CODES.INVALID_INVOICE_FIELDS, null);
  }

  const db = getDB();
  try {
    const rec = {
      openid_hash: hashOpenid(openid),
      openid_masked: maskOpenid(openid),
      invoice_code_hash: hashInvoiceCode(body.invoice_code || ''),
      invoice_code_hash_version: HASH_VERSION,
      invoice_number_hash: hashInvoiceNumber(invoice_number),
      invoice_number_hash_version: HASH_VERSION,
      invoice_number_masked: maskInvoiceNumber(invoice_number), // 仅展示用
      check_code_hash: hashCheckCode(body.check_code_last6 || ''),
      check_code_hash_version: HASH_VERSION,
      ...buildIdentityFragmentFields(body, region_code, body.period || ''),
      invoice_date,
      invoice_amount,
      region_code,
      region_name: body.region_name || '',
      period: String(body.period || ''),
      last_query_errcode: body.last_query_errcode || '',
      last_won: Boolean(body.last_won),
      tags: Array.isArray(body.tags) ? body.tags.slice(0, 20) : [],
      note: String(body.note || '').slice(0, 200),
      created_at: Date.now(),
      updated_at: Date.now(),
      deleted: false
      // ⚠️ 不存：原始 openid / invoice_code / invoice_number / check_code / 手机号片段 / 姓名首字明文
    };
    const r = await db.collection('invoice_histories').add({ data: rec });
    return buildResponse(CODES.OK, { id: r.id, created_at: rec.created_at });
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

function buildIdentityFragmentFields(body, region_code, period) {
  const phone_prefix3 = normalizePhonePrefix3(body.phone_prefix3);
  const phone_suffix4 = normalizePhoneSuffix4(body.phone_suffix4);
  const name_initial = normalizeNameInitial(body.name_initial);
  if (!phone_prefix3 && !phone_suffix4 && !name_initial) {
    return {
      identity_fragment_hash: '',
      identity_fragment_hash_version: HASH_VERSION,
      identity_fragment_provided: false,
      identity_fragment_deleted: false
    };
  }
  return {
    identity_fragment_hash: hashIdentityFragment({
      region_code,
      period,
      phone_prefix3,
      phone_suffix4,
      name_initial
    }),
    identity_fragment_hash_version: HASH_VERSION,
    identity_fragment_provided: true,
    identity_fragment_deleted: false
  };
}

