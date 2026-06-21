// cloudfunctions/sendDrawNotifications/index.js
// Send one-time draw update subscription messages for a region + period.

const crypto = require('crypto');
const { buildResponse, CODES } = require('./utils/errorCodes');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');
const { authorizeAdminOrTask } = require('./utils/adminAuth');

let wxCloud = null;
try {
  wxCloud = require('wx-server-sdk');
  wxCloud.init({ env: wxCloud.DYNAMIC_CURRENT_ENV });
} catch (e) {
  wxCloud = null;
}

const BATCH_SEND_SIZE = 50;

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);

  const region_code = normalizeRegionCode(body.region_code || '');
  const period = normalizeLooseText(body.period || '', 80);
  const dryRun = Boolean(body.dry_run);
  if (!region_code || !period) return buildResponse(CODES.PARAM_INVALID, null);

  try {
    const db = getDB();
    const pending = await db.collection('subscriptions')
      .where({ region_code, period, enabled: true })
      .limit(500)
      .get();
    const list = pending.data || [];
    let sent = 0;
    let failed = 0;
    const failures = [];

    for (let i = 0; i < list.length; i += BATCH_SEND_SIZE) {
      const slice = list.slice(i, i + BATCH_SEND_SIZE);
      for (const item of slice) {
        if (dryRun) {
          sent += 1;
          continue;
        }
        try {
          await sendOne(item, body);
          await db.collection('subscriptions').doc(item._id).update({
            enabled: false,
            send_status: 'sent',
            last_send_at: Date.now(),
            last_period_sent: period,
            sent_at: Date.now()
          });
          sent += 1;
        } catch (e) {
          failed += 1;
          failures.push({
            id: item._id,
            message: normalizeLooseText(e && e.message, 160)
          });
          try {
            await db.collection('subscriptions').doc(item._id).update({
              send_status: 'failed',
              fail_reason: normalizeLooseText(e && e.message, 160),
              updated_at: Date.now()
            });
          } catch (ignore) {
            // Do not let status write failures stop the whole batch.
          }
        }
      }
    }

    return buildResponse(CODES.OK, {
      total: list.length,
      sent,
      failed,
      dry_run: dryRun,
      failures: failures.slice(0, 10)
    });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

async function sendOne(item, requestBody) {
  if (!wxCloud || !wxCloud.openapi || !wxCloud.openapi.subscribeMessage) {
    throw new Error('wx-server-sdk subscribeMessage API unavailable');
  }
  const touser = decryptOpenid(item.openid_cipher);
  if (!touser) throw new Error('missing subscription touser');
  const templateId = item.template_id || process.env.WX_TEMPLATE_ID_DRAW || requestBody.template_id || '';
  if (!templateId) throw new Error('missing template id');

  return wxCloud.openapi.subscribeMessage.send({
    touser,
    templateId,
    page: buildPagePath(item),
    miniprogramState: process.env.WX_SUBSCRIBE_STATE || 'formal',
    lang: 'zh_CN',
    data: buildTemplateData(item, requestBody)
  });
}

function buildTemplateData(item, requestBody) {
  const regionName = item.region_name || requestBody.region_name || '所选地区';
  const periodName = item.period_name || requestBody.period_name || item.period || '所选期次';
  const drawDate = item.draw_date || requestBody.draw_date || formatDate(Date.now());
  return {
    date17: { value: normalizeDateForTemplate(drawDate) },
    thing2: { value: truncateTemplateText(`${regionName}${periodName}`, 20) },
    thing11: { value: truncateTemplateText('名单已更新，可回到小程序查看', 20) }
  };
}

function buildPagePath(item) {
  const region = encodeURIComponent(item.region_code || '');
  const period = encodeURIComponent(item.period || '');
  return `pages/index/index?region_code=${region}&period=${period}`;
}

function decryptOpenid(cipherText) {
  const text = String(cipherText || '');
  const parts = text.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  const source = process.env.SUBSCRIPTION_OPENID_SECRET
    || process.env.SERVER_SECRET
    || process.env.INVOICE_HASH_SECRET
    || process.env.INVOICE_HASH_SALT;
  if (!source || String(source).length < 16) return '';
  const key = crypto.createHash('sha256').update(String(source)).digest();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const encrypted = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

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

function truncateTemplateText(value, maxLen) {
  const chars = Array.from(String(value || '').trim());
  return chars.slice(0, maxLen || 20).join('') || '更新提醒';
}

function normalizeDateForTemplate(value) {
  const text = String(value || '').trim();
  const match = text.match(/(20\d{2})[-年./](\d{1,2})[-月./](\d{1,2})/);
  if (match) {
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  }
  return formatDate(Date.now());
}

function formatDate(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
