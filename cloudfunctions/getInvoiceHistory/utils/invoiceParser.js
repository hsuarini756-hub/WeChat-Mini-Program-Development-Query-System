// utils/invoiceParser.js
// 第四板块：发票二维码文本解析
// 依据：开发指南第 744-768 行 parseInvoice
//
// 输入：原始 QR 文本（不同地区 / 票样格式可能不同）
// 输出：发票代码、号码、开票日期、金额、校验码后 6 位
//
// 国内增值税发票二维码常见格式（截至 2024）：
//   1. 新版电子发票（全面数字化）：01,02,31,32,... + 票面信息 + 加密签名（base64）
//      例：01,01,24442000000012345678,24442000000012345678,20240115,88.50,20240115102030456789,...
//      ⚠️ 自 2022 年起，全电发票二维码本身即为加密签名串，无法离线解密。
//      本解析器仅识别二维码中的明文/半结构化字段；加密签名不在本工具内处理。
//   2. 旧版纸质发票：票面字段以制表符或逗号分隔
//      例：01,044002000000,12345678,20240115,88.50,1234
//   3. 极少数地方自定义纯文本：发票代码+发票号码+开票日期+金额+校验码
//
// 策略：宽松匹配 + 多格式兼容；解析失败时返回 success=false，前端回退到手动录入。

const { normalizeInvoiceDate, normalizeAmount } = require('./normalize');

/**
 * 解析发票二维码文本
 * @param {string} rawQrText  原始二维码文本
 * @returns {{
 *   success: boolean,
 *   invoice: {
 *     invoice_code: string,
 *     invoice_number: string,
 *     invoice_date: string,    // YYYY-MM-DD 或 ''
 *     invoice_amount: number,  // 或 0
 *     check_code_last6: string,
 *     raw_text: string,
 *     format_hint: string      // 给前端的提示
 *   }
 * }}
 */
function parseInvoice(rawQrText) {
  const raw = rawQrText == null ? '' : String(rawQrText);
  const trimmed = raw.trim();

  // 空输入直接失败
  if (!trimmed) {
    return failResult(raw, 'empty_input');
  }

  const decodedTrimmed = safeDecodeURIComponent(trimmed);
  const structured = tryParseStructuredText(decodedTrimmed);
  if (structured) return okResult(structured, raw, structured.format_hint || 'structured');

  // 优先级 1：逗号分隔的票面字段。普通二维码也常以 01 开头，先走标准字段更稳。
  const commaSplit = tryParseDelimited(decodedTrimmed, ',');
  if (commaSplit) return okResult(commaSplit, raw, 'csv');

  // 优先级 2：全电发票新版（以数字代号开头，长度较大）
  const digital = tryParseDigitalInvoice(decodedTrimmed);
  if (digital) return okResult(digital, raw, 'digital_v2');

  // 优先级 3：制表符 / 竖线 / 分号分隔
  const otherDelim = tryParseDelimitedMulti(decodedTrimmed);
  if (otherDelim) return okResult(otherDelim, raw, otherDelim.format_hint);

  // 优先级 4：键值对风格（"code=...;number=...;date=..." 极少）
  const kvResult = tryParseKeyValue(decodedTrimmed);
  if (kvResult) return okResult(kvResult, raw, 'kv');

  // 优先级 5：部分票面码/链接只暴露发票号码；查询功能允许只按号码核对。
  const numberOnly = tryParseInvoiceNumberOnly(decodedTrimmed);
  if (numberOnly) return okResult(numberOnly, raw, 'number_only');

  // 全部失败
  return failResult(raw, 'unrecognized_format');
}

function okResult(fields, raw, hint) {
  return {
    success: true,
    invoice: {
      invoice_code: fields.invoice_code || '',
      invoice_number: fields.invoice_number || '',
      invoice_date: fields.invoice_date || '',
      invoice_amount: typeof fields.invoice_amount === 'number' ? fields.invoice_amount : 0,
      check_code_last6: fields.check_code_last6 || '',
      raw_text: raw,
      format_hint: hint || 'unknown'
    }
  };
}

