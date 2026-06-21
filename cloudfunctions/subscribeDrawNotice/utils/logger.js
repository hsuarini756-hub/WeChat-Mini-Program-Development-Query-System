// utils/logger.js
// 第四板块：云函数日志工具
// 统一封装：调用云函数日志 + query_logs 集合写入 + 错误堆栈收集

const { maskInvoiceNumber, maskCheckCode, maskOpenid } = require('./mask');
const { hashOpenid } = require('./hash');

function nowMs() { return Date.now(); }
function nowIso() { return new Date().toISOString(); }

/**
 * 写入 query_logs 集合（开发指南第 824 行"保存查询日志"）
 * 调用方传 db（云开发数据库实例）
 */
async function writeQueryLog(db, {
  openid, action, input, output, errcode, latencyMs, ip, ua
}) {
  try {
    await db.collection('query_logs').add({
      data: {
        openid_hash: openid ? hashOpenid(openid) : '',
        openid_masked: maskOpenid(openid),
        action: action || 'unknown',
        input_summary: summarize(redactSensitive(input)),
        output_summary: summarize(redactSensitive(output)),
        errcode: errcode || 'OK',
        latency_ms: typeof latencyMs === 'number' ? latencyMs : 0,
        ip: ip || '',
        ua: ua || '',
        created_at: nowMs(),
        created_date: nowIso().slice(0, 10)
      }
    });
  } catch (e) {
    // 日志写入失败不能影响主流程
    console.error('[writeQueryLog] failed', e && e.message);
  }
}

function summarize(obj) {
  if (!obj) return null;
  try {
    const s = JSON.stringify(obj);
    if (s.length <= 1000) return obj;
    return { _truncated: true, _preview: s.slice(0, 800) };
  } catch (e) {
    return { _unserializable: true };
  }
}

function redactSensitive(value) {
  if (Array.isArray(value)) return value.slice(0, 50).map(redactSensitive);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (/raw_qr|raw_text|body_text|body_pdf|password|admin_token/i.test(k)) {
      out[k] = '[redacted]';
    } else if (/invoice_number$/i.test(k)) {
      out.invoice_number_masked = maskInvoiceNumber(v);
    } else if (/invoice_code$/i.test(k)) {
      out.invoice_code_present = Boolean(v);
    } else if (/check_code/i.test(k)) {
      out.check_code_masked = maskCheckCode(v);
    } else if (/amount|money|price|fee/i.test(k)) {
      out[`${k}_provided`] = v !== undefined && v !== null && v !== '';
    } else if (/phone|mobile/i.test(k)) {
      out[k] = '[redacted_phone_fragment]';
    } else if (/openid/i.test(k)) {
      out[k] = '[redacted_openid]';
    } else if (typeof v === 'object' && v !== null) {
      out[k] = redactSensitive(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

module.exports = { nowMs, nowIso, writeQueryLog, summarize, redactSensitive };
