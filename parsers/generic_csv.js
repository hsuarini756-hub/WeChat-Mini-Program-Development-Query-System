// parsers/generic_csv.js
// 通用 CSV 公告解析器。结构化程度最高。
// 头部列名同 generic_excel；行级字段一一对齐。

const { normalize: normalizePrize } = require("../common/prize-level");

const HEADER_MAP = {
  invoice_code: ["发票代码", "代码"],
  invoice_number: ["发票号码", "号码"],
  invoice_date: ["开票日期", "发票日期", "日期"],
  invoice_amount: ["金额", "开票金额"],
  prize_level: ["奖项", "中奖等级", "奖等"],
  prize_amount: ["奖金", "中奖金额"]
};

function detectColumns(headerRow) {
  const map = {};
  headerRow.forEach((cell, idx) => {
    const text = String(cell || "").trim();
    for (const [k, list] of Object.entries(HEADER_MAP)) {
      if (list.some((m) => text.includes(m))) {
        if (map[k] === undefined) map[k] = idx;
      }
    }
  });
  return map;
}

function parseCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuote = false;
      } else {
        cur += ch;
      }
    } else {
      if (ch === "," || ch === "\t") {
        out.push(cur);
        cur = "";
      } else if (ch === '"') {
        inQuote = true;
      } else {
        cur += ch;
      }
    }
  }
  out.push(cur);
  return out;
}

async function parse({ rawText = "" } = {}) {
  if (!rawText) return empty("EMPTY_INPUT");
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return empty("NO_DATA_ROWS");

  const header = parseCsvLine(lines[0]).map((c) => c.trim());
  const cmap = detectColumns(header);
  if (Object.keys(cmap).length < 2) return empty("HEADER_NOT_RECOGNIZED");

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
    const code = cmap.invoice_code !== undefined ? String(cells[cmap.invoice_code] || "").trim() : "";
    const number =
      cmap.invoice_number !== undefined ? String(cells[cmap.invoice_number] || "").trim() : "";
    if (!number) continue;
    const amount =
      cmap.invoice_amount !== undefined ? parseAmount(cells[cmap.invoice_amount]) : null;
    const date =
      cmap.invoice_date !== undefined ? normalizeDate(cells[cmap.invoice_date]) : null;
    const prizeRaw =
      cmap.prize_level !== undefined ? String(cells[cmap.prize_level] || "").trim() : "";
    const prizeAmount =
      cmap.prize_amount !== undefined ? parseAmount(cells[cmap.prize_amount]) : null;
    const lvl = normalizePrize(prizeRaw);

    rows.push({
      raw_invoice_code: code,
      raw_invoice_number: number,
      invoice_date: date,
      invoice_amount: amount,
      prize_level: prizeRaw,
      prize_level_code: lvl.code,
      prize_amount: prizeAmount,
      claim_deadline: null,
      confidence: 0.95,
      parse_warnings: []
    });
  }

  const summary = {};
  rows.forEach((r) => {
    if (r.prize_level) summary[r.prize_level] = (summary[r.prize_level] || 0) + 1;
  });
  return {
    rows,
    detected_period: null,
    detected_period_name: null,
    detected_draw_date: null,
    detected_claim_deadline: null,
    prize_level_summary: summary,
    confidence: rows.length > 0 ? 0.95 : 0,
    low_confidence_row_count: 0,
    row_count_match: false,
    parser_version: "v1.0.0"
  };
}

function empty(code, msg) {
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
    error: code,
    error_message: msg || ""
  };
}

function parseAmount(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(/,/g, "").replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function normalizeDate(v) {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v);
  const m = s.match(/(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
}

module.exports = { name: "generic_csv", parse };
