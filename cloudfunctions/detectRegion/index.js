// cloudfunctions/detectRegion/index.js
// 依据：开发指南第 770-792 行 detectRegion
// 输入：{ invoice_code, invoice_number, manual_region_code }
// 输出：{ region_code, region_name, confidence, need_manual_select }

const { resolveRegion } = require('./utils/regionResolver');
const { buildResponse, CODES } = require('./utils/errorCodes');
const { getDB } = require('./utils/cloudbase');

exports.main = async (event) => {
  const body = parseBody(event);
  const region = resolveRegion({
    manualRegionCode: body.manual_region_code,
    invoiceCode: body.invoice_code,
    invoiceNumber: body.invoice_number
  });

  if (!region.region_code) {
    return buildResponse(CODES.OK, {
      region_code: '',
      region_name: '',
      confidence: 'none',
      need_manual_select: true
    });
  }

  // 查 regions 表，回填 region_name
  let region_name = '';
  try {
    const db = getDB();
    const r = await db.collection('regions').where({ region_code: region.region_code, enabled: true }).limit(1).get();
    if (r.data && r.data[0]) region_name = r.data[0].region_name || '';
  } catch (e) { /* ignore */ }

  return buildResponse(CODES.OK, {
    region_code: region.region_code,
    region_name,
    confidence: region.confidence,
    need_manual_select: region.need_manual_select
  });
};

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

