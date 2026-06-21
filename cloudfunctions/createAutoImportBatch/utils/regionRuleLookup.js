// utils/regionRuleLookup.js
// 第四板块：地区规则查询 + 期次匹配
// 依据：开发指南第 794-826 行 queryLottery 核心流程

/**
 * 判断给定日期属于哪个期次
 *   假设期次定义在 lottery_rules.period_type: 'monthly' | 'bimonthly' | 'quarterly' | 'half_year' | 'yearly'
 *   实际上多数地区是按月或按双月开奖，此处采用通用规则：
 *
 *   monthly      → 1~12 期
 *   bimonthly    → 1~6 期（每 2 月）
 *   quarterly    → 1~4 期（每 3 月）
 *   half_year    → S1 / S2
 *   yearly       → YYYY
 */
function periodForDate(rule, dateStr) {
  if (!rule || !dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1; // 1..12

  switch (rule.period_type) {
    case 'monthly':
      return { period_year: y, period_index: m, period_half: null, period: `${y}-${m}` };
    case 'bimonthly':
      return { period_year: y, period_index: Math.ceil(m / 2), period_half: null, period: `${y}-${Math.ceil(m / 2)}` };
    case 'quarterly':
      return { period_year: y, period_index: Math.ceil(m / 3), period_half: null, period: `${y}-${Math.ceil(m / 3)}` };
    case 'half_year':
      return { period_year: y, period_index: null, period_half: m <= 6 ? 'S1' : 'S2', period: `${y}-${m <= 6 ? 'S1' : 'S2'}` };
    case 'yearly':
      return { period_year: y, period_index: null, period_half: null, period: `${y}` };
    default:
      return null;
  }
}

function getDrawMode(rule) {
  const mode = String((rule && (rule.draw_mode || rule.lottery_mode)) || 'scheduled').toLowerCase();
  if (['instant', 'scheduled', 'hybrid'].includes(mode)) return mode;
  return 'scheduled';
}

function instantPeriodForDate(regionCode, dateStr) {
  if (!regionCode || !dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return null;
  return {
    period_year: d.getUTCFullYear(),
    period_index: null,
    period_half: null,
    period: `instant:${regionCode}:${dateStr}`,
    draw_mode: 'instant'
  };
}

function periodsForDrawMode(rule, regionCode, dateStr) {
  const mode = getDrawMode(rule);
  const out = [];
  if (mode === 'instant' || mode === 'hybrid') {
    const p = instantPeriodForDate(regionCode, dateStr);
    if (p) out.push(p);
  }
  if (mode === 'scheduled' || mode === 'hybrid') {
    const p = periodForDate(rule, dateStr);
    if (p) out.push({ ...p, draw_mode: 'scheduled' });
  }
  return out;
}

/**
 * 把 rule + 期次数据组装为完整 period 文档
 */
function findPeriodForRule(rule, dateStr) {
  const p = periodForDate(rule, dateStr);
  if (!p) return null;
  return { ...p, rule };
}

module.exports = { periodForDate, instantPeriodForDate, periodsForDrawMode, getDrawMode, findPeriodForRule };