function failResult(raw, hint) {
  return {
    success: false,
    invoice: {
      invoice_code: '',
      invoice_number: '',
      invoice_date: '',
      invoice_amount: 0,
      check_code_last6: '',
      raw_text: raw,
      format_hint: hint || 'unrecognized_format'
    }
  };
}

/**
 * 新版全电发票（数字发票）二维码：
 *   以 "01," 开头；后面是数字类别 + 发票代码 + 发票号码 + 开票日期 + 金额 + ...
 *   全电发票没有传统"发票代码"，通常对应字段填"-"或空。
 *   我们至少尝试抽出号码、日期、金额。
 */
function tryParseDigitalInvoice(s) {
  if (!/^0[123]?,\d/.test(s)) return null;
  const parts = s.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length < 5) return null;

  // 不同票样：日期 8 位、金额可解析为 float
  let dateIdx = -1, amtIdx = -1;
  for (let i = 0; i < parts.length; i++) {
    if (dateIdx === -1 && normalizeInvoiceDate(parts[i])) {
      // 第一个 8 位数字，且后续有看起来像金额的
      dateIdx = i;
    } else if (dateIdx !== -1 && amtIdx === -1 && normalizeAmount(parts[i]) !== null) {
      amtIdx = i;
      break;
    }
  }
  if (dateIdx === -1 || amtIdx === -1) return null;

  const invoiceNumber = parts[dateIdx - 1] || '';
  const invoiceDate = normalizeInvoiceDate(parts[dateIdx]) || '';
  const invoiceAmount = normalizeAmount(parts[amtIdx]) || 0;

  // 全电发票通常不带独立 6 位校验码，从末尾提取最后 6 位数字作为后 6 位
  const checkCodeLast6 = extractLastDigits(s, 6);

  return {
    invoice_code: '', // 全电发票没有"发票代码"概念
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    invoice_amount: invoiceAmount,
    check_code_last6: checkCodeLast6
  };
}

/**
 * 通用分隔符解析（逗号 / 竖线 / 分号 / 制表符）
 * 期望字段：发票代码(10~12位), 发票号码(8~20位), 开票日期(YYYYMMDD或YYYY-MM-DD), 金额, [校验码后6位]
 */
function tryParseDelimited(s, delim) {
  const parts = s.split(delim).map(p => p.trim()).filter(Boolean);
  return matchStandardFields(parts);
}

function tryParseDelimitedMulti(s) {
  for (const d of ['\t', '|', ';', '，']) {
    if (!s.includes(d)) continue;
    const parts = s.split(d).map(p => p.trim()).filter(Boolean);
    const hit = matchStandardFields(parts);
    if (hit) { hit.format_hint = `delim_${d === '\t' ? 'tab' : d}`; return hit; }
  }
  return null;
}

function matchStandardFields(parts) {
  if (parts.length < 4) return null;

  let codeIdx = -1, numIdx = -1, dateIdx = -1, amtIdx = -1, chkIdx = -1;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (codeIdx === -1 && /^\d{10,12}$/.test(p)) { codeIdx = i; continue; }
    if (numIdx === -1 && /^\d{8,20}$/.test(p)) { numIdx = i; continue; }
    if (dateIdx === -1 && (normalizeInvoiceDate(p) || /^\d{8}$/.test(p))) { dateIdx = i; continue; }
    if (amtIdx === -1 && dateIdx !== -1 && normalizeAmount(p) !== null) { amtIdx = i; continue; }
    if (chkIdx === -1 && /^\d{6,20}$/.test(p) && i > amtIdx) { chkIdx = i; break; }
  }

  if (numIdx === -1 || dateIdx === -1 || amtIdx === -1) return null;

  return {
    invoice_code: codeIdx !== -1 ? parts[codeIdx] : '',
    invoice_number: parts[numIdx],
    invoice_date: normalizeInvoiceDate(parts[dateIdx]) || '',
    invoice_amount: normalizeAmount(parts[amtIdx]) || 0,
    check_code_last6: chkIdx !== -1 ? String(parts[chkIdx]).slice(-6) : extractLastDigits(parts.join(','), 6)
  };
}

