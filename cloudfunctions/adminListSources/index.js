// cloudfunctions/adminListSources/index.js
// 后台侧：列出公开来源配置，供来源管理页使用。

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole } = require('./utils/adminAuth');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'readonly')) return buildResponse(CODES.FORBIDDEN, null);

  const region_code = normalizeRegionCode(body.region_code || '');
  const limit = Math.min(500, Math.max(1, parseInt(body.limit, 10) || 200));

  try {
    const db = getDB();
    let query = db.collection('official_sources').where({ deleted: db.command.neq(true) });
    if (region_code) query = db.collection('official_sources').where({ region_code, deleted: db.command.neq(true) });
    const res = await query.limit(limit).get();
    const list = (res.data || []).map(toViewModel);
    return buildResponse(CODES.OK, list);
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function toViewModel(x) {
  return {
    _id: x._id,
    name: x.source_name || x.name || '',
    source_name: x.source_name || x.name || '',
    region_code: x.region_code || '',
    source_url: x.url || x.source_url || '',
    url: x.url || x.source_url || '',
    parser_type: x.parser_module || x.parser_type || 'generic_html',
    parser_module: x.parser_module || x.parser_type || 'generic_html',
    check_frequency: x.check_frequency || 'daily',
    keywords: x.keywords || [],
    exclude_keywords: x.exclude_keywords || [],
    verify_status: x.verify_status || 'pending',
    enabled: x.enabled === true,
    health_status: x.health_status || 'unknown',
    last_check_at: x.last_check_at || 0,
    last_success_at: x.last_success_at || 0,
    last_error: x.last_error || '',
    updated_at: x.updated_at || 0
  };
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}


