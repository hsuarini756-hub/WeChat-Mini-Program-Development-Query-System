// cloudfunctions/submitFeedback/index.js
// 依据：开发指南第 717 行 submitFeedback

const { buildResponse, CODES } = require('./utils/errorCodes');
const { maskOpenid } = require('./utils/mask');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');
const { sanitizeRawText } = require('./common/redact');

const ALLOWED_TYPES = new Set(['bug', 'suggestion', 'complaint', 'other']);

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  const body = parseBody(event);
  const type = String(body.type || '').toLowerCase();
  const content = sanitizeRawText(String(body.content || '')).trim().slice(0, 2000);
  const rawContact = String(body.contact || '').trim().slice(0, 200);
  const contact = sanitizeContact(rawContact);

  if (!ALLOWED_TYPES.has(type)) return buildResponse(CODES.PARAM_INVALID, null, 'type 必填且为 bug/suggestion/complaint/other');
  if (!content) return buildResponse(CODES.PARAM_INVALID, null, 'content 必填');
  if (rawContact && !contact) return buildResponse(CODES.PARAM_INVALID, null, '联系方式仅支持邮箱或微信号，不要填写手机号/身份证等敏感信息');

  if (openid && !rateLimit({ key: `submitFeedback:${openid}`, windowMs: 60000, max: 5 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  try {
    const db = getDB();
    const r = await db.collection('feedbacks').add({
      data: {
        openid_masked: maskOpenid(openid),
        type,
        content,
        contact,
        status: 'new',
        created_at: Date.now()
      }
    });
    return buildResponse(CODES.OK, { id: r.id });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function sanitizeContact(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (/\b1[3-9]\d{9}\b/.test(s)) return '';
  if (/\b\d{17}[\dXx]\b/.test(s)) return '';
  if (/\b\d{12,19}\b/.test(s)) return '';
  if (/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s)) return s.slice(0, 100);
  if (/^[A-Za-z][A-Za-z0-9_-]{5,30}$/.test(s)) return s;
  return '';
}

