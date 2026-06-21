// parsers/generic_pdf.js
// 通用 PDF 公告解析器。
// 实现：使用 pdf-parse 提取文本，再用正则识别「发票代码 + 号码 + 金额 + 奖项」
// 未安装 pdf-parse 时返回结构化错误（提示部署时安装依赖）。

const { normalize: normalizePrize } = require("../common/prize-level");

let pdfParse = null;
try {
  pdfParse = require("pdf-parse");
} catch (e) {
  // 延迟到调用时再报错
}

const PATTERNS = {
  // 多个字段允许换行或空格分隔
  invoice: /(\d{8,12})[\s\S]{0,40}?(\d{8,12})/g,
  amount: /(\d+(?:\.\d+)?)\s*元/g,
  prizeLevel: /(特等奖|一等奖|二等奖|三等奖|四等奖|五等奖|六等奖|参与奖|幸运奖|纪念奖)/g,
  period: /(\d{4})\s*年\s*第?\s*(\d{1,2})\s*期/g,
  drawDate: /开奖[日日期：:]*\s*(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/g,
  claim: /兑奖截止[日日期：:]*\s*(\d{4})[-\/年.](\d{1,2})[-\/月.](\d{1,2})/g
};

function extractText(buffer) {
  if (!pdfParse) {
    const err = new Error("PDF_PARSER_NOT_INSTALLED");
    err.code = "PDF_PARSER_NOT_INSTALLED";
    throw err;
  }
  return pdfParse(buffer).then((r) => r.text);
}

async function parse({ rawBuffer } = {}) {
  if (!rawBuffer) {
    return empty("EMPTY_INPUT");
  }
  let text = "";
  try {
    text = await extractText(rawBuffer);
  } catch (e) {
    return empty(e.code || "PDF_PARSE_FAILED", e.message);
  }
  if (!text) return empty("EMPTY_TEXT");

  // 按行扫描，每行尝试一次匹配
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows = [];
  const periodMatch = text.match(PATTERNS.period);
  const drawDateMatch = text.match(PATTERNS.drawDate);
  const claimMatch = text.match(PATTERNS.claim);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // 把号码和代码当成一对
    const inv = line.match(/(\d{10,12})[\s,，]+(\d{8,12})/);
    if (!inv) continue;
    const amountM = (line + " " + (lines[i + 1] || "")).match(PATTERNS.amount);
    const prizeM = (line + " " + (lines[i + 1] || "")).match(PATTERNS.prizeLevel);
    if (!prizeM) continue;
    const code = inv[1];
    const number = inv[2];
    const amount = amountM ? parseFloat(amountM[1]) : null;
    const prizeRaw = prizeM[1];
    const lvl = normalizePrize(prizeRaw);
    rows.push({
      raw_invoice_code: code,
      raw_invoice_number: number,
      invoice_date: null, // PDF 行级日期常常缺失，从 batch 继承
      invoice_amount: amount,
      prize_level: prizeRaw,
      prize_level_code: lvl.code,
      prize_amount: null,
      claim_deadline: null,
      confidence: amount != null ? 0.85 : 0.65,
      parse_warnings: amount == null ? ["amount_missing"] : []
    });
  }

  // 置信度：行数 + 关键字段命中率
  let confidence = 0;
  if (rows.length > 0) confidence += 0.3;
  if (rows.length >= 50) confidence += 0.2;
  if (rows.every((r) => r.invoice_amount != null)) confidence += 0.2;
  if (periodMatch && drawDateMatch) confidence += 0.2;
  if (claimMatch) confidence += 0.1;
  confidence = Math.min(1, Math.round(confidence * 100) / 100);

  const summary = {};
  rows.forEach((r) => {
    summary[r.prize_level] = (summary[r.prize_level] || 0) + 1;
  });
  const lowConf = rows.filter((r) => (r.confidence || 0) < 0.6).length;

  return {
    rows,
    detected_period:
      periodMatch && periodMatch[1] && periodMatch[2]
        ? periodMatch[1] + "-" + String(periodMatch[2]).padStart(2, "0")
        : null,
    detected_period_name:
      periodMatch && periodMatch[1] && periodMatch[2]
        ? periodMatch[1] + "年第" + periodMatch[2] + "期"
        : null,
    detected_draw_date:
      drawDateMatch && drawDateMatch[1]
        ? `${drawDateMatch[1]}-${String(drawDateMatch[2]).padStart(2, "0")}-${String(
            drawDateMatch[3]
          ).padStart(2, "0")}`
        : null,
    detected_claim_deadline:
      claimMatch && claimMatch[1]
        ? `${claimMatch[1]}-${String(claimMatch[2]).padStart(2, "0")}-${String(
            claimMatch[3]
          ).padStart(2, "0")}`
        : null,
    prize_level_summary: summary,
    confidence,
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

module.exports = { name: "generic_pdf", parse };
