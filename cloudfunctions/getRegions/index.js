const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const fallbackRegions = require('./utils/regionsFallback');
const {
  buildPilotFallbackRegions,
  decoratePilotRegion,
  isPilotRegionCode,
  pilotSortIndex
} = require('./utils/pilotRegions');

exports.main = async () => {
  try {
    const db = getDB();
    const regionsRes = await db.collection('regions')
      .orderBy('sort_order', 'asc')
      .limit(500)
      .get();
    const rulesRes = await db.collection('lottery_rules').limit(500).get();
    const ruleMap = (rulesRes.data || []).reduce((map, item) => {
      if (item && item.region_code) map[item.region_code] = preferRule(map[item.region_code], item);
      return map;
    }, {});
    const regionMap = {};
    (regionsRes.data || []).forEach(item => {
      if (item && item.region_code && isPilotRegionCode(item.region_code)) {
        regionMap[item.region_code] = item;
      }
    });
    (rulesRes.data || []).forEach(rule => {
      if (!isVisibleRule(rule) || !isPilotRegionCode(rule.region_code)) return;
      if (regionMap[rule.region_code]) return;
      const fallback = findFallbackRegion(rule.region_code);
      regionMap[rule.region_code] = fallback || { region_code: rule.region_code };
    });

    const cloudList = Object.values(regionMap)
      .map(region => {
        const ownRule = ruleMap[region.region_code];
        const parentRule = region.region_code === '440300' ? null : (region.parent_code ? ruleMap[region.parent_code] : null);
        const rule = preferRule(ownRule, parentRule);
        const status = (rule && rule.program_status) || region.program_status || 'monitoring';
        const canQuery = Boolean(
          region.enabled !== false &&
          rule &&
          rule.enabled !== false &&
          ['active', 'manual_only'].includes(String(status || '').toLowerCase())
        );
        return decoratePilotRegion({
          ...region,
          draw_mode: displayDrawMode(region.region_code, rule && rule.draw_mode),
          program_status: status,
          can_query: canQuery,
          status_text: canQuery ? '可查询' : statusLabel(status),
          has_lottery_activity: Boolean(region.enabled !== false && isVisibleStatus(status))
        });
      })
      .filter(Boolean);

    return buildResponse(CODES.OK, { list: mergeRegionLists(fallbackLotteryRegions(), cloudList) });
  } catch (e) {
    return buildResponse(CODES.OK, { list: fallbackLotteryRegions(), fallback_reason: e.message });
  }
};

function findFallbackRegion(code) {
  return fallbackRegions.find(item => item.region_code === code) || null;
}

function preferRule(current, next) {
  if (!current) return next;
  return ruleRank(next) >= ruleRank(current) ? next : current;
}

function isVisibleRule(rule) {
  if (!rule || !rule.region_code || rule.enabled === false) return false;
  return isVisibleStatus(rule.program_status || '');
}

function isVisibleStatus(status) {
  return ['active', 'manual_only', 'monitoring'].includes(String(status || '').toLowerCase());
}

function statusLabel(status) {
  const value = String(status || '').toLowerCase();
  if (value === 'active' || value === 'manual_only') return '可查询';
  if (value === 'monitoring') return '待导入数据';
  if (value === 'paused') return '已暂停';
  return '待整理';
}

function ruleRank(rule) {
  const status = String((rule && rule.program_status) || '').toLowerCase();
  if (status === 'active') return 4;
  if (status === 'manual_only') return 3;
  if (status === 'paused') return 2;
  if (status === 'monitoring') return 1;
  return 0;
}

function displayDrawMode(regionCode, mode) {
  if (String(regionCode || '').trim() === '440300') {
    return 'instant';
  }
  return mode || '';
}

function fallbackLotteryRegions() {
  return buildPilotFallbackRegions();
}

function mergeRegionLists(baseList, cloudList) {
  const map = {};
  (baseList || []).forEach(item => {
    if (item && item.region_code) map[item.region_code] = { ...item };
  });
  (cloudList || []).forEach(item => {
    if (!item || !item.region_code || !isPilotRegionCode(item.region_code)) return;
    map[item.region_code] = {
      ...(map[item.region_code] || {}),
      ...item
    };
  });

  return Object.keys(map)
    .map(code => decoratePilotRegion(map[code]))
    .filter(Boolean)
    .sort((a, b) => {
      const ai = pilotSortIndex(a.region_code);
      const bi = pilotSortIndex(b.region_code);
      if (ai !== bi) return ai - bi;
      return String(a.region_code).localeCompare(String(b.region_code));
    });
}
