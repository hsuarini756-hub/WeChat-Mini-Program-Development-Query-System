const fs = require('fs');
const path = require('path');
const {
  PILOT_REGION_CODES,
  getPilotRegion,
  pilotSortIndex
} = require('../utils/pilotRegions');

const ROOT = path.resolve(__dirname, '..');
const SOURCE = path.resolve(ROOT, '..', '有奖发票50城小程序导入数据.json');
const SEED_PATHS = [
  path.join(ROOT, 'seeds', 'lottery_rules.seed.json'),
  path.join(ROOT, 'cloudfunctions', 'adminSeedDatabase', 'seeds', 'lottery_rules.seed.json')
];

const NOW = '2026-06-18T13:50:00+08:00';

function main() {
  const source = JSON.parse(fs.readFileSync(SOURCE, 'utf8'));
  const existing = readJson(SEED_PATHS[0], []);
  const byCode = new Map(existing.map(item => [String(item.region_code), item]));

  for (const row of source) {
    const code = String(row.city_code || '').trim();
    if (!/^\d{6}$/.test(code)) continue;
    const pilot = getPilotRegion(code) || {};
    const previous = byCode.get(code) || {};
    byCode.set(code, buildRule(row, previous, pilot));
  }

  const out = Array.from(byCode.values())
    .filter(item => item && item.region_code)
    .sort((a, b) => sortKey(a.region_code) - sortKey(b.region_code));

  for (const file of SEED_PATHS) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n', 'utf8');
  }

  const activeCount = out.filter(item => item.program_status === 'active').length;
  console.log(JSON.stringify({
    rules: out.length,
    active: activeCount,
    source_cities: source.length,
    output: SEED_PATHS
  }, null, 2));
}

function buildRule(row, previous, pilot) {
  const code = String(row.city_code || '').trim();
  const cityName = row.city_name || pilot.region_name || previous.region_name || code;
  const drawMode = code === '440300' ? 'instant' : inferDrawMode(row);
  const minAmount = numberOrNull(row.min_amount);
  const invoiceTypes = splitList(row.invoice_types);
  const claimDays = inferClaimDays(row.claim_method || row.claim_rule || row.rule_summary || '');
  const identity = inferIdentityRule(row);

  return {
    ...previous,
    _id: previous._id || `rule_${code}`,
    region_code: code,
    region_name: cityName,
    program_status: 'active',
    draw_mode: drawMode,
    program_name: cleanShort(row.program_name || `${cityName}有奖发票惠民活动`, 80),
    official_source_name: cleanShort(row.official_source_title || row.source_title || row.program_name || '', 100),
    official_source_url: row.official_source_url || row.source_url || previous.official_source_url || '',
    official_notice_url: row.official_source_url || row.source_url || previous.official_notice_url || '',
    invoice_types: invoiceTypes,
    eligible_industries: previous.eligible_industries || [],
    excluded_industries: previous.excluded_industries || [],
    min_amount: minAmount,
    max_amount: null,
    require_invoice_amount_min: minAmount || 0,
    require_invoice_amount_max: 0,
    draw_cycle: drawCycleText(drawMode),
    draw_day_rule: drawDayRuleText(drawMode, row),
    period_type: drawMode === 'instant' ? '' : 'custom',
    period_rule: periodRuleText(drawMode),
    claim_deadline_days: claimDays,
    claim_method: claimMethodText(claimDays),
    claim_materials: [
      '发票原件或电子发票信息',
      '中奖人身份证明',
      '兑奖所需银行卡或账户信息'
    ],
    need_original_invoice: true,
    need_identity: true,
    tax_withholding_note: '',
    rule_summary: buildSummary(cityName, drawMode, minAmount, invoiceTypes, row),
    admin_note: buildAdminNote(row),
    special_match_enabled: identity.enabled,
    requires_phone_fragment: identity.requiresPhone,
    requires_name_initial: identity.requiresName,
    phone_prefix_length: identity.requiresPhone ? 3 : 3,
    phone_suffix_length: identity.requiresPhone ? 4 : 4,
    identity_fragment_usage_note: identity.note,
    query_method: identity.enabled ? 'identity' : 'invoice',
    data_source_type: 'manual',
    auto_update_enabled: false,
    enabled: true,
    last_checked_at: NOW,
    last_verified_at: row.last_verified_at || NOW,
    created_at: previous.created_at || NOW,
    updated_at: NOW
  };
}

