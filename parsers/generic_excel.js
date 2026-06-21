// parsers/generic_excel.js
// 通用 Excel 公告解析器。结构化程度最高，解析优先级 #1。
// 未安装 xlsx 时返回结构化错误（提示部署时安装依赖）。

const { normalize: normalizePrize } = require("../common/prize-level");

let XLSX = null;
try {
  XLSX = require("xlsx");
} catch (e) {
  // 延迟到调用时再报错
}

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

async function parse({ rawBuffer } = {}) {
  if (!rawBuffer) return empty("EMPTY_INPUT");
  if (!XLSX) return empty("XLSX_NOT_INSTALLED", "请在 cloudfunction 依赖中安装 xlsx");

  const wb = XLSX.read(rawBuffer, { type: "buffer" });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) return empty("NO_SHEET");
  const sheet = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false });
  if (aoa.length < 2) return empty("NO_DATA_ROWS");

  const header = aoa[0].map((c) => String(c || "").trim());
  const cmap = detectColumns(header);
  if (Object.keys(cmap).length < 2) return empty("HEADER_NOT_RECOGNIZED");

  const rows = [];
  for (let i = 1; i < aoa.length; i++) {
    const r = aoa[i];
    if (!r || r.length === 0) continue;
    const code = cmap.invoice_code !== undefined ? String(r[cmap.invoice_code] || "").trim() : "";
    const number =
      cmap.invoice_number !== undefined ? String(r[cmap.invoice_number] || "").trim() : "";
    if (!number) continue;
    const amount =
      cmap.invoice_amount !== undefined ? parseAmount(r[cmap.invoice_amount]) : null;
    const date =
      cmap.invoice_date !== undefined
        ? normalizeDate(r[cmap.invoice_date])
        : null;
    const prizeRaw =
      cmap.prize_level !== undefined ? String(r[cmap.prize_level] || "").trim() : "";
    const prizeAmount =
      cmap.prize_amount !== undefined ? parseAmount(r[cmap.prize_amount]) : null;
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
      confidence: 0.95, // Excel 结构化，置信度天然高
      parse_warnings: []
    });
  }

  // 期次/日期从文件名或表格外 metadata 取（这里没有 rawText，跳过）
  const summary = {};
  rows.forEach((r) => {
    if (r.prize_level) summary[r.prize_level] = (summary[r.prize_level] || 0) + 1;
  });
  const lowConf = rows.filter((r) => (r.confidence || 0) < 0.6).length;

  return {
    rows,
    detected_period: null,
    detected_period_name: null,
    detected_draw_date: null,
    detected_claim_deadline: null,
    prize_level_summary: summary,
    confidence: rows.length > 0 ? 0.95 : 0,
    low_confidence_row_count: lowConf,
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
  const n =
    typeof v === "number"
      ? v
      : parseFloat(String(v).replace(/,/g, "").replace(/[^\d.\-]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function normalizeDate(v) {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  const s = String(v);
  // Excel 序列号
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serial = parseFloat(s);
    // Excel epoch: 1899-12-30
    const ms = (serial - 25569) * 86400 * 1000;
    const d = new Date(ms);
    if (!isNaN(d.getTime()))
      return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const m = s.match(/(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/);
  if (!m) return null;
  return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

module.exports = { name: "generic_excel", parse };
