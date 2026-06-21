// cloudfunctions/adminCreatePeriod/index.js
// 依据：开发指南第 724 行 adminCreatePeriod
// 校验：region_code + period 唯一；按指南期次状态写入

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { normalizeRegionCode, normalizePeriod, normalizeInvoiceDate } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');

const ALLOWED_STATUS = new Set(['pending', 'detected', 'parsing', 'parsed', 'published', 'imported', 'verified', 'failed', 'archived', 'drawn', 'data_missing']);

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'data_admin')) return buildResponse(CODES.FORBIDDEN, null);

  const region_code = normalizeRegionCode(body.region_code || '');
  const periodObj = normalizePeriod(body.period);
  const draw_date = normalizeOptionalDate(body.draw_date);
  const invoice_date_from = normalizeOptionalDate(body.invoice_date_from);
  const invoice_date_to   = normalizeOptionalDate(body.invoice_date_to);
  const status = body.status || 'pending';

  if (!region_code) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');
  if (!periodObj) return buildResponse(CODES.PARAM_INVALID, null, 'period 不合法');
  if (!draw_date) return buildResponse(CODES.PARAM_INVALID, null, 'draw_date 不合法');
  if (!ALLOWED_STATUS.has(status)) return buildResponse(CODES.PARAM_INVALID, null, 'status 不合法');

  try {
    const db = getDB();
    const existing = await db.collection('lottery_periods').where({ region_code, period: periodObj.period }).limit(1).get();
    if (existing.data && existing.data[0]) {
      return buildResponse(CODES.REGION_RULE_CONFLICT, null, '期次已存在');
    }

    const now = Date.now();
    const rec = {
      region_code,
      period: periodObj.period,
      period_name: String(body.period_name || body.period || periodObj.period).slice(0, 50),
      period_year: periodObj.period_year,
      period_index: periodObj.period_index,
      period_half: periodObj.period_half,
      draw_date,
      invoice_date_from,
      invoice_date_to,
      status,
      drawn_at: ['drawn', 'published', 'imported', 'verified'].includes(status) ? now : 0,
      created_at: now,
      updated_at: now
    };
    const r = await db.collection('lottery_periods').add({ data: rec });
    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminCreatePeriod',
      target: `lottery_periods:${region_code}:${rec.period}`,
      after: rec, result: 'created',
      created_at: now
    });
    return buildResponse(CODES.OK, { id: r.id, period: rec.period });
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

function normalizeOptionalDate(value) {
  if (value === undefined || value === null || value === '') return '未知';
  const s = String(value).trim();
  if (!s || s === '未知' || /^unknown$/i.test(s)) return '未知';
  return normalizeInvoiceDate(s);
}

