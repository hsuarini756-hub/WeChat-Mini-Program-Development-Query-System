// cloudfunctions/getRegionDetail/index.js
// 依据：开发指南第 715 行 getRegionDetail
// 返回：地区基础信息 + 抽奖规则（不含敏感内部字段）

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
    const region = await fetchRegion(db, regionCode) || fallbackToRegion(findFallbackRegion(regionCode));
    if (!region) return buildResponse(CODES.REGION_NOT_FOUND, null);

    const context = await resolveRuleContext(db, regionCode, region);
    const rule = enrichRule(context.rule || fallbackMonitoringRule(regionCode, region), region);

    return buildResponse(CODES.OK, {
      region_code: region.region_code,
      region_name: region.region_name,
      region_short: region.region_short || region.short_name || '',
      program_status: (rule && rule.program_status) || region.program_status || 'monitoring',
      official_url: region.official_url || '',
      claim_guide_url: region.claim_guide_url || '',
      query_region_code: context.queryRegionCode,
      query_region_name: context.queryRegionName,
      rule: rule ? {
        draw_mode: rule.draw_mode || '',
        period_type: rule.period_type,
        require_invoice_amount_min: rule.require_invoice_amount_min || 0,
        require_invoice_amount_max: rule.require_invoice_amount_max || 0,
        require_categories: rule.require_categories || [],
        exclude_categories: rule.exclude_categories || [],
        draw_offset_days: rule.draw_offset_days || 0,
        special_match_enabled: Boolean(rule.special_match_enabled),
        requires_phone_fragment: Boolean(rule.requires_phone_fragment),
        requires_name_initial: Boolean(rule.requires_name_initial),
        phone_prefix_length: safeLength(rule.phone_prefix_length, 3),
        phone_suffix_length: safeLength(rule.phone_suffix_length, 4),
        query_method: queryMethod(rule),
        rule_summary: rule.rule_summary || defaultRuleSummary(region, rule),
        draw_cycle: rule.draw_cycle || '',
        draw_day_rule: rule.draw_day_rule || '',
        period_rule: rule.period_rule || '',
        claim_deadline_days: rule.claim_deadline_days || null,
        claim_method: rule.claim_method || '',
        claim_materials: rule.claim_materials || [],
        notes: rule.notes || rule.admin_note || ''
      } : null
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

function safeLength(value, fallback) {
  const n = Number(value || 0);
  return n > 0 && n <= 6 ? n : fallback;
}

function queryMethod(rule) {
  if (!rule) return 'invoice';
  return (rule.special_match_enabled || rule.requires_phone_fragment || rule.requires_name_initial) ? 'identity' : 'invoice';
}

async function fetchRegion(db, code) {
  try {
    const res = await db.collection('regions').where({ region_code: code }).limit(1).get();
    return res.data && res.data[0] ? res.data[0] : null;
  } catch (e) {
    return null;
  }
}

async function fetchRule(db, code) {
  try {
    const res = await db.collection('lottery_rules').where({ region_code: code }).limit(1).get();
    const first = res.data && res.data[0] ? res.data[0] : null;
    if (!first || ['active', 'manual_only'].includes(String(first.program_status || '').toLowerCase())) {
      return first;
    }
    const all = await db.collection('lottery_rules').limit(500).get();
    return (all.data || [])
      .filter(item => item && item.region_code === code)
      .reduce(preferRule, first);
  } catch (e) {
    return seedRule(code);
  }
}

async function resolveRuleContext(db, regionCode, region) {
  const directRule = await fetchRule(db, regionCode) || seedRule(regionCode);
  if (directRule && isQueryableRule(directRule)) {
    return { rule: directRule, queryRegionCode: regionCode, queryRegionName: region.region_name || '' };
  }
  if (regionCode === '440300') {
    return { rule: directRule || null, queryRegionCode: regionCode, queryRegionName: region.region_name || '' };
  }
  const fallback = findFallbackRegion(regionCode);
  const parentCode = region.parent_code || (fallback && fallback.parent_code) || '';
  if (parentCode) {
    const parentRule = await fetchRule(db, parentCode);
    const parentRegion = await fetchRegion(db, parentCode) || fallbackToRegion(findFallbackRegion(parentCode));
    if (parentRule) {
      return {
        rule: parentRule,
        queryRegionCode: parentCode,
        queryRegionName: (parentRegion && parentRegion.region_name) || ''
      };
    }
  }
  return { rule: directRule || null, queryRegionCode: regionCode, queryRegionName: region.region_name || '' };
}

function seedRule(code) {
  try {
    const rules = require('./seeds/lottery_rules.seed.json');
    return (rules || []).find(item => item && item.region_code === code) || null;
  } catch (e) {
    return null;
  }
}

function isQueryableRule(rule) {
  const status = String((rule && rule.program_status) || '').toLowerCase();
  return status === 'active' || status === 'manual_only';
}

function findFallbackRegion(code) {
  const pilot = getPilotRegion(code);
  if (pilot) return pilot;
  return fallbackRegions.find(item => item.region_code === code) || null;
}

function fallbackToRegion(item) {
  if (!item) return null;
  return {
    region_code: item.region_code,
    region_name: item.region_name,
    region_short: item.short_name || '',
    short_name: item.short_name || '',
    level: item.level || '',
    parent_code: item.parent_code || '',
    program_status: 'monitoring',
    enabled: true
  };
}

function fallbackMonitoringRule(regionCode, region) {
  if (!region) return null;
  const drawMode = regionCode === '440300' ? 'instant' : 'scheduled';
  return {
    region_code: regionCode,
    draw_mode: drawMode,
    period_type: drawMode === 'scheduled' ? 'monthly' : '',
    program_status: 'monitoring',
    enabled: true,
    rule_summary: '',
    data_source_type: 'manual',
    auto_update_enabled: false,
    admin_note: '该地区已收录，具体规则、期次和开奖结果仍需人工导入公告数据。'
  };
}

function enrichRule(rule, region) {
  if (!rule) return null;
  const drawMode = normalizeDisplayDrawMode(rule.region_code || (region && region.region_code), rule.draw_mode);
  return {
    ...rule,
    draw_mode: drawMode,
    rule_summary: rule.rule_summary || defaultRuleSummary(region, { ...rule, draw_mode: drawMode }),
    draw_cycle: rule.draw_cycle || drawCycleText({ ...rule, draw_mode: drawMode }),
    period_rule: rule.period_rule || periodRuleText({ ...rule, draw_mode: drawMode }),
    admin_note: rule.admin_note || '等待补充期次和开奖结果数据'
  };
}

function normalizeDisplayDrawMode(regionCode, mode) {
  if (String(regionCode || '').trim() === '440300') {
    return 'instant';
  }
  return mode || '';
}

function defaultRuleSummary(region, rule) {
  const name = (region && region.region_name) || '本地区';
  const mode = drawModeText(rule && rule.draw_mode);
  const status = String((rule && rule.program_status) || '').toLowerCase();
  if (status === 'monitoring') {
    return `${name}已收录为有奖发票惠民活动地区，开奖方式暂按${mode}整理，具体期次和开奖结果需继续人工导入。`;
  }
  return `${name}有奖发票惠民活动规则已整理，开奖方式为${mode}，查询结果以已导入的人工整理数据为准。`;
}

function drawModeText(mode) {
  const value = String(mode || '').toLowerCase();
  if (value === 'instant') return '即时开奖';
  if (value === 'scheduled') return '定期开奖';
  if (value === 'hybrid') return '即时 + 定期';
  return '未知';
}

function drawCycleText(rule) {
  const mode = String((rule && rule.draw_mode) || '').toLowerCase();
  if (mode === 'instant') return '按票面即时结果整理';
  if (mode === 'hybrid') return '即时与定期并行';
  if (mode === 'scheduled') return '按公告期次定期整理';
  return '';
}

function periodRuleText(rule) {
  const mode = String((rule && rule.draw_mode) || '').toLowerCase();
  if (mode === 'instant') return '即时结果不固定期次，按票面或活动页面结果整理';
  if (mode === 'hybrid') return '同时存在即时结果和定期期次，未选择期次时默认最近整理期次';
  if (mode === 'scheduled') return '未选择期次时默认最近整理期次；具体日期以已导入期次为准';
  return '';
}

function preferRule(current, next) {
  if (!current) return next;
  return ruleRank(next) >= ruleRank(current) ? next : current;
}

function ruleRank(rule) {
  const status = String((rule && rule.program_status) || '').toLowerCase();
  if (status === 'active') return 4;
  if (status === 'manual_only') return 3;
  if (status === 'paused') return 2;
  if (status === 'monitoring') return 1;
  return 0;
}


