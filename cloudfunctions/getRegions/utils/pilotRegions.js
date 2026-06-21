const PILOT_REGION_GROUPS = [
  {
    key: 'municipality',
    title: '直辖市',
    subtitle: '北京、天津、上海、重庆',
    codes: ['110000', '120000', '310000', '500000']
  },
  {
    key: 'planned_city',
    title: '计划单列市',
    subtitle: '大连、青岛、宁波、厦门、深圳',
    codes: ['210200', '370200', '330200', '350200', '440300']
  },
  {
    key: 'other_city',
    title: '其他城市',
    subtitle: '当前已开放或待开发的有奖发票城市',
    codes: [
      '130100', '130400', '140100', '150100', '210100', '220100', '230600',
      '320100', '320200', '320500', '321100', '321300', '330500', '330600',
      '330800', '340100', '340300', '341000', '341300', '350100', '350500',
      '360700', '370100', '370600', '371100', '410100',
      '410200', '420100', '420500', '430200', '430300', '440100', '441900',
      '440700', '450100', '460100', '510100', '510500', '520300', '530100',
      '540100', '610400', '620100', '630100', '640100', '650100'
    ]
  }
];

const PILOT_REGION_META = {
  '110000': ['北京市', '北京', 'province', ''],
  '120000': ['天津市', '天津', 'province', ''],
  '310000': ['上海市', '上海', 'province', ''],
  '500000': ['重庆市', '重庆', 'province', ''],
  '210200': ['大连市', '大连', 'planned_city', '210000'],
  '370200': ['青岛市', '青岛', 'planned_city', '370000'],
  '330200': ['宁波市', '宁波', 'planned_city', '330000'],
  '350200': ['厦门市', '厦门', 'planned_city', '350000'],
  '440300': ['深圳市', '深圳', 'planned_city', '440000'],
  '130100': ['石家庄市', '石家庄', 'city', '130000'],
  '130400': ['邯郸市', '邯郸', 'city', '130000'],
  '140100': ['太原市', '太原', 'city', '140000'],
  '150100': ['呼和浩特市', '呼和浩特', 'city', '150000'],
  '210100': ['沈阳市', '沈阳', 'city', '210000'],
  '220100': ['长春市', '长春', 'city', '220000'],
  '230600': ['大庆市', '大庆', 'city', '230000'],
  '320100': ['南京市', '南京', 'city', '320000'],
  '320200': ['无锡市', '无锡', 'city', '320000'],
  '320500': ['苏州市', '苏州', 'city', '320000'],
  '321100': ['镇江市', '镇江', 'city', '320000'],
  '321300': ['宿迁市', '宿迁', 'city', '320000'],
  '330500': ['湖州市', '湖州', 'city', '330000'],
  '330600': ['绍兴市', '绍兴', 'city', '330000'],
  '330800': ['衢州市', '衢州', 'city', '330000'],
  '340100': ['合肥市', '合肥', 'city', '340000'],
  '340300': ['蚌埠市', '蚌埠', 'city', '340000'],
  '341000': ['黄山市', '黄山', 'city', '340000'],
  '341300': ['宿州市', '宿州', 'city', '340000'],
  '350100': ['福州市', '福州', 'city', '350000'],
  '350500': ['泉州市', '泉州', 'city', '350000'],
  '360700': ['赣州市', '赣州', 'city', '360000'],
  '370100': ['济南市', '济南', 'city', '370000'],
  '370600': ['烟台市', '烟台', 'city', '370000'],
  '371100': ['日照市', '日照', 'city', '370000'],
  '410100': ['郑州市', '郑州', 'city', '410000'],
  '410200': ['开封市', '开封', 'city', '410000'],
  '420100': ['武汉市', '武汉', 'city', '420000'],
  '420500': ['宜昌市', '宜昌', 'city', '420000'],
  '430200': ['株洲市', '株洲', 'city', '430000'],
  '430300': ['湘潭市', '湘潭', 'city', '430000'],
  '440100': ['广州市', '广州', 'city', '440000'],
  '441900': ['东莞市', '东莞', 'city', '440000'],
  '440700': ['江门市', '江门', 'city', '440000'],
  '450100': ['南宁市', '南宁', 'city', '450000'],
  '460100': ['海口市', '海口', 'city', '460000'],
  '510100': ['成都市', '成都', 'city', '510000'],
  '510500': ['泸州市', '泸州', 'city', '510000'],
  '520300': ['遵义市', '遵义', 'city', '520000'],
  '530100': ['昆明市', '昆明', 'city', '530000'],
  '540100': ['拉萨市', '拉萨', 'city', '540000'],
  '610400': ['咸阳市', '咸阳', 'city', '610000'],
  '620100': ['兰州市', '兰州', 'city', '620000'],
  '630100': ['西宁市', '西宁', 'city', '630000'],
  '640100': ['银川市', '银川', 'city', '640000'],
  '650100': ['乌鲁木齐市', '乌鲁木齐', 'city', '650000']
};

