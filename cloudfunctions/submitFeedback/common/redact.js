// common/redact.js
// 在写入 source_snapshots / auto_parsed_results 前调用，
// 防止完整发票号码 / 用户手机号 / 身份证 等敏感信息落入抓取快照。

function maskInvoiceNumber(number) {
  if (!number) return "";
  const s = String(number).replace(/\s+/g, "");
  if (s.length <= 4) return "****";
  if (s.length <= 6) return s.slice(0, 1) + "*".repeat(s.length - 2) + s.slice(-1);
  // 8 位  → 2 + 4 + 2 = 8 → "12****78"
  // 10 位 → 2 + 6 + 2 = 10 → "12******78"
  // 12 位 → 2 + 6 + 4 = 12 → "12******9012"
  if (s.length <= 10) return s.slice(0, 2) + "*".repeat(s.length - 4) + s.slice(-2);
  return s.slice(0, 2) + "*".repeat(s.length - 6) + s.slice(-4);
}

function maskAny(value, keepTail = 4) {
  if (value === null || value === undefined) return "";
  const s = String(value);
  if (s.length <= keepTail) return "****";
  return "****" + s.slice(-keepTail);
}

function maskPhone(phone) {
  if (!phone) return "";
  const s = String(phone);
  if (s.length < 7) return "****";
  return s.slice(0, 3) + "****" + s.slice(-4);
}

function maskIdCard(id) {
  if (!id) return "";
  const s = String(id);
  if (s.length < 8) return "****";
  return s.slice(0, 4) + "**********" + s.slice(-4);
}

/**
 * 扫描 raw_text 中的可疑敏感字段并替换。
 * 这里只做粗扫，避免在快照里出现完整票号/手机号。
 */
function sanitizeRawText(text) {
  if (!text) return text;
  let out = String(text);
  // 手机号 11 位 1[3-9]xxxxxxxxx
  out = out.replace(/\b(1[3-9])\d{9}\b/g, (m) => maskPhone(m));
  // 身份证 18 位末位 X
  out = out.replace(
    /\b(\d{4})\d{10}(\d{3}[\dXx])\b/g,
    (_m, head, tail) => head + "**********" + tail
  );
  return out;
}

module.exports = {
  maskInvoiceNumber,
  maskAny,
  maskPhone,
  maskIdCard,
  sanitizeRawText
};
