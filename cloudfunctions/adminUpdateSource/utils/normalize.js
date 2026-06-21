// utils/normalize.js
// 第四板块：字段规范化工具
// 依据：开发指南第 850-857 行
// 用途：在写入数据库、构建索引、做匹配之前统一字段格式，避免因格式差异导致误判

/**
 * 规范化发票日期
 *   接受："2024-01-15" / "2024/01/15" / "2024.01.15" / "20240115" / Date 对象 / "2024年01月15日"
 *   输出："2024-01-15"
 *   失败：返回 null（绝不抛异常 —— 上层据此判断为 INVALID_INVOICE_FIELDS）
 */
function normalizeInvoiceDate(input) {
  if (!input) return null;
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return input.toISOString().slice(0, 10);
  }
  const s = String(input).trim();

  // YYYYMMDD
  let m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return isValidDate(m[1], m[2], m[3]) ? `${m[1]}-${m[2]}-${m[3]}` : null;

  // YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  m = s.match(/^(\d{4})[\-\/\.](\d{1,2})[\-\/\.](\d{1,2})$/);
  if (m) {
    const mm = m[2].padStart(2, '0');
    const dd = m[3].padStart(2, '0');
    return isValidDate(m[1], mm, dd) ? `${m[1]}-${mm}-${dd}` : null;
  }

  // 2024年01月15日
  m = s.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日?$/);
  if (m) {
    const mm = m[2].padStart(2, '0');
    const dd = m[3].padStart(2, '0');
    return isValidDate(m[1], mm, dd) ? `${m[1]}-${mm}-${dd}` : null;
  }

  return null;
}

function isValidDate(y, m, d) {
  const yr = Number(y), mo = Number(m), dd = Number(d);
  if (mo < 1 || mo > 12) return false;
  if (dd < 1 || dd > 31) return false;
  const dt = new Date(Date.UTC(yr, mo - 1, dd));
  return dt.getUTCFullYear() === yr
      && dt.getUTCMonth() === mo - 1
      && dt.getUTCDate() === dd;
}

/**
 * 规范化金额
 *   接受：number / "88.5" / "￥88.50" / "88,500.00"
 *   输出：number（保留 2 位小数）
 *   失败：返回 null
 */
function normalizeAmount(input) {
  if (input === null || input === undefined || input === '') return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100) / 100;
  }
  let s = String(input).trim();
  // 去货币符号
  s = s.replace(/[￥¥$€£]/g, '');
  // 千分位逗号
  s = s.replace(/,/g, '');
  // 全角转半角
  s = s.replace(/[０-９．]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * 规范化期次
 *   接受："2024年第1期" / "2024-1" / "2024-Q1" / "2024-S1"
 *   输出：{ period: "2024-1", period_index: 1, period_year: 2024, period_half: null }
 *   半年期："2024年上半年" / "2024-S1" → period_half = 'S1'
 */
function normalizePeriod(input) {
  if (!input) return null;
  const s = String(input).trim();

  // 半年期 2024年上半年 / 2024年下半年 / 2024-S1 / 2024-S2
  let m = s.match(/^(\d{4})年(上|下)半年$/);
 if (m) {
   const half = m[2] === '上' ? 'S1' : 'S2';
   return { period_year: Number(m[1]), period_index: null, period_half: half, period: `${m[1]}-${half}` };
 }
  m = s.match(/^(\d{4})[\-\/]S([12])$/i);
  if (m) return { period_year: Number(m[1]), period_index: null, period_half: `S${m[2]}`, period: `${m[1]}-S${m[2]}` };

  // 第N期
  m = s.match(/^(\d{4})年第(\d+)期$/);
  if (m) return { period_year: Number(m[1]), period_index: Number(m[2]), period_half: null, period: `${m[1]}-${m[2]}` };

  m = s.match(/^(\d{4})[\-\/](\d{1,3})$/);
  if (m) return { period_year: Number(m[1]), period_index: Number(m[2]), period_half: null, period: `${m[1]}-${m[2]}` };

  return null;
}

/**
 * 规范化地区代码 —— 6 位数字
 */
function normalizeRegionCode(code) {
  const s = normalizeString(code);
  if (!/^\d{6}$/.test(s)) return null;
  return s;
}

function normalizeString(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[\s\-–—，,。]+/g, '');
}

/**
 * 计划单列市识别
 *   计划单列市：深圳 4403 / 大连 2102 / 青岛 3702 / 宁波 3302 / 厦门 3502
 *   依据：开发指南第 782 行"如果识别到计划单列市，优先返回计划单列市"
 */
const SEPARATELY_PLANNED_CITY_CODES = Object.freeze([
  '440300', // 深圳
  '210200', // 大连
  '370200', // 青岛
  '330200', // 宁波
  '350200'  // 厦门
]);

function isSeparatelyPlannedCity(code) {
  if (!code) return false;
  return SEPARATELY_PLANNED_CITY_CODES.includes(String(code));
}

module.exports = {
  normalizeInvoiceDate,
  normalizeAmount,
  normalizePeriod,
  normalizeRegionCode,
  isSeparatelyPlannedCity,
  SEPARATELY_PLANNED_CITY_CODES
};
