const fs = require('fs');
const path = require('path');
const {
  PILOT_REGION_CODES,
  getPilotRegion
} = require('../utils/pilotRegions');

const ROOT = path.resolve(__dirname, '..');
const NOW = '2026-06-18T02:25:00+08:00';
const KEYWORDS = ['有奖发票', '发票摇奖', '发票开奖', '中奖发票'];

const AUTHORITY = {
  '110000': ['国家税务总局北京市税务局', 'https://beijing.chinatax.gov.cn'],
  '120000': ['国家税务总局天津市税务局', 'https://tianjin.chinatax.gov.cn'],
  '310000': ['国家税务总局上海市税务局', 'https://shanghai.chinatax.gov.cn'],
  '500000': ['国家税务总局重庆市税务局', 'https://chongqing.chinatax.gov.cn'],
  '210200': ['国家税务总局大连市税务局', 'https://dalian.chinatax.gov.cn'],
  '370200': ['国家税务总局青岛市税务局', 'https://qingdao.chinatax.gov.cn'],
  '330200': ['国家税务总局宁波市税务局', 'https://ningbo.chinatax.gov.cn'],
  '350200': ['国家税务总局厦门市税务局', 'https://xiamen.chinatax.gov.cn'],
  '440300': ['国家税务总局深圳市税务局', 'https://shenzhen.chinatax.gov.cn'],
  '440000': ['国家税务总局广东省税务局', 'https://guangdong.chinatax.gov.cn']
};

const PARENT_REGION = {
  region_code: '440000',
  region_name: '广东省',
  short_name: '广东',
  level: 'province',
  parent_code: null
};

const publicIndexByCity = loadPublicNoticeIndex();

function authorityFor(region) {
  if (AUTHORITY[region.region_code]) return AUTHORITY[region.region_code];
  const name = region.region_name.replace(/市$/, '');
  return [`国家税务总局${name}市税务局`, ''];
}

function regionSeed(region, index) {
  const [taxAuthority, officialSite] = authorityFor(region);
  return {
    _id: `region_${region.region_code}`,
    region_code: region.region_code,
    region_name: region.region_name,
    short_name: region.short_name,
    level: region.level,
    parent_code: region.parent_code || null,
    tax_authority_name: taxAuthority,
    official_site_url: officialSite,
    search_keywords: KEYWORDS,
    sort_order: index + 1,
    is_mainland: true,
    enabled: true,
    created_at: NOW,
    updated_at: NOW
  };
}

function baseRule(region) {
  const mode = region.region_code === '440300' ? 'instant' : 'scheduled';
  const indexInfo = publicIndexByCity[region.short_name] || publicIndexByCity[region.region_name.replace(/市$/, '')] || null;
  const hasCandidate = indexInfo && /已找到/.test(indexInfo.status || '');
  const sourceSummary = hasCandidate
    ? `${indexInfo.status || '待复核'}：${indexInfo.title || '公开名单入口待复核'}（${indexInfo.source || '来源待复核'}，${indexInfo.date || '日期未知'}）。`
    : (indexInfo
        ? '本地索引标注暂未找到明确公开中奖名单入口，仍需继续复核。'
        : '暂未在本地索引中找到明确公开中奖名单入口。');
  return {
    _id: `rule_${region.region_code}`,
    region_code: region.region_code,
    region_name: region.region_name,
    program_status: 'monitoring',
    draw_mode: mode,
    program_name: '',
    official_source_name: '',
    official_source_url: '',
    official_notice_url: '',
    invoice_types: [],
    eligible_industries: [],
    excluded_industries: [],
    min_amount: null,
    max_amount: null,
    draw_cycle: mode === 'instant' ? '即时开奖' : '按公告期次定期整理',
    draw_day_rule: '',
    period_rule: mode === 'instant'
      ? '即时结果不固定期次，按票面或活动页面结果整理'
      : '未选择期次时默认最近整理期次；具体日期以已导入期次为准',
    claim_deadline_days: null,
    claim_method: '',
    claim_materials: [],
    need_original_invoice: true,
    need_identity: true,
    tax_withholding_note: '',
    rule_summary: `${region.region_name}已收录为有奖发票惠民活动地区。${sourceSummary}具体发票号码明细导入前，查询结果可能提示待整理。`,
    admin_note: hasCandidate ? '已找到公开名单入口，待抓取或人工导入发票号码明细。' : '待人工复核',
    last_checked_at: null,
    last_verified_at: null,
    data_source_type: 'manual',
    auto_update_enabled: false,
    official_source_name: hasCandidate ? String(indexInfo.source || '').slice(0, 80) : '',
    official_notice_url: hasCandidate ? String(indexInfo.link || '').slice(0, 500) : '',
    enabled: true,
    created_at: NOW,
    updated_at: NOW
  };
}