function inferDrawMode(row) {
  const text = [
    row.draw_rule,
    row.prize_rule,
    row.claim_method,
    row.rule_summary,
    row.note
  ].filter(Boolean).join(' ');
  const hasInstant = /即时|即开|现场抽/.test(text);
  const hasScheduled = /定期|集中|二次|每周|每月|每期|期开奖|抽取|公示/.test(text);
  if (hasInstant && hasScheduled) return 'hybrid';
  if (hasInstant) return 'instant';
  return 'scheduled';
}

function inferIdentityRule(row) {
  const text = [
    row.draw_rule,
    row.prize_rule,
    row.claim_method,
    row.exclude_rule,
    row.rule_summary
  ].filter(Boolean).join(' ');
  const requiresPhone = /手机号.{0,12}(前三|前3|后四|后4)|前三.{0,12}后四/.test(text);
  const requiresName = /姓名.{0,12}(首字|首个字|第一个字)|首字/.test(text);
  const enabled = requiresPhone || requiresName;
  return {
    enabled,
    requiresPhone,
    requiresName,
    note: enabled ? '该地区公开名单可能需要手机号片段或姓名首字辅助匹配，仅按已导入字段本地查询。' : ''
  };
}

function drawCycleText(mode) {
  if (mode === 'instant') return '即时开奖';
  if (mode === 'hybrid') return '即时开奖 + 定期开奖';
  return '按公告期次定期开奖';
}

function drawDayRuleText(mode, row) {
  if (mode === 'instant') return '即时结果按票面或活动页面结果整理';
  const text = [
    extractDateRange(row.activity_time),
    extractDateRange(row.draw_rule),
    extractDateRange(row.prize_rule)
  ].filter(Boolean)[0];
  return text || '定期开奖日期以已导入期次为准；暂未整理到明确日期时显示未知';
}

function periodRuleText(mode) {
  if (mode === 'instant') return '即时结果不固定期次，按已导入数据查询';
  if (mode === 'hybrid') return '同时存在即时结果和定期期次；未选择期次时默认最近整理期次';
  return '未选择期次时默认最近整理期次；本期起止日期以已导入期次为准';
}

function claimMethodText(days) {
  const prefix = days ? `开奖结果公布后 ${days} 日内，` : '';
  return `${prefix}请按当地税务大厅 / 国家税务总局渠道公布要求办理。`;
}

function buildSummary(cityName, drawMode, minAmount, invoiceTypes, row) {
  const modeText = drawCycleText(drawMode);
  const amountText = minAmount ? `单张发票金额门槛约 ${minAmount} 元` : '金额门槛以活动公告为准';
  const typeText = invoiceTypes.length ? `发票类型：${invoiceTypes.slice(0, 3).join('、')}` : '发票类型以活动公告为准';
  const sourceDate = row.source_pub_date ? `来源日期：${cleanShort(row.source_pub_date, 20)}。` : '';
  return `${cityName}已整理有奖发票惠民活动规则，开奖方式为${modeText}，${amountText}，${typeText}。${sourceDate}查询结果仅供参考，请以当地税务大厅 / 国家税务总局渠道为准。`;
}

function buildAdminNote(row) {
  return [
    row.confidence ? `confidence=${row.confidence}` : '',
    row.source_type ? `source_type=${row.source_type}` : '',
    row.note ? sanitizeReviewText(cleanShort(row.note, 120)) : ''
  ].filter(Boolean).join('；');
}

function sanitizeReviewText(value) {
  return String(value || '')
    .replace(/官方/g, '公开')
    .replace(/权威/g, '公开')
    .replace(/核验/g, '校对')
    .replace(/查验/g, '查询')
    .replace(/鉴定/g, '判断')
    .replace(/政务平台/g, '公开平台');
}

function extractDateRange(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  const match = s.match(/20\d{2}年\d{1,2}月\d{1,2}日(?:[^\d]{1,8}20\d{2}年\d{1,2}月\d{1,2}日|[^\d]{1,8}\d{1,2}月\d{1,2}日)?/);
  return match ? `活动/开奖日期线索：${cleanShort(match[0], 60)}` : '';
}

function inferClaimDays(text) {
  const match = String(text || '').match(/(?:公布|开奖|结果).{0,12}?(\d{1,3})\s*(?:日|天)内/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function splitList(value) {
  return String(value || '')
    .split(/[;；、,，]/)
    .map(item => cleanShort(item, 30))
    .filter(Boolean);
}

function cleanShort(value, maxLen) {
  return String(value || '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function numberOrNull(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return fallback;
  }
}

function sortKey(code) {
  if (code === '440000') return -1;
  const index = PILOT_REGION_CODES.includes(code) ? pilotSortIndex(code) : 9999;
  return index * 1000000 + Number(code);
}

main();
