// cloudfunctions/adminGetDashboard/index.js
// 依据：开发指南第 726 行 adminGetDashboard
// 聚合：地区状态、最近期次、待审核批次、来源健康度、24h 查询量

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken } = require('./utils/adminAuth');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);

  try {
    const db = getDB();
    const dayAgo = Date.now() - 24 * 3600 * 1000;

    const [regions, rules, pendingBatches, sourceHealth, queries24h] = await Promise.all([
      db.collection('regions').limit(200).get(),
      db.collection('lottery_rules').limit(200).get(),
      db.collection('auto_import_batches').where({ status: 'pending_review' }).limit(50).get(),
      db.collection('official_sources').where({ enabled: true }).limit(200).get(),
      db.collection('query_logs').where({ created_at: db.command.gt(dayAgo) }).count()
    ]);

    const regionSummary = aggregateByProgramStatus(regions.data || []);
    const sourceHealthSummary = aggregateByHealth(sourceHealth.data || []);

    return buildResponse(CODES.OK, {
      generated_at: Date.now(),
      regions: {
        total: regions.data?.length || 0,
        by_program_status: regionSummary
      },
      rules_count: rules.data?.length || 0,
      pending_batches: (pendingBatches.data || []).map(b => ({
        id: b._id, region_code: b.region_code, period: b.period,
        candidate_count: b.candidate_count, auto_score: b.auto_score,
        created_at: b.created_at
      })),
      source_health: sourceHealthSummary,
      queries_last_24h: queries24h.total || 0
    });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function aggregateByProgramStatus(list) {
  const m = {};
  for (const r of list) {
    const k = r.program_status || 'unknown';
    m[k] = (m[k] || 0) + 1;
  }
  return m;
}

function aggregateByHealth(list) {
  const m = {};
  for (const s of list) {
    const k = s.health_status || 'unknown';
    m[k] = (m[k] || 0) + 1;
  }
  return m;
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

