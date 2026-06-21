// cloudfunctions/parseAttachment/index.js
// 依据：开发指南第 736 行 parseAttachment
// 设计：
//   1. 优先使用 source_snapshots.body_pdf_b64（fetchOfficialSource 已内联）
//   2. 否则按 source.attachment_url 重新拉取 PDF
//   3. 通过纯文本抽取获得（发票号码 + 金额 + 日期），与 parseNoticeContent 结果合并
// 注：实际生产建议接入 pdf-parse 或云端 OCR 服务；此处给出抽取框架

const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');
const { fetchUrl, isPdfContentType } = require('./utils/httpClient');
const { authorizeAdminOrTask } = require('./utils/adminAuth');

const NUMBER_RE = /(\d{8,12})/g;
const AMOUNT_RE = /(\d+\.\d{2})/g;
const DATE_RE = /(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})/g;

exports.main = async (event) => {
  const body = parseBody(event);
  if (!authorizeAdminOrTask(body, 'operator')) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  const snapshotId = body.snapshot_id || '';
  const attachmentUrl = body.url || '';
  if (!snapshotId) return buildResponse(CODES.PARAM_INVALID, null, '缺少 snapshot_id');

  try {
    const db = getDB();
    const r = await db.collection('source_snapshots').doc(snapshotId).get();
    const snap = r.data && r.data[0];
    if (!snap) return buildResponse(CODES.NOT_FOUND, null);

    let pdfBuf = null;
    if (snap.body_pdf_b64) {
      pdfBuf = Buffer.from(snap.body_pdf_b64, 'base64');
    } else if (attachmentUrl) {
      const res = await fetchUrl(attachmentUrl, { timeout: 30000 });
      if (!isPdfContentType(res.content_type)) return buildResponse(CODES.PARAM_INVALID, null, '附件非 PDF');
      pdfBuf = res.body;
    } else {
      return buildResponse(CODES.OK, { skipped: 'no_pdf' });
    }

    // pdf-parse 不在 CloudBase 默认运行时；这里给出文本提取的占位：
    // 生产应改为：const pdf = require('pdf-parse'); const data = await pdf(pdfBuf);
    const text = pdfBuf ? pdfBuf.toString('latin1') : '';
    const numbers = Array.from(new Set((text.match(NUMBER_RE) || []).filter(n => n.length >= 8 && n.length <= 12)));
    const amounts = Array.from(new Set(text.match(AMOUNT_RE) || []));
    const dates = [];
    let m;
    while ((m = DATE_RE.exec(text)) !== null) {
      dates.push(`${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`);
    }

    const now = Date.now();
    await db.collection('source_snapshots').doc(snapshotId).update({
      attachment_parsed: true,
      attachment_parsed_at: now,
      attachment_items_count: numbers.length
    });

    return buildResponse(CODES.OK, {
      items_count: numbers.length,
      amounts_count: amounts.length,
      dates_count: dates.length,
      // 真实生产应返回抽取的明细，便于 parseNoticeContent 合并
      hint: 'production_should_install_pdf_parse'
    });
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

