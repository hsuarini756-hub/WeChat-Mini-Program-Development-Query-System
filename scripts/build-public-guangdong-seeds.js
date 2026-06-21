const fs = require('fs');
const path = require('path');

const workspace = path.resolve(__dirname, '..');
const sourceRoot = findSourceRoot(path.resolve(workspace, '..'));
const tableFile = findEmbeddedTableFile(sourceRoot);
const rows = JSON.parse(fs.readFileSync(tableFile, 'utf8'));

const PERIOD_META = [
  {
    titleIncludes: '第一期定期开奖',
    period: 'gd-2022-07-08',
    period_name: '广东省2022年第一期定期开奖',
    period_year: 2022,
    period_index: 1,
    draw_date: '2022-07-08',
    invoice_date_from: '2022-05-16',
    invoice_date_to: '2022-07-05',
    prize_amounts: { '一等奖': 100000, '二等奖': 50000, '三等奖': 10000 }
  },
  {
    titleIncludes: '第二期定期开奖',
    period: 'gd-2025-01-24',
    period_name: '广东省第二期定期开奖',
    period_year: 2025,
    period_index: 2,
    draw_date: '2025-01-24',
    invoice_date_from: 'unknown',
    invoice_date_to: 'unknown',
    prize_amounts: { '一等奖': 50000, '二等奖': 40000, '三等奖': 30000, '四等奖': 20000, '五等奖': 10000 }
  },
  {
    titleIncludes: '第三期定期开奖',
    period: 'gd-2025-03-31',
    period_name: '广东省第三期定期开奖',
    period_year: 2025,
    period_index: 3,
    draw_date: '2025-03-31',
    invoice_date_from: 'unknown',
    invoice_date_to: 'unknown',
    prize_amounts: { '一等奖': 50000, '二等奖': 40000, '三等奖': 30000, '四等奖': 20000, '五等奖': 10000 }
  }
];

const periods = [];
const winningItems = [];
const groups = groupRows(rows);

for (const group of groups) {
  const meta = PERIOD_META.find(item => group.source_title.includes(item.titleIncludes));
  if (!meta) continue;
  const items = parseGroup(group, meta);
  periods.push({
    region_code: '440000',
    period: meta.period,
    period_name: meta.period_name,
    period_year: meta.period_year,
    period_index: meta.period_index,
    draw_date: meta.draw_date,
    invoice_date_from: meta.invoice_date_from,
    invoice_date_to: meta.invoice_date_to,
    status: 'imported',
    result_count: items.length,
    source_url: normalizeSourceUrl(group.source_url),
    source_snapshot_url: path.basename(group.raw_file || ''),
    import_batch_id: `public_gd_${meta.period}`
  });
  winningItems.push(...items);
}

const shanghai = parseShanghaiCsv(sourceRoot, 100);
if (shanghai.items.length) {
  periods.push(shanghai.period);
  winningItems.push(...shanghai.items);
}

writeJson(path.join(workspace, 'seeds', 'lottery_periods.seed.json'), periods);
writeJson(path.join(workspace, 'seeds', 'public_winning_items.seed.json'), winningItems);
writeJson(path.join(workspace, 'cloudfunctions', 'adminSeedDatabase', 'seeds', 'lottery_periods.seed.json'), periods);
writeJson(path.join(workspace, 'cloudfunctions', 'adminSeedDatabase', 'seeds', 'public_winning_items.seed.json'), winningItems);

console.log(`public Guangdong seeds: ${periods.length} periods, ${winningItems.length} winning items`);

function findSourceRoot(parent) {
  const entries = fs.readdirSync(parent, { withFileTypes: true });
  const found = entries
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(parent, entry.name))
    .find(dir => fs.existsSync(path.join(dir, 'downloads')) && fs.existsSync(path.join(dir, 'raw')));
  if (!found) throw new Error('source root not found');
  return found;
}