function guangdongRule() {
  return {
    _id: 'rule_440000',
    region_code: '440000',
    region_name: '广东省',
    program_status: 'active',
    draw_mode: 'hybrid',
    program_name: '广东省有奖发票惠民活动',
    official_source_name: '国家税务总局广东省税务局公开公告',
    official_source_url: 'https://guangdong.chinatax.gov.cn/',
    official_notice_url: '',
    invoice_types: ['增值税普通发票'],
    eligible_industries: ['餐饮', '住宿', '娱乐', '装修', '旅游', '教育培训', '中介服务', '生活服务'],
    excluded_industries: [],
    min_amount: 0,
    max_amount: null,
    draw_cycle: '即时开奖 + 定期开奖',
    draw_day_rule: '定期开奖日期以已导入公告为准',
    period_rule: '未选择期次时默认最近整理期次；即时结果按已导入公开名单匹配',
    claim_deadline_days: 60,
    claim_method: '请以当地税务大厅 / 国家税务总局渠道公布要求为准',
    claim_materials: ['发票原件或电子发票信息', '中奖人身份证明', '兑奖所需银行卡或账户信息'],
    need_original_invoice: true,
    need_identity: true,
    tax_withholding_note: '',
    rule_summary: '广东省有奖发票惠民活动已导入部分公开名单数据，查询结果仅供参考，请以当地税务大厅 / 国家税务总局渠道为准。',
    admin_note: '已导入公开名单采集目录中的广东数据；广州、东莞、江门等广东城市可走省级父规则。',
    last_checked_at: '2026-06-18T00:00:00+08:00',
    last_verified_at: '2026-06-18T00:00:00+08:00',
    data_source_type: 'manual',
    auto_update_enabled: false,
    enabled: true,
    period_type: 'custom',
    created_at: NOW,
    updated_at: NOW
  };
}

const pilotRegions = PILOT_REGION_CODES.map(code => getPilotRegion(code));
const regions = [regionSeed(PARENT_REGION, 0)].concat(
  pilotRegions.map((region, index) => regionSeed(region, index + 1))
);

const guangdongCityCodes = new Set(['440100', '441900', '440700']);
const rules = [guangdongRule()].concat(
  pilotRegions
    .filter(region => !guangdongCityCodes.has(region.region_code))
    .map(region => baseRule(region))
);

writeJson('seeds/regions.seed.json', regions);
writeJson('seeds/lottery_rules.seed.json', rules);
writeJson('cloudfunctions/adminSeedDatabase/seeds/regions.seed.json', regions);
writeJson('cloudfunctions/adminSeedDatabase/seeds/lottery_rules.seed.json', rules);

console.log(`wrote ${regions.length} regions and ${rules.length} rules`);

function writeJson(relativePath, value) {
  fs.writeFileSync(path.join(ROOT, relativePath), `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function loadPublicNoticeIndex() {
  const file = path.resolve(ROOT, '..', '有奖发票公开中奖名单索引.csv');
  if (!fs.existsSync(file)) return {};
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  if (lines.length <= 1) return {};
  const rows = lines.slice(1).map(parseCsvLine).filter(row => row.length >= 8);
  const map = {};
  rows.forEach(row => {
    const city = String(row[0] || '').trim();
    if (!city) return;
    const score = Number(row[7] || 0);
    const current = map[city];
    if (current && Number(current.score || 0) > score) return;
    map[city] = {
      city,
      status: String(row[1] || '').trim(),
      date: String(row[2] || '').trim(),
      source: String(row[3] || '').trim(),
      title: String(row[4] || '').trim(),
      link: String(row[5] || '').trim(),
      summary: String(row[6] || '').trim(),
      score
    };
  });
  return map;
}

function parseCsvLine(line) {
  const out = [];
  let current = '';
  let quote = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quote && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        quote = !quote;
      }
    } else if (ch === ',' && !quote) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  out.push(current);
  return out;
}
