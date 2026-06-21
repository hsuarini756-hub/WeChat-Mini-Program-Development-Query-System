// cloudfunctions/parseNoticeContent/index.js
// 依据：开发指南第 735 行 parseNoticeContent
// 输入：source_snapshots._id
// 输出：在 snapshot 上写 parsed_items；触发 createAutoImportBatch

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { stripHtmlToText } = require('./utils/httpClient');
const { authorizeAdminOrTask, getInternalTaskToken } = require('./utils/adminAuth');
const cloudbase = require('@cloudbase/node-sdk');

const NUMBER_RE = /(\d{8,12})/g;
const DATE_RE = /(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})/g;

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

    const text = stripHtmlToText(snap.body_text || '');

    // 简易启发式抽取：发票号码（8-12 位数字）、日期
    const numbers = Array.from(new Set((text.match(NUMBER_RE) || []).filter(n => n.length >= 8 && n.length <= 12)));
    const dates = [];
    let m;
    while ((m = DATE_RE.exec(text)) !== null) {
      dates.push(`${m[1]}-${pad(m[2])}-${pad(m[3])}`);
    }

    // 关联地区 + 期次（按 url 或 source_id 推断）
    const period = inferPeriod(text, snap.fetched_at);

    const items = numbers.slice(0, 5000).map((num) => ({
      invoice_number: num,
      invoice_date: dates[0] || '',
      // invoice_amount / check_code 在 PDF 附件或更详细解析中获取；这里留空
      auto_score: 0.6
    }));

    const now = Date.now();
    await db.collection('source_snapshots').doc(snapshotId).update({
      parsed: true,
      parse_status: 'ok',
      parsed_items_count: items.length,
      parsed_at: now
    });

    // 触发附件解析（如有 PDF）
    if (snap.body_pdf_b64 && snap.body_pdf_meta && !snap.body_pdf_meta.too_big) {
      try {
        const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
        await app.callFunction({
          name: 'parseAttachment',
          data: { snapshot_id: snapshotId, source: 'inline_pdf', task_token: body.task_token || getInternalTaskToken() }
        });
      } catch (e) { /* ignore */ }
    }

    // 创建批次
    let batch_id = '';
    if (items.length > 0 && snap.region_code && period) {
      try {
        const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
        const bRes = await app.callFunction({
          name: 'createAutoImportBatch',
          data: {
            region_code: snap.region_code,
            period,
            items,
            snapshot_id: snapshotId,
            task_token: body.task_token || getInternalTaskToken()
          }
        });
        batch_id = bRes && bRes.result && bRes.result.data && bRes.result.data.batch_id;
      } catch (e) { /* swallow */ }
    }

    return buildResponse(CODES.OK, { items_count: items.length, period, batch_id });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function pad(s) { return String(s).padStart(2, '0'); }

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function inferPeriod(text, ts) {
  // 默认按月；若文本出现 “上半年/下半年/第一季度/第二季度/第三季度/第四季度” 则特殊处理
  const t = text || '';
  const y = new Date(ts).getFullYear();
  const m = new Date(ts).getMonth() + 1;
  if (t.includes('上半年')) return `${y}-H1`;
  if (t.includes('下半年')) return `${y}-H2`;
  if (t.includes('第一季度')) return `${y}-Q1`;
  if (t.includes('第二季度')) return `${y}-Q2`;
  if (t.includes('第三季度')) return `${y}-Q3`;
  if (t.includes('第四季度')) return `${y}-Q4`;
  return `${y}-${pad(m)}`;
}

