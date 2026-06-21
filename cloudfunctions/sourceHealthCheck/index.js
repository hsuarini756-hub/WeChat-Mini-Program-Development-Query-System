// cloudfunctions/sourceHealthCheck/index.js
// 依据：开发指南第 740 行 sourceHealthCheck
// 规则：
//   - 最近 24h 内无 last_success_at → health=degraded
//   - 最近 72h 内无 last_success_at → health=down
//   - 健康度记录到 official_sources.health_status

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { authorizeAdminOrTask } = require('./utils/adminAuth');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const now = Date.now();
  try {
    const db = getDB();
    const r = await db.collection('official_sources').where({ enabled: true }).limit(500).get();
    const list = r.data || [];
    let ok = 0, degraded = 0, down = 0, unknown = 0;

    const bulkUpdates = [];
    for (const s of list) {
      let health = 'ok';
      if (!s.last_success_at) {
        health = (now - (s.created_at || 0)) > 3 * DAY ? 'down' : 'unknown';
      } else {
        const since = now - s.last_success_at;
        if (since > 3 * DAY) health = 'down';
        else if (since > DAY) health = 'degraded';
      }
      if (health === 'ok') ok++;
      else if (health === 'degraded') degraded++;
      else if (health === 'down') down++;
      else unknown++;
      bulkUpdates.push({ id: s._id, health });
    }

    for (const u of bulkUpdates) {
      try { await db.collection('official_sources').doc(u.id).update({ health_status: u.health, updated_at: now }); }
      catch (e) { /* skip */ }
    }

    return buildResponse(CODES.OK, { total: list.length, ok, degraded, down, unknown });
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

