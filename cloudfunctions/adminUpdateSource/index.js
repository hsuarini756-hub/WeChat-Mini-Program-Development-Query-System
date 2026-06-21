// cloudfunctions/adminUpdateSource/index.js
// 依据：开发指南第 730 行 adminUpdateSource
// 支持：URL、parser_module、enabled、source_type 等字段

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');

const ALLOWED_SOURCE_TYPE = new Set([
  'web_page', 'rss', 'sitemap', 'attachment_index', 'manual_upload', 'search_page',
  'official_website', 'wechat_mp', 'api', 'pdf_attach', 'gov_portal'
]);
const ALLOWED_VERIFY_STATUS = new Set(['pending', 'verified', 'rejected', 'unstable', 'captcha_required', 'login_required']);

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'data_admin')) return buildResponse(CODES.FORBIDDEN, null);

  const source_id = String(body.source_id || body._id || '');
  const region_code = normalizeRegionCode(body.region_code || '');
  const source_type = body.source_type || 'web_page';
  const verify_status = normalizeVerifyStatus(body.verify_status);
  const url = normalizeUrl(body.url || body.source_url || '');
  if (!source_id && !region_code) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');
  if (!source_id && !url) return buildResponse(CODES.PARAM_INVALID, null, '缺少来源 URL');
  if (body.source_type && !ALLOWED_SOURCE_TYPE.has(source_type)) return buildResponse(CODES.PARAM_INVALID, null, 'source_type 不合法');
  if (body.verify_status && !ALLOWED_VERIFY_STATUS.has(verify_status)) return buildResponse(CODES.PARAM_INVALID, null, 'verify_status 不合法');
  if ((body.url || body.source_url) && !url) return buildResponse(CODES.PARAM_INVALID, null, '来源 URL 必须是 https 地址');

  try {
    const db = getDB();
    const now = Date.now();

    if (source_id) {
      const r = await db.collection('official_sources').doc(source_id).get();
      const src = r.data && r.data[0];
      if (!src) return buildResponse(CODES.NOT_FOUND, null);
      const update = pickUpdate(body);
      const nextVerifyStatus = update.verify_status || src.verify_status || 'pending';
      if (update.enabled === true && nextVerifyStatus !== 'verified') update.enabled = false;
      await db.collection('official_sources').doc(source_id).update(update);
      await writeAudit(db, { admin_username: tokenInfo.username, action: 'adminUpdateSource', target: `official_sources:${source_id}`, before: src, after: update, result: 'updated', created_at: now });
      return buildResponse(CODES.OK, { id: source_id, result: 'updated' });
    } else {
      // 新建
      const insert = {
        region_code,
        source_name: String(body.source_name || body.name || '').slice(0, 100) || `${region_code}_default`,
        source_type,
        url,
        parser_module: String(body.parser_module || body.parser_type || '').slice(0, 100) || 'generic_html',
        check_frequency: String(body.check_frequency || 'daily').slice(0, 30),
        keywords: normalizeStringArray(body.keywords),
        exclude_keywords: normalizeStringArray(body.exclude_keywords),
        verify_status,
        enabled: body.enabled === true && verify_status === 'verified',
        source_priority: Number(body.source_priority || 10),
        health_status: 'unknown',
        last_check_at: 0,
        last_success_at: 0,
        created_at: now,
        updated_at: now
      };
      const r = await db.collection('official_sources').add({ data: insert });
      await writeAudit(db, { admin_username: tokenInfo.username, action: 'adminUpdateSource', target: `official_sources:new`, after: insert, result: 'created', created_at: now });
      return buildResponse(CODES.OK, { id: r.id, result: 'created' });
    }
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function pickUpdate(body) {
  const allowed = ['source_name', 'source_type', 'url', 'parser_module', 'check_frequency', 'enabled', 'health_status', 'verify_status', 'source_priority', 'requires_captcha', 'requires_login', 'min_check_interval_ms', 'keywords', 'exclude_keywords'];
  const u = { updated_at: Date.now() };
  const aliases = {
    name: 'source_name',
    source_url: 'url',
    parser_type: 'parser_module'
  };
  for (const [from, to] of Object.entries(aliases)) {
    if (from in body && !(to in body)) body[to] = body[from];
  }
  for (const k of allowed) if (k in body) u[k] = body[k];
  if ('url' in u) u.url = normalizeUrl(u.url);
  if ('source_name' in u) u.source_name = String(u.source_name || '').slice(0, 100);
  if ('parser_module' in u) u.parser_module = String(u.parser_module || '').slice(0, 100);
  if ('check_frequency' in u) u.check_frequency = String(u.check_frequency || '').slice(0, 30);
  if ('source_type' in u && !ALLOWED_SOURCE_TYPE.has(u.source_type)) delete u.source_type;
  if ('verify_status' in u) u.verify_status = normalizeVerifyStatus(u.verify_status);
  if ('keywords' in u) u.keywords = normalizeStringArray(u.keywords);
  if ('exclude_keywords' in u) u.exclude_keywords = normalizeStringArray(u.exclude_keywords);
  if (u.enabled === true && u.verify_status && u.verify_status !== 'verified') u.enabled = false;
  return u;
}

function normalizeVerifyStatus(value) {
  const v = String(value || 'pending').trim();
  return ALLOWED_VERIFY_STATUS.has(v) ? v : 'pending';
}

function normalizeUrl(value) {
  const s = String(value || '').trim().slice(0, 500);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return '';
    return u.toString();
  } catch (e) {
    return '';
  }
}

function normalizeStringArray(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(x => String(x).trim()).filter(Boolean).slice(0, 20);
  return String(value).split(/[,，]/).map(x => x.trim()).filter(Boolean).slice(0, 20);
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}