/**
 * 键值对风格（极少见，但某些地方性票样会有）：
 *   code=044002000000;number=12345678;date=2024-01-15;amount=88.50;check=123456
 */
function tryParseKeyValue(s) {
  const map = {};
  s.split(/[;,\n]/).forEach(kv => {
    const idx = kv.indexOf('=');
    if (idx > 0) {
      const k = normalizeKey(kv.slice(0, idx));
      const v = kv.slice(idx + 1).trim();
      if (k && v) map[k] = v;
    }
  });
  const number = map.NUMBER || map.INVOICE_NUMBER || map['发票号码'];
  const date   = map.DATE   || map.INVOICE_DATE   || map['开票日期'];
  const amount = map.AMOUNT || map.INVOICE_AMOUNT || map['金额'];
  const code   = map.CODE   || map.INVOICE_CODE   || map['发票代码'] || '';
  const chk    = map.CHECK  || map.CHECK_CODE    || map['校验码'] || '';

  if (!number || !date || !amount) return null;

  const dateNorm = normalizeInvoiceDate(date);
  const amtNorm = normalizeAmount(amount);
  if (!dateNorm || amtNorm === null) return null;

  return {
    invoice_code: code,
    invoice_number: number,
    invoice_date: dateNorm,
    invoice_amount: amtNorm,
    check_code_last6: String(chk).slice(-6) || extractLastDigits(s, 6)
  };
}

function tryParseStructuredText(s) {
  const jsonFields = tryParseJsonFields(s);
  if (jsonFields) return jsonFields;

  const urlFields = tryParseUrlFields(s);
  if (urlFields) return urlFields;

  return null;
}

