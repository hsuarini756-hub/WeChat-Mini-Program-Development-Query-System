// parsers/generic_html.js
// 通用 HTML 公告解析器。
// 1. 提取 <table> 行；行单元格命中「发票代码 / 发票号码 / 金额 / 奖项」关键词则视为中奖行。
// 2. 提取期次、开奖日期、兑奖截止日期（按中文模式匹配）。
// 3. confidence 计算：表头命中 +0.4；行数 ≥ 50 +0.2；含金额 +0.2；含明确奖项 +0.2。

const { normalize: normalizePrize } = require("../common/prize-level");

const HEADER_KEYS = {
  invoice_code: ["发票代码", "发票代码", "代码"],
  invoice_number: ["发票号码", "号码"],
  invoice_date: ["开票日期", "发票日期"],
  invoice_amount: ["金额", "开票金额"],
  prize_level: ["奖项", "中奖等级", "奖等"],
  prize_amount: ["奖金", "中奖金额"]
};

function stripHtml(html) {
  if (!html) return "";
  return String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function findTables(html) {
  // 简化：取 <table>...</table>
  const re = /<table[\s\S]*?<\/table>/gi;
  return html.match(re) || [];
}

function splitRows(tableHtml) {
  const rowRe = /<tr[\s\S]*?<\/tr>/gi;
  return tableHtml.match(rowRe) || [];
}

function splitCells(rowHtml) {
  const cellRe = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi;
  const out = [];
  let m;
  while ((m = cellRe.exec(rowHtml)) !== null) {
    out.push(stripHtml(m[1]).trim());
  }
  return out;
}

function detectHeaderMap(headerRow) {
  const map = {};
  headerRow.forEach((cell, idx) => {
    for (const [key, list] of Object.entries(HEADER_KEYS)) {
      if (list.some((k) => cell.includes(k))) {
        if (map[key] === undefined) map[key] = idx;
      }
    }
  });
  return map;
}

function extractPeriodFromText(text) {
  // "2026年第1期" / "2026-01" / "2026年1月"
  const m1 = text.match(/(\d{4})\s*年\s*第?\s*(\d{1,2})\s*期/);
  if (m1) return { period: m1[1] + "-" + String(m1[2]).padStart(2, "0") };
  const m2 = text.match(/(\d{4})[-\/\.](\d{1,2})/);
  if (m2) return { period: m2[1] + "-" + String(m2[2]).padStart(2, "0") };
  return null;
}

function extractDrawDate(text) {
  const m = text.match(/开奖日期[：:]\s*(\d{4}[-\/年.](\d{1,2})[-\/月.](\d{1,2}))/);
  if (m) {
    return (
      m[1].replace(/年|月/g, "-").replace(/\./g, "-").replace(/-$/, "") +
      (m[1].includes("年") ? "" : "")
    );
  }
  const m2 = text.match(/(\d{4})[-\/](\d{1,2})[-\/](\d{1,2}).{0,4}(开奖|摇奖)/);
  if (m2) return `${m2[1]}-${m2[2].padStart(2, "0")}-${m2[3].padStart(2, "0")}`;
  return null;
}

function extractClaimDeadline(text) {
  const m = text.match(/兑奖截止[日期：:]+\s*(\d{4}[-\/年.](\d{1,2})[-\/月.](\d{1,2}))/);
  if (m) {
    return m[1].replace(/年|月/g, "-").replace(/\./g, "-").replace(/-$/, "");
  }
  return null;
}

function countPrizeSummary(rows) {
  const map = {};
  for (const r of rows) {
    const lvl = (r.prize_level || "").trim();
    if (!lvl) continue;
    map[lvl] = (map[lvl] || 0) + 1;
  }
  return map;
}

function parseSync({ rawHtml = "", rawText = "" } = {}) {
  const html = rawHtml || "";
  const text = rawText || stripHtml(html);

  if (!html && !text) {
    return {
      rows: [],
      detected_period: null,
      detected_period_name: null,
      detected_draw_date: null,
      detected_claim_deadline: null,
      prize_level_summary: {},
      confidence: 0,
      low_confidence_row_count: 0,
      row_count_match: false,
      error: "EMPTY_INPUT"
    };
  }

  const tables = findTables(html);
  const rows = [];
  let headerMap = null;
  let tableHit = false;

  for (const tbl of tables) {
    const trs = splitRows(tbl);
    if (trs.length < 2) continue;
    // 选第一行作为表头尝试
    const firstRow = splitCells(trs[0]);
    const candidateMap = detectHeaderMap(firstRow);
    if (Object.keys(candidateMap).length >= 2) {
      tableHit = true;
      headerMap = candidateMap;
      for (let i = 1; i < trs.length; i++) {
        const cells = splitCells(trs[i]);
        if (cells.length < 2) continue;
        const row = mapRow(cells, headerMap);
        if (row) rows.push(row);
      }
      break;
    }
  }

  const period = extractPeriodFromText(text);
  const drawDate = extractDrawDate(text);
  const claimDeadline = extractClaimDeadline(text);
  const summary = countPrizeSummary(rows);

  // 置信度
  let confidence = 0;
  if (tableHit) confidence += 0.4;
  if (rows.length >= 50) confidence += 0.2;
  if (rows.some((r) => r.invoice_amount != null)) confidence += 0.2;
  if (Object.keys(summary).length > 0) confidence += 0.2;
  confidence = Math.min(confidence, 1);

  const lowConf = rows.filter((r) => (r.confidence || 0) < 0.6).length;

  return {
    rows,
    detected_period: period ? period.period : null,
    detected_period_name: period ? period.period.replace("-", "年第") + "期" : null,
    detected_draw_date: drawDate,
    detected_claim_deadline: claimDeadline,
    prize_level_summary: summary,
    confidence: Math.round(confidence * 100) / 100,
    low_confidence_row_count: lowConf,
    row_count_match: false, // HTML 解析器无法独立确认，需要管理员在审核页确认
    parser_version: "v1.0.0"
  };
}

function mapRow(cells, map) {
  const get = (k) => (map[k] !== undefined ? cells[map[k]] : "");
  const code = get("invoice_code").replace(/\s+/g, "");
  const number = get("invoice_number").replace(/\s+/g, "");
  if (!number || number.length < 6) return null;
  const amount = parseAmount(get("invoice_amount"));
  const date = normalizeDate(get("invoice_date"));
  const lvlRaw = get("prize_level");
  const lvl = normalizePrize(lvlRaw);
  const prizeAmount = parseAmount(get("prize_amount"));

  const confidence =
    (code ? 0.2 : 0) +
    (number ? 0.3 : 0) +
    (amount != null ? 0.2 : 0) +
    (lvlRaw ? 0.2 : 0) +
    (date ? 0.1 : 0);

  return {
    raw_invoice_code: code,
    raw_invoice_number: number,
    invoice_date: date,
    invoice_amount: amount,
    prize_level: lvlRaw,
    prize_level_code: lvl.code,
    prize_amount: prizeAmount,
    claim_deadline: null, // 通常行级不写，从 batch 继承
    confidence: Math.min(0.99, Math.round(confidence * 100) / 100),
    parse_warnings: []
  };
}

function parseAmount(s) {
  if (s === null || s === undefined) return null;
  const m = String(s).replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
  if (!m) return null;
  const n = parseFloat(m[1]);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function normalizeDate(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
}

module.exports = {
  name: "generic_html",
  parse: async function parse(input) {
    return parseSync(input);
  }
};
