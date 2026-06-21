const app = getApp();
const fallbackRegions = require('../../utils/regionsFallback');
const { getPilotRegion } = require('../../utils/pilotRegions');

const DRAW_MODE_TEXT = {
  instant: '即时',
  scheduled: '定期',
  hybrid: '即时 + 定期'
};

const PERIOD_TYPE_TEXT = {
  monthly: '按月',
  bimonthly: '双月',
  quarterly: '季度',
  half_year: '半年',
  yearly: '年度'
};

Page({
  data: {
    loading: true,
    hasRule: false,
    title: '地区规则',
    regionName: '',
    queryRegionName: '',
    drawModeText: '未知',
    periodTypeText: '未知',
    ruleSummary: '暂未整理到明确规则',
    drawCycleText: '未知',
    drawDayText: '未知',
    periodRuleText: '未知',
    identityText: '未明确要求',
    claimText: '未知',
    materialText: '未知',
    rangeText: '未设置金额限制',
      statusText: '未知',
      dataStatusText: '待整理数据',
      queryMethodText: '发票号码',
      disclaimerText: '',
      dataSourceNote: ''
  },

  onLoad(options) {
    const code = options && options.code;
    this.setData({
      disclaimerText: app.globalData.disclaimerText,
      dataSourceNote: app.globalData.dataSourceNote
    });
    if (!code) {
      this.useFallback(null);
      return;
    }
    this.loadRule(code);
  },

  async loadRule(code) {
    this.useFallback(code, { silent: true });
    try {
      const res = await wx.cloud.callFunction({
        name: 'getRegionDetail',
        data: { region_code: code }
      });
      const data = res && res.result && res.result.data;
      if (!data) {
        this.useFallback(code);
        return;
      }
      this.applyRule(data);
    } catch (e) {
      this.useFallback(code);
    }
  },

  applyRule(data) {
    const rule = data.rule || null;
    const regionName = data.region_name || regionNameFromCode(data.region_code) || '本地区';
    const queryRegionName = data.query_region_name && data.query_region_name !== regionName
      ? `参考 ${data.query_region_name} 已整理规则`
      : '本地区已整理规则';
    this.setData({
      loading: false,
      hasRule: Boolean(rule),
      title: `《${regionName}有奖发票规则》`,
      regionName,
      queryRegionName,
      drawModeText: rule ? drawModeText(rule.draw_mode) : '未知',
      periodTypeText: rule ? (PERIOD_TYPE_TEXT[rule.period_type] || '未知') : '未知',
      ruleSummary: rule && rule.rule_summary ? rule.rule_summary : '暂未整理到明确规则',
      drawCycleText: valueOrUnknown(rule && rule.draw_cycle),
      drawDayText: valueOrUnknown(rule && rule.draw_day_rule),
      periodRuleText: valueOrUnknown(rule && rule.period_rule),
      identityText: identityText(rule),
      queryMethodText: queryMethodText(rule),
      claimText: claimText(rule),
      materialText: materialsText(rule),
      rangeText: amountRangeText(rule),
      statusText: statusText(data.program_status),
      dataStatusText: dataStatusText(data.program_status, rule)
    });
  },

  useFallback(code, options) {
    const regionName = regionNameFromCode(code) || '本地区';
    const drawMode = code === '440300' ? 'instant' : 'scheduled';
    const drawText = drawModeText(drawMode);
    this.setData({
      loading: false,
      hasRule: true,
      title: `《${regionName}有奖发票规则》`,
      regionName,
      queryRegionName: options && options.silent ? '本地规则摘要，云端同步中' : '本地规则摘要',
      drawModeText: drawText,
      periodTypeText: drawMode === 'scheduled' ? '按公告期次' : '即时结果',
      ruleSummary: `${regionName}已收录为有奖发票惠民活动地区，当前先展示本地整理摘要。具体期次、中奖名单和兑奖资格请以当地税务大厅 / 国家税务总局渠道为准。`,
      drawCycleText: drawMode === 'instant' ? '即时开奖' : '按公告定期开奖',
      drawDayText: '未知',
      periodRuleText: drawMode === 'instant' ? '即时结果按已导入数据查询' : '未选择期次时默认最近整理期次',
      identityText: '未明确要求',
      queryMethodText: '发票号码',
      claimText: '未知',
      materialText: '未知',
      rangeText: '未设置金额限制',
      statusText: '整理中',
      dataStatusText: '待整理数据'
    });
  }
});

function regionNameFromCode(code) {
  const pilot = getPilotRegion(code);
  if (pilot) return pilot.region_name;
  const item = fallbackRegions.find(x => x.region_code === code);
  return item && item.region_name;
}

function drawModeText(mode) {
  return DRAW_MODE_TEXT[String(mode || '').toLowerCase()] || '未知';
}

function valueOrUnknown(value) {
  return value ? String(value) : '未知';
}

function identityText(rule) {
  if (!rule) return '未明确要求';
  const parts = [];
  if (rule.requires_phone_fragment) parts.push('手机号前三位和后四位');
  if (rule.requires_name_initial) parts.push('姓名首字');
  return parts.length ? parts.join('、') : '未明确要求';
}

function queryMethodText(rule) {
  if (!rule) return '发票号码';
  if (rule.query_method === 'identity' || rule.special_match_enabled || rule.requires_phone_fragment || rule.requires_name_initial) {
    return identityText(rule);
  }
  return '发票号码';
}

function claimText(rule) {
  if (!rule) return '未知';
  const days = rule.claim_deadline_days ? `开奖后 ${rule.claim_deadline_days} 天内` : '';
  const method = rule.claim_method || '';
  return [days, method].filter(Boolean).join('，') || '未知';
}

function materialsText(rule) {
  if (!rule || !Array.isArray(rule.claim_materials) || !rule.claim_materials.length) return '未知';
  return rule.claim_materials.join('、');
}

function amountRangeText(rule) {
  if (!rule) return '未设置金额限制';
  const min = Number(rule.require_invoice_amount_min || 0);
  const max = Number(rule.require_invoice_amount_max || 0);
  if (min > 0 && max > 0) return `${min} 元至 ${max} 元`;
  if (min > 0) return `${min} 元以上`;
  if (max > 0) return `${max} 元以下`;
  return '未设置金额限制';
}

function statusText(status) {
  const value = String(status || '');
  if (value === 'active') return '已整理';
  if (value === 'manual_only') return '人工整理';
  if (value === 'paused') return '暂停';
  if (value === 'inactive') return '未开展';
  if (value === 'monitoring') return '整理中';
  return '未知';
}

function dataStatusText(status, rule) {
  const value = String(status || '').toLowerCase();
  if (value === 'active' || value === 'manual_only') return '已有可查询数据时可直接查询';
  if (value === 'monitoring') return '已收录地区，开奖结果仍需人工导入';
  if (rule) return '已收录基础规则，等待补充期次和开奖结果';
  return '等待人工整理';
}