const PILOT_REGION_CODES = PILOT_REGION_GROUPS.reduce((list, group) => list.concat(group.codes), []);
const PILOT_REGION_CODE_SET = new Set(PILOT_REGION_CODES);
const PILOT_REGION_ORDER = PILOT_REGION_CODES.reduce((map, code, index) => {
  map[code] = index;
  return map;
}, {});
const PILOT_REGION_GROUP_BY_CODE = PILOT_REGION_GROUPS.reduce((map, group) => {
  group.codes.forEach(code => {
    map[code] = {
      group_key: group.key,
      group_title: group.title,
      group_subtitle: group.subtitle
    };
  });
  return map;
}, {});

function isPilotRegionCode(code) {
  return PILOT_REGION_CODE_SET.has(String(code || '').trim());
}

function pilotSortIndex(code) {
  const key = String(code || '').trim();
  return Object.prototype.hasOwnProperty.call(PILOT_REGION_ORDER, key) ? PILOT_REGION_ORDER[key] : 9999;
}

function getPilotRegion(code) {
  const key = String(code || '').trim();
  const meta = PILOT_REGION_META[key];
  if (!meta) return null;
  const group = PILOT_REGION_GROUP_BY_CODE[key] || {};
  return {
    region_code: key,
    region_name: meta[0],
    short_name: meta[1],
    region_short: meta[1],
    level: meta[2],
    parent_code: meta[3],
    draw_mode: key === '440300' ? 'instant' : 'scheduled',
    program_status: 'monitoring',
    can_query: false,
    status_text: '待导入数据',
    has_lottery_activity: true,
    pilot_sort_index: pilotSortIndex(key),
    ...group
  };
}

function decoratePilotRegion(region) {
  const code = String((region && region.region_code) || '').trim();
  const base = getPilotRegion(code);
  if (!base) return null;
  const source = region || {};
  const status = source.program_status || base.program_status;
  const drawMode = displayDrawMode(code, source.draw_mode || base.draw_mode);
  const canQuery = source.can_query !== undefined
    ? Boolean(source.can_query)
    : ['active', 'manual_only'].includes(String(status || '').toLowerCase());
  return {
    ...base,
    ...source,
    region_code: code,
    region_name: base.region_name,
    region_short: base.short_name,
    short_name: base.short_name,
    level: base.level,
    parent_code: base.parent_code,
    draw_mode: drawMode,
    program_status: status,
    can_query: canQuery,
    status_text: source.status_text || (canQuery ? '可查询' : statusLabel(status)),
    has_lottery_activity: true,
    pilot_sort_index: base.pilot_sort_index,
    group_key: base.group_key,
    group_title: base.group_title,
    group_subtitle: base.group_subtitle
  };
}

function buildPilotFallbackRegions() {
  return PILOT_REGION_CODES.map(code => getPilotRegion(code));
}

function statusLabel(status) {
  const value = String(status || '').toLowerCase();
  if (value === 'active' || value === 'manual_only') return '可查询';
  if (value === 'monitoring') return '待导入数据';
  if (value === 'paused') return '已暂停';
  return '待整理';
}

function displayDrawMode(regionCode, mode) {
  if (String(regionCode || '').trim() === '440300') {
    return 'instant';
  }
  return mode || '';
}

module.exports = {
  PILOT_REGION_GROUPS,
  PILOT_REGION_CODES,
  PILOT_REGION_META,
  isPilotRegionCode,
  pilotSortIndex,
  getPilotRegion,
  decoratePilotRegion,
  buildPilotFallbackRegions
};
