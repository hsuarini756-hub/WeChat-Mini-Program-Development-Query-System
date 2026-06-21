// cloudfunctions/trackAdEvent/index.js
// 依据：开发指南第 719 行 trackAdEvent + 第 894 行 ad_events.position + created_at 索引

const { buildResponse, CODES } = require('./utils/errorCodes');
const { maskOpenid } = require('./utils/mask');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');

const ALLOWED_POSITIONS = new Set(['banner', 'interstitial', 'reward_video', 'native', 'splash']);
const ALLOWED_EVENTS    = new Set(['impression', 'click', 'reward', 'skip', 'close']);

exports.main = async (event, context) => {
  const openid = getOpenid(event, context);
  const body = parseBody(event);
  const position = String(body.position || '').toLowerCase();
  const evt      = String(body.event || '').toLowerCase();
  const ad_unit_id = String(body.ad_unit_id || '').slice(0, 100);

  if (!ALLOWED_POSITIONS.has(position)) return buildResponse(CODES.PARAM_INVALID, null, 'position 不合法');
  if (!ALLOWED_EVENTS.has(evt)) return buildResponse(CODES.PARAM_INVALID, null, 'event 不合法');

  if (openid && !rateLimit({ key: `trackAdEvent:${openid}`, windowMs: 60000, max: 60 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  try {
    const db = getDB();
    await db.collection('ad_events').add({
      data: {
        openid_masked: maskOpenid(openid),
        position,
        ad_unit_id,
        event: evt,
        reward_granted: Boolean(body.reward_granted),
        created_at: Date.now()
      }
    });
    return buildResponse(CODES.OK, { recorded: true });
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