function findEmbeddedTableFile(root) {
  const found = fs.readdirSync(root)
    .filter(name => name.endsWith('.json'))
    .map(name => path.join(root, name))
    .find(file => {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Array.isArray(data) && data[0] && data[0].source_title && data[0].cell_1;
    });
  if (!found) throw new Error('embedded table json not found');
  return found;
}

function groupRows(list) {
  const map = new Map();
  for (const row of list) {
    const key = [
      row.region_code,
      row.source_title,
      row.source_url,
      row.table_index
    ].join('\n');
    if (!map.has(key)) {
      map.set(key, {
        region_code: row.region_code,
        region_name: row.region_name,
        source_title: row.source_title,
        source_url: row.source_url,
        table_index: row.table_index,
        raw_file: row.raw_file,
        rows: []
      });
    }
    map.get(key).rows.push(row);
  }
  return Array.from(map.values()).map(group => ({
    ...group,
    rows: group.rows.sort((a, b) => Number(a.row_index || 0) - Number(b.row_index || 0))
  }));
}

function parseGroup(group, meta) {
  const rows = group.rows.filter(row => Number(row.row_index || 0) > 1);
  if (group.source_title.includes('第一期')) return parsePairTableRows(group, rows, meta);
  return parseStructuredRows(group, rows, meta);
}

function parseShanghaiCsv(root, maxRows) {
  const csvFile = findShanghaiCsv(root);
  if (!csvFile) return { period: null, items: [] };
  const text = fs.readFileSync(csvFile, 'utf8');
  const lines = text.split(/\r?\n/).slice(1);
  const items = [];
  for (const line of lines) {
    if (!line.trim() || items.length >= maxRows) break;
    const cells = parseCsvLine(line);
    const invoiceCode = cleanCell(cells[0]);
    const invoiceNumber = cleanInvoiceNumber(cells[1]);
    if (!/^\d{10,12}$/.test(invoiceCode) || !isInvoiceNumber(invoiceNumber)) continue;
    items.push({
      region_code: '310000',
      region_name: '上海市',
      period: 'sh-2020-06-05',
      invoice_code: invoiceCode,
      invoice_number: invoiceNumber,
      prize_level: '公开名单',
      prize_amount: 0,
      non_cash_prize: '详见公告',
      draw_mode: 'scheduled',
      program_status: 'active',
      period_type: 'custom',
      draw_cycle: '按公告期次定期开奖',
      period_rule: '本期数据来自上海市税务局公开附件人工整理，当前种子保守导入前100条用于查询链路验证。',
      rule_summary: '上海市历史有奖发票公开开奖名单已导入部分真实数据，查询结果仅供参考。',
      published_source: '国家税务总局上海市税务局2020年第1期第二次有奖发票开奖活动的发票代码和发票号码',
      source_url: 'https://shanghai.chinatax.gov.cn/xxgk/tzgg/202006/t454167.html',
      import_batch_id: 'public_sh_sh-2020-06-05',
      review_status: 'approved',
      is_full_match: true,
      match_fields: ['invoice_code_hash', 'invoice_number_hash']
    });
  }
  return {
    period: {
      region_code: '310000',
      period: 'sh-2020-06-05',
      period_name: '上海市2020年第1期第二次开奖',
      period_year: 2020,
      period_index: 1,
      draw_date: '2020-06-05',
      invoice_date_from: 'unknown',
      invoice_date_to: 'unknown',
      status: 'imported',
      result_count: items.length,
      source_url: 'https://shanghai.chinatax.gov.cn/xxgk/tzgg/202006/t454167.html',
      source_snapshot_url: path.basename(csvFile),
      import_batch_id: 'public_sh_sh-2020-06-05'
    },
    items
  };
}

function findShanghaiCsv(root) {
  const downloads = path.join(root, 'downloads');
  const stack = [downloads];
  while (stack.length) {
    const dir = stack.pop();
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/上海市/.test(full) && /2020年第1期第二次有奖发票开奖活动/.test(entry.name) && entry.name.endsWith('.csv')) {
        return full;
      }
    }
  }
  return '';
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

