const { buildResponse, CODES } = require('./utils/errorCodes');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');
const fallbackRegions = require('./utils/regionsFallback');
const { getPilotRegion } = require('./utils/pilotRegions');

exports.main = async (event) => {
  const body = parseBody(event);
  const regionCode = normalizeRegionCode(body.region_code || '');
  if (!regionCode) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');

  try {
    const db = getDB();
    const periodContext = await fetchPeriodsWithFallback(db, regionCode);
    const list = periodContext.periods
      .filter(item => !item.deleted)
      .map(formatPeriod)
      .sort((a, b) => b.sort_value - a.sort_value)
      .slice(0, 50)
      .map(stripSortValue);
    const finalList = list;

    return buildResponse(CODES.OK, {
      region_code: regionCode,
      query_region_code: periodContext.queryRegionCode,
      list: finalList,
      default_period: finalList[0] ? finalList[0].period : ''
    });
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

async function fetchPeriodsWithFallback(db, regionCode) {
  const exact = await fetchPeriods(db, regionCode);
  if (exact.length) return { queryRegionCode: regionCode, periods: exact };
  if (regionCode === '440300') return { queryRegionCode: regionCode, periods: [] };

  const fallback = fallbackRegions.find(item => item.region_code === regionCode);
  const pilot = getPilotRegion(regionCode);
  const pilotParentCode = pilot && pilot.parent_code;
  if (pilotParentCode) {
    const parentPeriods = await fetchPeriods(db, pilotParentCode);
    if (parentPeriods.length) return { queryRegionCode: pilotParentCode, periods: parentPeriods };
  }
  const parentCode = fallback && fallback.parent_code;
  if (!parentCode) return { queryRegionCode: regionCode, periods: [] };

  const parentPeriods = await fetchPeriods(db, parentCode);
  return { queryRegionCode: parentCode, periods: parentPeriods };
}

async function fetchPeriods(db, regionCode) {
  try {
    const res = await db.collection('lottery_periods')
      .where({ region_code: regionCode })
      .limit(100)
      .get();
    return res.data || [];
  } catch (e) {
    return [];
  }
}

function formatPeriod(item) {
  const dateFrom = item.invoice_date_from || item.start_date || '未知';
  const dateTo = item.invoice_date_to || item.end_date || '未知';
  const drawDate = item.draw_date || '未知';
  const periodName = item.period_name || item.period || '未知期次';
  return {
    region_code: item.region_code || '',
    period: item.period || '',
    period_name: periodName,
    date_from: dateFrom,
    date_to: dateTo,
    draw_date: drawDate,
    status: item.status || '',
    query_method: item.query_method || '',
    requires_phone_fragment: Boolean(item.requires_phone_fragment),
    requires_name_initial: Boolean(item.requires_name_initial),
    phone_prefix_length: safeLength(item.phone_prefix_length, 3),
    phone_suffix_length: safeLength(item.phone_suffix_length, 4),
    result_count: Number(item.result_count || 0),
    identity_result_count: Number(item.identity_result_count || 0),
    range_text: `${dateFrom} 至 ${dateTo}`,
    picker_text: `${periodName}｜${dateFrom} 至 ${dateTo}`,
    sort_value: periodSortValue(item)
  };
}

function safeLength(value, fallback) {
  const n = Number(value || 0);
  return n > 0 && n <= 6 ? n : fallback;
}

function stripSortValue(item) {
  const out = { ...item };
  delete out.sort_value;
  return out;
}

function periodSortValue(item) {
  const directDate = toTime(item.invoice_date_to || item.end_date || item.draw_date);
  if (directDate) return directDate;

  const year = Number(item.period_year || 0);
  const index = Number(item.period_index || 0);
  if (year) return year * 1000 + index;

  const text = String(item.period || '');
  const match = text.match(/(\d{4}).*?(\d{1,3})?/);
  if (!match) return 0;
  return Number(match[1]) * 1000 + Number(match[2] || 0);
}

function toTime(value) {
  if (!value || value === '未知') return 0;
  const t = Date.parse(String(value).replace(/\./g, '-').replace(/\//g, '-'));
  return Number.isFinite(t) ? t : 0;
}



