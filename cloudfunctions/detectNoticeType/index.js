// cloudfunctions/detectNoticeType/index.js
// 依据：开发指南第 734 行 detectNoticeType
// 文本分类 → 在 source_snapshots 上写 detected_type / detected_confidence
// 调谐：规则优先；保留 retry_at 字段供后续接 ML 模型

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { stripHtmlToText } = require('./utils/httpClient');
const { authorizeAdminOrTask, getInternalTaskToken } = require('./utils/adminAuth');
const cloudbase = require('@cloudbase/node-sdk');

const TYPE_KEYWORDS = [
  { type: 'lottery_result', weight: 3, patterns: ['中奖名单', '中奖', '开奖', '摇奖', '获奖名单'] },
  { type: 'lottery_cancel', weight: 3, patterns: ['作废', '无效', '取消', '撤销'] },
  { type: 'lottery_supplementary', weight: 2, patterns: ['补开', '补充', '补录', '追加'] },
  { type: 'lottery_announcement', weight: 2, patterns: ['公告', '通知', '说明'] },
  { type: 'lottery_rules', weight: 1, patterns: ['办法', '实施细则', '管理办法'] }
];

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const snapshotId = body.snapshot_id || '';
  if (!snapshotId) return buildResponse(CODES.PARAM_INVALID, null, '缺少 snapshot_id');

  try {
    const db = getDB();
    const r = await db.collection('source_snapshots').doc(snapshotId).get();
    const snap = r.data && r.data[0];
    if (!snap) return buildResponse(CODES.NOT_FOUND, null);

    const text = snap.body_text || '';
    const cleaned = stripHtmlToText(text).toLowerCase();

    const score = {};
    for (const tk of TYPE_KEYWORDS) {
      let s = 0;
      for (const p of tk.patterns) {
        const re = new RegExp(escapeRegExp(p.toLowerCase()), 'g');
        const m = cleaned.match(re);
        if (m) s += m.length * tk.weight;
      }
      if (s > 0) score[tk.type] = s;
    }

    let bestType = 'other';
    let bestScore = 0;
    for (const k of Object.keys(score)) if (score[k] > bestScore) { bestScore = score[k]; bestType = k; }
    const totalScore = Object.values(score).reduce((a, b) => a + b, 0);
    const confidence = totalScore === 0 ? 0 : Math.min(1, bestScore / (totalScore + 2));

    const now = Date.now();
    await db.collection('source_snapshots').doc(snapshotId).update({
      detected_type: bestType,
      detected_score: score,
      detected_confidence: confidence,
      detected_at: now,
      parse_status: bestType === 'lottery_result' ? 'pending' : 'skipped'
    });

    // 仅对抽奖结果公告触发解析
    if (bestType === 'lottery_result' && confidence >= 0.5) {
      try {
        const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
        await app.callFunction({
          name: 'parseNoticeContent',
          data: { snapshot_id: snapshotId, task_token: body.task_token || getInternalTaskToken() }
        });
      } catch (e) { /* swallow */ }
    }

    return buildResponse(CODES.OK, { detected_type: bestType, confidence, score });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

