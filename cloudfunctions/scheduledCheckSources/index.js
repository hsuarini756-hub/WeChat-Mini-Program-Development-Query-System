// cloudfunctions/scheduledCheckSources/index.js
// 依据：开发指南第 732 行 scheduledCheckSources
// 触发器：CloudBase 定时器 cron('*/30 * * * *') 每 30 分钟
// 流程：拉取所有 enabled=true 的 official_sources → 调用 fetchOfficialSource

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { authorizeAdminOrTask, getInternalTaskToken } = require('./utils/adminAuth');
const cloudbase = require('@cloudbase/node-sdk');

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const now = Date.now();
  const dryRun = Boolean(body.dry_run);
  try {
    const db = getDB();
    const sources = await db.collection('official_sources').where({ enabled: true, verify_status: 'verified' }).limit(500).get();
    const list = sources.data || [];

    let triggered = 0, skipped = 0, failed = 0;
    for (const s of list) {
      // 限频：默认至少 24 小时；高频只允许管理员显式配置。
      const minIntervalMs = Number(s.min_check_interval_ms || 24 * 3600 * 1000);
      if (s.last_check_at && (now - s.last_check_at) < minIntervalMs) { skipped++; continue; }

      if (dryRun) { triggered++; continue; }

      try {
        const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
        await app.callFunction({
          name: 'fetchOfficialSource',
          data: { source_id: s._id, task_token: body.task_token || getInternalTaskToken() }
        });
        triggered++;
      } catch (e) {
        failed++;
        try { await db.collection('official_sources').doc(s._id).update({ last_check_at: now, health_status: 'fetch_failed', updated_at: now }); }
        catch (e2) { /* ignore */ }
      }
    }

    return buildResponse(CODES.OK, { total: list.length, triggered, skipped, failed });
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

