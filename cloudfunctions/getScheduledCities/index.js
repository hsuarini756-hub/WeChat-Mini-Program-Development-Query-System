const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const fallbackRegions = require('./utils/regionsFallback');
const { PILOT_REGION_CODES, getPilotRegion } = require('./utils/pilotRegions');

const ACTIVE_STATUS = new Set(['active', 'manual_only']);
const SCHEDULED_MODES = new Set(['scheduled', 'hybrid']);
const DRAWN_STATUS = new Set(['drawn', 'published', 'imported', 'verified']);

exports.main = async (event) => {
  const body = parseBody(event);
  const limit = clamp(Number(body.limit || 10), 3, 30);

  try {
    const db = getDB();
    const rules = await fetchList(db, 'lottery_rules', 500);
    const activeRules = rules.filter(isScheduledLotteryRule);
    const activeCodes = activeRules.map(item => String(item.region_code || '').trim()).filter(Boolean);

    if (!activeCodes.length) {
      return buildResponse(CODES.OK, emptyPayload());
    }

    const [regions, periods] = await Promise.all([
      fetchList(db, 'regions', 500),
      fetchList(db, 'lottery_periods', 1200)
    ]);

    const regionMap = buildRegionMap(regions);
    const rulesByCode = activeRules.reduce((map, item) => {
      map[String(item.region_code || '').trim()] = item;
      return map;
    }, {});

    const periodsByRegion = periods
      .filter(item => item && activeCodes.includes(String(item.region_code || '').trim()) && !item.deleted)
      .reduce((map, item) => {
        const code = String(item.region_code || '').trim();
        if (!map[code]) map[code] = [];
        map[code].push(item);
        return map;
      }, {});

    const todayStart = startOfToday();
    const upcoming = [];
    const drawn = [];
    let remainingPeriodCount = 0;
    let drawnPeriodCount = 0;

    const displayEntries = buildDisplayEntries(activeCodes, rulesByCode, regionMap, periodsByRegion);

    displayEntries.forEach(entry => {
      const rule = entry.rule || {};
      const region = entry.region;
      const periodSourceCode = entry.periodSourceCode || region.region_code;
      if (!region) return;

      const regionPeriods = (periodsByRegion[periodSourceCode] || []).map(item => formatPeriod(item, region, rule, todayStart));
      if (!regionPeriods.length) return;

      const regionUpcoming = regionPeriods.filter(item => item.bucket === 'upcoming');
      const regionDrawn = regionPeriods.filter(item => item.bucket === 'drawn');
      remainingPeriodCount += regionUpcoming.length;
      drawnPeriodCount += regionDrawn.length;

      const nextPeriod = regionUpcoming
        .sort((a, b) => a.sort_value - b.sort_value)[0];
      if (nextPeriod) {
        nextPeriod.remaining_count = regionUpcoming.length;
        nextPeriod.remaining_text = `${regionUpcoming.length}期剩余`;
        upcoming.push(nextPeriod);
      }

      const latestDrawn = regionDrawn
        .sort((a, b) => b.sort_value - a.sort_value)[0];
      if (latestDrawn) drawn.push(latestDrawn);
    });

    upcoming.sort((a, b) => a.sort_value - b.sort_value);
    drawn.sort((a, b) => b.sort_value - a.sort_value);

    const payload = {
      total_count: displayEntries.length,
      upcoming_count: upcoming.length,
      drawn_count: drawn.length,
      remaining_period_count: remainingPeriodCount,
      drawn_period_count: drawnPeriodCount,
      upcoming: upcoming.slice(0, limit).map(stripSortValue),
      drawn: drawn.slice(0, limit).map(stripSortValue),
      updated_at: Date.now()
    };
    return buildResponse(CODES.OK, payload.drawn.length || payload.upcoming.length ? payload : emptyPayload());
  } catch (e) {
    const payload = emptyPayload();
    payload.fallback_reason = e.message || String(e);
    return buildResponse(CODES.OK, payload);
  }
};

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function buildDisplayEntries(activeCodes, rulesByCode, regionMap, periodsByRegion) {
  const entries = [];
  const seen = {};

  activeCodes.forEach(code => {
    const rule = rulesByCode[code] || {};
    const region = regionMap[code] || fallbackToRegion(fallbackRegions.find(item => item.region_code === code));
    addDisplayEntry(entries, seen, {
      region,
      rule,
      periodSourceCode: code
    });

    PILOT_REGION_CODES.forEach(childCode => {
      const child = getPilotRegion(childCode);
      if (!child || child.parent_code !== code) return;
      if (child.region_code === '440300') return;
      const directRule = rulesByCode[child.region_code];
      const hasDirectPeriods = Array.isArray(periodsByRegion[child.region_code]) && periodsByRegion[child.region_code].length > 0;
      if (directRule && isScheduledLotteryRule(directRule) && hasDirectPeriods) return;
      addDisplayEntry(entries, seen, {
        region: regionMap[child.region_code] || child,
        rule,
        periodSourceCode: code
      });
    });
  });

  return entries;
}

