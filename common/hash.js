// common/hash.js
// 集中管理服务端 HMAC。发票号码使用业务密钥（ENV）；
// 该密钥不能写在前端，部署时由云函数环境变量 INVOICE_HASH_SECRET 或 SERVER_SECRET 注入。
//
// 务必保持入参字符串归一化（trim + 去除所有空白），否则同号不同格式会算出不同 hash。

const crypto = require("crypto");

function normalizeInvoice(value) {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\s+/g, "").trim();
}

function sha256Hex(input) {
  return crypto.createHash("sha256").update(String(input), "utf8").digest("hex");
}

function getSecret() {
  const secret =
    process.env.INVOICE_HASH_SECRET ||
    process.env.SERVER_SECRET ||
    process.env.INVOICE_HASH_SALT ||
    process.env.TCB_ENV_INVOICE_HASH_SALT;
  if (!secret || String(secret).length < 16) {
    throw new Error("Missing INVOICE_HASH_SECRET/SERVER_SECRET");
  }
  return String(secret);
}

function hmacHex(input) {
  return crypto.createHmac("sha256", getSecret()).update(String(input), "utf8").digest("hex");
}

function hashInvoiceCode(code) {
  return hmacHex("code::" + normalizeInvoiceKey(code));
}

function hashInvoiceNumber(number) {
  return hmacHex("num::" + normalizeInvoiceKey(number));
}

function hashInvoiceCodeNumber(code, number) {
  return hmacHex(
    "cn::" +
      normalizeInvoice(code) +
      "::" +
      normalizeInvoice(number)
  );
}

function hashSource(sourceId, url, contentHash) {
  return sha256Hex(
    "src::" +
      (sourceId || "") +
      "::" +
      (url || "") +
      "::" +
      (contentHash || "")
  );
}

// 归一化"发票号码 / 发票代码"入参：trim + 去全部空白 + 大写。
// 不同渠道抓来的号码常有空格 / 全角 / 大小写差异，必须归一化。
function normalizeInvoiceKey(s) {
  if (s === null || s === undefined) return "";
  return String(s).trim().replace(/\s+/g, "").toUpperCase();
}

function hashContent(content) {
  return crypto.createHash("sha256").update(String(content), "utf8").digest("hex");
}

module.exports = {
  hashContent,
  hashSource,
  hashInvoiceCode,
  hashInvoiceNumber,
  normalizeInvoiceKey
};
