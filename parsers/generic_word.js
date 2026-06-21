// parsers/generic_word.js
// 通用 Word 公告解析器（.doc / .docx）。
// 优先 mammoth 解析 .docx，.doc 退化到文本提取或直接交给人工。
// 未安装 mammoth 时返回结构化错误。

const { normalize: normalizePrize } = require("../common/prize-level");

let mammoth = null;
try {
  mammoth = require("mammoth");
} catch (e) {
  // 延迟到调用时再报错
}

async function extractText(buffer) {
  if (!mammoth) {
    const err = new Error("MAMMOTH_NOT_INSTALLED");
    err.code = "MAMMOTH_NOT_INSTALLED";
    throw err;
  }
  const r = await mammoth.extractRawText({ buffer });
  return r.value;
}

async function parse({ rawBuffer } = {}) {
  if (!rawBuffer) return empty("EMPTY_INPUT");
  let text = "";
  try {
    text = await extractText(rawBuffer);
  } catch (e) {
    return empty(e.code || "WORD_PARSE_FAILED", e.message);
  }
  if (!text) return empty("EMPTY_TEXT");

  // 与 generic_pdf 类似的行扫描
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inv = line.match(/(\d{10,12})[\s,，]+(\d{8,12})/);
    if (!inv) continue;
    const amountM = (line + " " + (lines[i + 1] || "")).match(/(\d+(?:\.\d+)?)\s*元/);
    const prizeM = (line + " " + (lines[i + 1] || "")).match(
      /(特等奖|一等奖|二等奖|三等奖|四等奖|五等奖|六等奖|参与奖|幸运奖|纪念奖)/
    );
    if (!prizeM) continue;
    const amount = amountM ? parseFloat(amountM[1]) : null;
    const lvl = normalizePrize(prizeM[1]);
    rows.push({
      raw_invoice_code: inv[1],
      raw_invoice_number: inv[2],
      invoice_date: null,
      invoice_amount: amount,
      prize_level: prizeM[1],
      prize_level_code: lvl.code,
      prize_amount: null,
      claim_deadline: null,
      confidence: amount != null ? 0.85 : 0.6,
      parse_warnings: amount == null ? ["amount_missing"] : []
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
    confidence: rows.length > 0 ? 0.85 : 0,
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

module.exports = { name: "generic_word", parse };
