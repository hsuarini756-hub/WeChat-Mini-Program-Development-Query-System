// cloudfunctions/fetchOfficialSource/index.js
// 依据：开发指南第 733 行 fetchOfficialSource
// 流程：取 official_sources 记录 → HTTP 拉取 → 写入 source_snapshots → 调用 detectNoticeType
// 注意：
//   - 抓取失败时只更新 health_status，不抛错
//   - PDF 大小 > 5MB 时只存 metadata，不入 body

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { fetchUrl, isPdfContentType } = require('./utils/httpClient');
const { authorizeAdminOrTask, getInternalTaskToken } = require('./utils/adminAuth');
const cloudbase = require('@cloudbase/node-sdk');

const MAX_INLINE_PDF_BYTES = 5 * 1024 * 1024;

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const sourceId = body.source_id || '';
  if (!sourceId) return buildResponse(CODES.PARAM_INVALID, null, '缺少 source_id');

  try {
    const db = getDB();
    const r = await db.collection('official_sources').doc(sourceId).get();
    const src = r.data && r.data[0];
    if (!src) return buildResponse(CODES.NOT_FOUND, null);
    if (!src.enabled) return buildResponse(CODES.OK, { skipped: 'disabled' });
    if (src.verify_status !== 'verified') return buildResponse(CODES.OK, { skipped: 'not_verified' });
    if (src.requires_captcha || src.requires_login) return buildResponse(CODES.OK, { skipped: 'requires_manual_review' });

    const t0 = Date.now();
    const res = await fetchUrl(src.url, { timeout: 15000 });

    if (!res || res.status === 0 || res.status >= 400) {
      await db.collection('official_sources').doc(sourceId).update({
        last_check_at: Date.now(),
        health_status: res && res.status ? `http_${res.status}` : 'fetch_failed',
        updated_at: Date.now()
      });
      return buildResponse(CODES.OK, { fetched: false, status: res && res.status, error: res && res.error });
    }

    const isPdf = isPdfContentType(res.content_type);
    const isTooBig = isPdf && res.body && res.body.length > MAX_INLINE_PDF_BYTES;

    const now = Date.now();
    const snap = {
      source_id: sourceId,
      region_code: src.region_code,
      url: src.url,
      content_type: res.content_type,
      status: res.status,
      body_text: isPdf ? '' : res.body_text.slice(0, 800000),     // 800k 字面文本上限
      body_pdf_meta: isPdf ? { size: res.body.length, too_big: isTooBig } : null,
      body_pdf_b64: (isPdf && !isTooBig) ? res.body.toString('base64') : '',
      headers: pickHeaders(res.headers),
      duration_ms: Date.now() - t0,
      fetched_at: now,
      parsed: false,
      parse_status: 'pending'
    };

    const sRes = await db.collection('source_snapshots').add({ data: snap });
    const snapshot_id = sRes.id;

    await db.collection('official_sources').doc(sourceId).update({
      last_check_at: now,
      last_success_at: now,
      health_status: 'ok',
      last_snapshot_id: snapshot_id,
      updated_at: now
    });

    // 异步触发 detectNoticeType → parseNoticeContent 流水线
    try {
      const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
      await app.callFunction({
        name: 'detectNoticeType',
        data: { snapshot_id, task_token: body.task_token || getInternalTaskToken() }
      });
    } catch (e) { /* swallow */ }

    return buildResponse(CODES.OK, { snapshot_id, fetched: true, duration_ms: snap.duration_ms });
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

function pickHeaders(h) {
  const allowed = ['content-type', 'last-modified', 'etag', 'date'];
  const out = {};
  for (const k of allowed) if (h && h[k]) out[k] = h[k];
  return out;
}


