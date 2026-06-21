// cloudfunctions/subscribeDrawNotice/index.js
// 依据：开发指南第 718 行 subscribeDrawNotice
// 设计：按 (openid, region_code, period) upsert，幂等

const crypto = require('crypto');
const { buildResponse, CODES } = require('./utils/errorCodes');
const { maskOpenid } = require('./utils/mask');
const { hashOpenid } = require('./utils/hash');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  if (!openid) return buildResponse(CODES.AUTH_REQUIRED, null);

  const body = parseBody(event);
  const region_code = normalizeRegionCode(body.region_code || '');
  if (!region_code) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');
  const period = normalizeLooseText(body.period || 'latest', 80) || 'latest';
  const region_name = normalizeLooseText(body.region_name || '', 40);
  const period_name = normalizeLooseText(body.period_name || '', 80);
  const draw_date = normalizeLooseText(body.draw_date || '', 30);
  const template_id = normalizeLooseText(body.template_id || process.env.WX_TEMPLATE_ID_DRAW || '', 120);
  const enabled = body.enabled !== false; // 默认 true

  if (!rateLimit({ key: `subscribeDrawNotice:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  try {
    const db = getDB();
    const openid_hash = hashOpenid(openid);
    const openid_cipher = encryptOpenid(openid);
    const q = await db.collection('subscriptions')
      .where({ openid_hash, region_code, period })
      .limit(1).get();
    const now = Date.now();
    const patch = {
      openid_hash,
      openid_masked: maskOpenid(openid),
      openid_cipher,
      region_code,
      region_name,
      period,
      period_name,
      draw_date,
      template_id,
      enabled,
      updated_at: now
    };
    if (q.data && q.data[0]) {
      await db.collection('subscriptions').doc(q.data[0]._id).update({
        ...patch,
        send_status: 'pending'
      });
      return buildResponse(CODES.OK, { id: q.data[0]._id, enabled, period });
    } else {
      const r = await db.collection('subscriptions').add({
        data: {
          ...patch,
          last_send_at: 0,
          last_period_sent: '',
          send_status: 'pending',
          created_at: now
        }
      });
      return buildResponse(CODES.OK, { id: r.id, enabled, period });
    }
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

function normalizeLooseText(value, maxLen) {
  return String(value || '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, maxLen || 80);
}

function encryptOpenid(openid) {
  const source = process.env.SUBSCRIPTION_OPENID_SECRET
    || process.env.SERVER_SECRET
    || process.env.INVOICE_HASH_SECRET
    || process.env.INVOICE_HASH_SALT;
  if (!source || String(source).length < 16) return '';
  const key = crypto.createHash('sha256').update(String(source)).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(openid), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    'v1',
    iv.toString('base64'),
    tag.toString('base64'),
    encrypted.toString('base64')
  ].join(':');
}