function parsePairTableRows(group, rows, meta) {
  const out = [];
  let currentPrize = '';
  for (const row of rows) {
    const cells = cellsOf(row);
    const first = cleanCell(cells[0]);
    const startsWithPrize = isPrizeLabel(first);
    if (startsWithPrize) currentPrize = first;
    const startIndex = startsWithPrize ? 1 : 0;
    for (let i = startIndex; i < cells.length - 1; i += 2) {
      const invoiceCode = cleanCell(cells[i]);
      const invoiceNumber = cleanInvoiceNumber(cells[i + 1]);
      if (!isInvoiceNumber(invoiceNumber)) continue;
      out.push(buildWinningItem(group, meta, currentPrize, invoiceCode, invoiceNumber));
    }
  }
  return out;
}

function parseStructuredRows(group, rows, meta) {
  const out = [];
  for (const row of rows) {
    const cells = cellsOf(row);
    const prize = cleanCell(cells[1]);
    const invoiceCode = cleanCell(cells[2]);
    const invoiceNumber = cleanInvoiceNumber(cells[3]);
    if (!isPrizeLabel(prize) || !isInvoiceNumber(invoiceNumber)) continue;
    out.push(buildWinningItem(group, meta, prize, invoiceCode, invoiceNumber, {
      winner_masked: cleanCell(cells[4]),
      phone_masked: cleanCell(cells[5])
    }));
  }
  return out;
}

function buildWinningItem(group, meta, prizeLevel, invoiceCode, invoiceNumber, extra = {}) {
  const prizeAmount = meta.prize_amounts[basePrizeName(prizeLevel)] || 0;
  return {
    region_code: '440000',
    region_name: '广东省',
    period: meta.period,
    invoice_code: invoiceCode && !isBlankInvoiceCode(invoiceCode) ? invoiceCode : '',
    invoice_number: invoiceNumber,
    prize_level: prizeLevel,
    prize_amount: prizeAmount,
    non_cash_prize: prizeAmount ? '' : prizeLevel,
    draw_mode: 'scheduled',
    program_status: 'active',
    period_type: 'custom',
    draw_cycle: '按公告期次定期开奖',
    period_rule: '未选择期次时默认最近整理期次；本期数据来自广东省税务局公开公告人工整理。',
    rule_summary: '广东省公开有奖发票活动包含即时开奖和定期开奖；本工具已导入部分公开定期开奖中奖名单用于号码查询。',
    published_source: group.source_title,
    source_url: normalizeSourceUrl(group.source_url),
    import_batch_id: `public_gd_${meta.period}`,
    review_status: 'approved',
    is_full_match: true,
    match_fields: invoiceCode && !isBlankInvoiceCode(invoiceCode)
      ? ['invoice_code_hash', 'invoice_number_hash']
      : ['invoice_number_hash'],
    ...extra
  };
}

function cellsOf(row) {
  const out = [];
  for (let i = 1; i <= 12; i += 1) out.push(row[`cell_${i}`] || '');
  return out;
}

function cleanCell(value) {
  return String(value || '')
    .replace(/&ensp;|&nbsp;/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function cleanInvoiceNumber(value) {
  return cleanCell(value).replace(/[^0-9A-Za-z]/g, '');
}

function isPrizeLabel(value) {
  return /^(一|二|三|四|五)等奖/.test(String(value || '')) || /^特别奖/.test(String(value || ''));
}

function basePrizeName(value) {
  const text = String(value || '');
  const match = text.match(/^(一等奖|二等奖|三等奖|四等奖|五等奖|特别奖)/);
  return match ? match[1] : text;
}

function isInvoiceNumber(value) {
  return /^[0-9A-Za-z]{8,24}$/.test(String(value || ''));
}

function isBlankInvoiceCode(value) {
  return !String(value || '').trim() || /^(&ensp;|&nbsp;)+$/.test(String(value || ''));
}

function normalizeSourceUrl(value) {
  const text = String(value || '');
  if (text.includes('connect.qq.com')) return '';
  return text;
}

function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}
