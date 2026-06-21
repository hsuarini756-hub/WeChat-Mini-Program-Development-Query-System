// cloudfunctions/getClaimGuide/index.js
// 依据：开发指南第 716 行 getClaimGuide
// 返回：地区领奖流程 + 所需材料 + 截止时间 + 跳转 URL

const { buildResponse, CODES } = require('./utils/errorCodes');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');

const DEFAULT_GUIDE = {
  steps: [
    '本人携带身份证原件前往兑奖点',
    '提供中奖发票原件',
    '签署领奖登记表',
    '现场领取奖金或等待转账'
  ],
  materials: ['身份证', '中奖发票', '银行卡复印件（奖金超过 1 万元）'],
  deadline_days: 60
};

exports.main = async (event) => {
  const body = parseBody(event);
  const regionCode = normalizeRegionCode(body.region_code || '');
  if (!regionCode) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');

  try {
    const db = getDB();
    const r = await db.collection('regions').where({ region_code: regionCode }).limit(1).get();
    const region = r.data && r.data[0];
    if (!region) return buildResponse(CODES.REGION_NOT_FOUND, null);

    // 实际项目里 claim_guide 通常来自 regions.claim_guide 字段或独立 claim_guides 集合
    const guide = region.claim_guide || DEFAULT_GUIDE;
    return buildResponse(CODES.OK, {
      region_code: regionCode,
      region_name: region.region_name,
      steps: guide.steps,
      materials: guide.materials,
      deadline_days: guide.deadline_days || 60,
      url: region.claim_guide_url || region.official_url || ''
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

