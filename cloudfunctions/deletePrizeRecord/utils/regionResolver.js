// utils/regionResolver.js
// 第四板块：地区识别 + 计划单列市优先
// 依据：开发指南第 770-792 行 detectRegion

const { normalizeRegionCode, isSeparatelyPlannedCity } = require('./normalize');

/**
 * 推断发票代码对应的地区（前 4 位对应省/直辖市/自治区，第 5-6 位是地市代码）
 * 注意：发票代码第 1-4 位传统上是行政区划代码的前 4 位
 *   例：深圳 4403 → 发票代码通常以 "4403" 开头 → 440300
 *       广东 4400 → "4400" 开头 → 440000（广东省级）
 *       上海 3100 → "3100" → 310000（直辖市）
 *       深圳计划单列：识别为 "440300" 而非 "440000"（广东省）
 */
function inferRegionFromInvoiceCode(invoiceCode) {
  if (!invoiceCode) return null;
  const s = String(invoiceCode).replace(/\D/g, '');
  if (s.length < 6) return null;
  const prefix4 = s.slice(0, 4);
  // 直辖市 / 港澳
  const DIRECT = ['1100', '1200', '3100', '5000', '8100', '8200']; // 京/津/沪/渝/港/澳
  if (DIRECT.includes(prefix4)) {
    if (prefix4 === '1100') return '110000';
    if (prefix4 === '1200') return '120000';
    if (prefix4 === '3100') return '310000';
    if (prefix4 === '5000') return '500000';
    if (prefix4 === '8100') return '810000';
    if (prefix4 === '8200') return '820000';
  }
  // 其他：拼成 6 位；末两位补 00 表示地市
  const region = prefix4 + '00';
  // 计划单列市识别：地区代码前 4 位属于 5 个计划单列市之一 → 升级为市代码
  const SEP_PREFIXES = ['4403', '2102', '3702', '3302', '3502'];
  if (SEP_PREFIXES.includes(prefix4)) {
    return prefix4 + '00'; // 已经是 6 位
  }
  return region;
}

/**
 * 从多张候选发票中推断最佳地区（多张时取出现频次最高；若出现计划单列市，优先返回计划单列市）
 */
function inferRegionFromInvoices(invoices = []) {
  const counts = new Map();
  for (const inv of invoices) {
    const r = inferRegionFromInvoiceCode(inv && inv.invoice_code);
    if (!r) continue;
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  if (counts.size === 0) return null;

  // 计划单列市优先
  for (const [r] of counts) {
    if (isSeparatelyPlannedCity(r)) return r;
  }
  // 否则频次最高
  let best = null, bestCount = -1;
  for (const [r, c] of counts) {
    if (c > bestCount) { best = r; bestCount = c; }
  }
  return best;
}

/**
 * 决定最终地区
 *   1. 手动选择优先
 *   2. 否则从发票代码识别
 *   3. 都没有 → 返回 need_manual_select=true
 */
function resolveRegion({ manualRegionCode, invoiceCode, invoiceNumber }) {
  const manual = normalizeRegionCode(manualRegionCode);
  if (manual) {
    return {
      region_code: manual,
      confidence: 'high',
      need_manual_select: false,
      source: 'manual'
    };
  }
  const inferred = inferRegionFromInvoiceCode(invoiceCode);
  if (inferred) {
    return {
      region_code: inferred,
      confidence: 'high',
      need_manual_select: false,
      source: 'invoice_code'
    };
  }
  return {
    region_code: '',
    confidence: 'none',
    need_manual_select: true,
    source: 'none'
  };
}

module.exports = {
  inferRegionFromInvoiceCode,
  inferRegionFromInvoices,
  resolveRegion,
  isSeparatelyPlannedCity
};
