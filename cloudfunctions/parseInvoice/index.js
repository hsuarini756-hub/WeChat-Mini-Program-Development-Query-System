// cloudfunctions/parseInvoice/index.js
// 解析发票二维码
// 依据：开发指南第 744-768 行 parseInvoice
// 输入：{ raw_qr_text: string }
// 输出：{ success, invoice: { invoice_code, invoice_number, invoice_date, invoice_amount, check_code_last6, raw_text, format_hint } }
// 合规要求：不接收、不保存完整发票图片；二维码文本仅用于一次性解析。

const { parseInvoice } = require('./utils/invoiceParser');
const { buildResponse, CODES } = require('./utils/errorCodes');
const { getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);
  if (!rateLimit({ key: `parseInvoice:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = event && event.body ? (typeof event.body === 'string' ? safeParse(event.body) : event.body) : (event || {});
  const raw = body && (body.raw_qr_text || body.rawQrText || body.qr_text || body.text);
  if (!raw) {
    return buildResponse(CODES.PARAM_INVALID, null, '缺少 raw_qr_text');
  }

  const result = parseInvoice(raw);
  if (!result.success) {
    // 不抛错；前端根据 success=false 走"手动录入"分支
    return buildResponse(CODES.OK, result);
  }

  // 安全：服务端不留二维码文本长期存储（开发指南第 767 行"不要把原始二维码长期保存"）
  // 此处只回传，不入库；histories 仅存 hash
  return buildResponse(CODES.OK, result);
};

function safeParse(s) { try { return JSON.parse(s); } catch (e) { return {}; } }

