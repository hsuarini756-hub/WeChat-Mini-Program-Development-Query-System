// utils/hash.js
// 第四板块：发票敏感字段单向 HMAC
// 依据：开发指南第 850-857 行
//
// 关键约束：
//   1. 仅对规范化后的字段做哈希
//   2. 使用服务端 HMAC 密钥（环境变量注入）
//   3. 哈希结果作为查询键写入 lottery_results.invoice_code_hash / invoice_number_hash 等索引字段
//   4. 不可逆 —— 不允许从 hash 反推原文
//
// 我们使用 Node 自带 crypto.createHmac('sha256')，无外部依赖；CloudBase 云函数运行环境已内置。

const crypto = require('crypto');

const HASH_VERSION = 'v1';

function getSecret() {
  const secret = process.env.INVOICE_HASH_SECRET
    || process.env.SERVER_SECRET
    || process.env.INVOICE_HASH_SALT;
  if (!secret || String(secret).length < 16) {
    throw new Error('Missing INVOICE_HASH_SECRET/SERVER_SECRET');
  }
  return String(secret);
}

/**
 * 规范化字符串：去首尾空白、转大写、去除常见分隔符（发票号常见 " " / "-" / 中文逗号）
 */
function normalize(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—，,、_]+/g, '');
}

function hmacHex(input) {
  return crypto
    .createHmac('sha256', getSecret())
    .update(String(input))
    .digest('hex');
}

/**
 * 哈希发票代码
 * 字段规范化后做 HMAC-SHA256。
 */
function hashInvoiceCode(code) {
  return hmacHex('invoice_code|' + normalize(code));
}

/**
 * 哈希发票号码（核心匹配字段）
 */
function hashInvoiceNumber(number) {
  return hmacHex('invoice_number|' + normalize(number));
}

/**
 * 哈希校验码后 6 位
 */
function hashCheckCode(checkCodeLast6) {
  const v = String(checkCodeLast6 || '').slice(-6);
  return hmacHex('check_code|' + normalize(v));
}

function hashOpenid(openid) {
  return hmacHex('openid|' + normalize(openid));
}

function normalizePhonePrefix3(value) {
  const s = String(value || '').replace(/\D/g, '');
  return s.length === 3 ? s : '';
}

function normalizePhoneSuffix4(value) {
  const s = String(value || '').replace(/\D/g, '');
  return s.length === 4 ? s : '';
}

function normalizeNameInitial(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  return Array.from(s)[0] || '';
}

function hashIdentityFragment({ region_code, period, phone_prefix3, phone_suffix4, name_initial }) {
  const prefix = normalizePhonePrefix3(phone_prefix3);
  const suffix = normalizePhoneSuffix4(phone_suffix4);
  const initial = normalizeNameInitial(name_initial);
  return hmacHex([
    'identity_fragment',
    normalize(region_code),
    normalize(period),
    prefix,
    suffix,
    initial
  ].join('|'));
}

/**
 * 复合键：用于多字段复合索引（region + period + invoice_number_hash）
 */
function compositeMatchKey(regionCode, period, invoiceNumberHash) {
  return [normalize(regionCode), String(period || ''), invoiceNumberHash].join('|');
}

module.exports = {
  normalize,
  HASH_VERSION,
  hashInvoiceCode,
  hashInvoiceNumber,
  hashCheckCode,
  hashOpenid,
  hashIdentityFragment,
  normalizePhonePrefix3,
  normalizePhoneSuffix4,
  normalizeNameInitial,
  compositeMatchKey
};