function addDisplayEntry(entries, seen, entry) {
  const code = entry && entry.region && String(entry.region.region_code || '').trim();
  if (!code || seen[code]) return;
  seen[code] = true;
  entries.push(entry);
}

async function fetchList(db, collectionName, limit) {
  try {
    const res = await db.collection(collectionName).limit(limit).get();
    return res.data || [];
  } catch (e) {
    return [];
  }
}

function isScheduledLotteryRule(rule) {
  if (!rule || !rule.region_code || rule.enabled === false) return false;
  const status = String(rule.program_status || '').toLowerCase();
  if (!ACTIVE_STATUS.has(status)) return false;
  if (String(rule.region_code || '').trim() === '440300' && String(rule.draw_mode || rule.lottery_mode || '').toLowerCase() === 'scheduled') {
    return false;
  }
  const mode = String(rule.draw_mode || rule.lottery_mode || 'scheduled').toLowerCase();
  return SCHEDULED_MODES.has(mode);
}

function buildRegionMap(regions) {
  const map = {};
  (regions || []).forEach(item => {
    if (!item || !item.region_code) return;
    map[String(item.region_code).trim()] = item;
  });
  fallbackRegions.forEach(item => {
    if (!map[item.region_code]) map[item.region_code] = fallbackToRegion(item);
  });
  return map;
}

function fallbackToRegion(item) {
  if (!item) return null;
  return {
    region_code: item.region_code,
    region_name: item.region_name,
    short_name: item.short_name || '',
    region_short: item.short_name || '',
    parent_code: item.parent_code || '',
    level: item.level || ''
  };
}

function formatPeriod(item, region, rule, todayStart) {
  const drawTime = toTime(item.draw_date);
  const drawn = isDrawnPeriod(item, drawTime, todayStart);
  const dateFrom = item.invoice_date_from || item.start_date || '未知';
  const dateTo = item.invoice_date_to || item.end_date || '未知';
  const drawDate = item.draw_date || '未知';
  const periodName = item.period_name || item.period || '未知期次';
  const drawMode = String(rule.draw_mode || rule.lottery_mode || 'scheduled').toLowerCase();
  const isPastPending = !drawn && drawTime && drawTime < todayStart;

  return {
    region_code: String(region.region_code || item.region_code || '').trim(),
    region_name: region.region_name || region.short_name || '',
    short_name: region.short_name || region.region_short || '',
    draw_mode: drawMode,
    draw_mode_text: drawMode === 'hybrid' ? '即时 + 定期' : '定期',
    query_method: item.query_method || queryMethod(rule),
    requires_phone_fragment: Boolean(item.requires_phone_fragment || rule.requires_phone_fragment),
    requires_name_initial: Boolean(item.requires_name_initial || rule.requires_name_initial),
    special_match_enabled: Boolean(item.query_method === 'identity' || item.requires_phone_fragment || rule.special_match_enabled),
    phone_prefix_length: safeLength(item.phone_prefix_length || rule.phone_prefix_length, 3),
    phone_suffix_length: safeLength(item.phone_suffix_length || rule.phone_suffix_length, 4),
    period: item.period || '',
    period_name: periodName,
    date_from: dateFrom,
    date_to: dateTo,
    draw_date: drawDate,
    date_range_text: `${dateFrom} 至 ${dateTo}`,
    status: item.status || '',
    status_text: drawn ? '已开奖' : (isPastPending ? '等待整理' : '即将开奖'),
    bucket: drawn ? 'drawn' : 'upcoming',
    sort_value: drawTime || periodSortValue(item) || 0
  };
}

function queryMethod(rule) {
  return (rule && (rule.special_match_enabled || rule.requires_phone_fragment || rule.requires_name_initial)) ? 'identity' : 'invoice';
}

function safeLength(value, fallback) {
  const n = Number(value || 0);
  return n > 0 && n <= 6 ? n : fallback;
}

function isDrawnPeriod(item, drawTime, todayStart) {
  const status = String(item.status || '').toLowerCase();
  if (DRAWN_STATUS.has(status)) return true;
  if (Number(item.result_count || 0) > 0) return true;
  return Boolean(drawTime && drawTime < todayStart && status === 'archived');
}

function stripSortValue(item) {
  const out = { ...item };
  delete out.sort_value;
  return out;
}

function emptyPayload() {
  return {
    total_count: 0,
    upcoming_count: 0,
    drawn_count: 0,
    remaining_period_count: 0,
    drawn_period_count: 0,
    upcoming: [],
    drawn: [],
    updated_at: Date.now()
  };
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function toTime(value) {
  if (!value || value === '未知') return 0;
  const text = String(value).replace(/\./g, '-').replace(/\//g, '-');
  const t = Date.parse(text);
  return Number.isFinite(t) ? t : 0;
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

function clamp(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}