function tryParseJsonFields(s) {
  const text = String(s || '').trim();
  if (!/^[\[{]/.test(text)) return null;

  try {
    const parsed = JSON.parse(text);
    const obj = Array.isArray(parsed) ? parsed[0] : parsed;
    if (!obj || typeof obj !== 'object') return null;
    const number = pickField(obj, ['fphm', 'fp_hm', 'invoiceNo', 'invoiceNumber', 'invoice_number', 'number', 'no', '发票号码', '票号', '号码']);
    if (!number) return null;
    const date = pickField(obj, ['kprq', 'date', 'invoiceDate', 'invoice_date', '开票日期']);
    const amount = pickField(obj, ['je', 'amount', 'invoiceAmount', 'invoice_amount', '金额', '价税合计']);
    return {
      invoice_code: pickField(obj, ['fpdm', 'code', 'invoiceCode', 'invoice_code', '发票代码']) || '',
      invoice_number: normalizeInvoiceNumber(number),
      invoice_date: normalizeInvoiceDate(date) || '',
      invoice_amount: normalizeAmount(amount) || 0,
      check_code_last6: String(pickField(obj, ['jym', 'check', 'checkCode', 'check_code', '校验码']) || '').slice(-6),
      format_hint: 'json'
    };
  } catch (e) {
    return null;
  }
}

function tryParseUrlFields(s) {
  const text = String(s || '').trim();
  if (!/[?&#]/.test(text)) return null;
  const queryText = text.includes('?') ? text.slice(text.indexOf('?') + 1) : text.replace(/^[^#&]*[#&]?/, '');
  const params = {};
  queryText.split(/[&#]/).forEach(pair => {
    const idx = pair.indexOf('=');
    if (idx <= 0) return;
    const key = normalizeKey(pair.slice(0, idx));
    const value = safeDecodeURIComponent(pair.slice(idx + 1));
    if (key && value) params[key] = value;
  });

  const number = params.FPHM || params.FP_HM || params.INVOICENO || params.INVOICENUMBER || params.INVOICE_NUMBER || params.NUMBER || params.NO;
  if (!number) return null;

  return {
    invoice_code: params.FPDM || params.CODE || params.INVOICECODE || params.INVOICE_CODE || '',
    invoice_number: normalizeInvoiceNumber(number),
    invoice_date: normalizeInvoiceDate(params.KPRQ || params.DATE || params.INVOICEDATE || params.INVOICE_DATE) || '',
    invoice_amount: normalizeAmount(params.JE || params.AMOUNT || params.INVOICEAMOUNT || params.INVOICE_AMOUNT) || 0,
    check_code_last6: String(params.JYM || params.CHECK || params.CHECKCODE || params.CHECK_CODE || '').slice(-6),
    format_hint: 'url'
  };
}

function pickField(obj, keys) {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  }
  return '';
}

function tryParseInvoiceNumberOnly(s) {
  const decoded = safeDecodeURIComponent(s);
  const named = decoded.match(/(?:fphm|fp_hm|fapiaohaoma|invoice[_-]?(?:no|number)|invoiceNo|invoiceNumber|fpdmhm|number|发票号码|票号|号码)\s*[=:：]\s*([A-Za-z0-9]{8,24})/i);
  if (named) return numberOnlyFields(named[1]);

  const param = decoded.match(/[?&#](?:fphm|fp_hm|fapiaohaoma|invoiceNo|invoiceNumber|invoice_number|fpdmhm|number|no)=([A-Za-z0-9%]{8,48})/i);
  if (param) return numberOnlyFields(safeDecodeURIComponent(param[1]));

  const direct = normalizeInvoiceNumber(decoded);
  if (/^[A-Z0-9]{8,24}$/.test(direct) && !looksLikeDate(direct)) {
    return numberOnlyFields(direct);
  }

  const tokens = (decoded.match(/[A-Za-z0-9]{8,24}/g) || [])
    .map(normalizeInvoiceNumber)
    .filter(item => item.length >= 8 && !looksLikeDate(item) && !/^0{6,}$/.test(item));
  if (!tokens.length) return null;
  tokens.sort((a, b) => scoreInvoiceToken(b) - scoreInvoiceToken(a));
  return numberOnlyFields(tokens[0]);
}

function numberOnlyFields(invoiceNumber) {
  const normalized = normalizeInvoiceNumber(invoiceNumber);
  if (!/^[A-Z0-9]{8,24}$/.test(normalized)) return null;
  return {
    invoice_code: '',
    invoice_number: normalized,
    invoice_date: '',
    invoice_amount: 0,
    check_code_last6: ''
  };
}

function normalizeInvoiceNumber(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function safeDecodeURIComponent(value) {
  let text = String(value || '').trim();
  for (let i = 0; i < 3; i += 1) {
    try {
      const decoded = decodeURIComponent(text);
      if (decoded === text) return text;
      text = decoded;
    } catch (e) {
      return text;
    }
  }
  return text;
}

function looksLikeDate(value) {
  const text = String(value || '');
  if (!/^\d{8}$/.test(text)) return false;
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(4, 6));
  const day = Number(text.slice(6, 8));
  return year >= 2000 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31;
}

function scoreInvoiceToken(value) {
  const text = String(value || '');
  let score = text.length;
  if (/^\d+$/.test(text)) score += 8;
  if (text.length >= 10 && text.length <= 20) score += 4;
  return score;
}

function extractLastDigits(s, n) {
  const matches = s.match(/\d+/g) || [];
  const joined = matches.join('');
  return joined.slice(-n);
}

function normalizeKey(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .trim()
    .toUpperCase()
    .replace(/[\s\-_，,。]+/g, '');
}

module.exports = {
  parseInvoice,
  // 单独暴露供测试
  _tryParseDigitalInvoice: tryParseDigitalInvoice,
  _tryParseDelimited: tryParseDelimited,
  _tryParseKeyValue: tryParseKeyValue,
  _tryParseInvoiceNumberOnly: tryParseInvoiceNumberOnly
};
