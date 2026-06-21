// utils/mask.js
// 第四板块：字段脱敏 / 展示用函数
// 依据：开发指南第 850-866 行

/**
 * 发票号码脱敏 —— 仅展示后 4 位
 * 与开发指南示例保持一致：
 *   function maskInvoiceNumber(num) {
 *     if (!num) return "";
 *     return "****" + String(num).slice(-4);
 *   }
 */
function maskInvoiceNumber(num) {
  if (!num) return '';
  const s = String(num);
  if (s.length <= 4) return '****' + s;
  return '****' + s.slice(-4);
}

/**
 * 校验码后 6 位 → 仅展示后 2 位
 */
function maskCheckCode(checkCodeLast6) {
  if (!checkCodeLast6) return '';
  const s = String(checkCodeLast6).slice(-6);
  if (s.length <= 2) return '**' + s;
  return '****' + s.slice(-2);
}

/**
 * 金额展示 → 自动保留 2 位小数 + 千分位
 */
function formatAmount(amount) {
  if (amount === null || amount === undefined || amount === '') return '';
  const n = Number(amount);
  if (!Number.isFinite(n)) return '';
  return n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * openid 脱敏 —— 仅用于客服会话、审计日志
 */
function maskOpenid(openid) {
  if (!openid) return '';
  const s = String(openid);
  if (s.length <= 6) return '****';
  return s.slice(0, 3) + '****' + s.slice(-3);
}

module.exports = {
  maskInvoiceNumber,
  maskCheckCode,
  formatAmount,
  maskOpenid
};
