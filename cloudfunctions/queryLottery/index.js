// cloudfunctions/queryLottery/index.js
// 第四板块：发票中奖查询核心流程（17 步）
// 依据：开发指南第 794-826 行
//
// 输入：{ openid, region_code, period?, invoice_number?, phone_prefix3?, phone_suffix4?, name_initial? }
// 输出：{ errcode, errmsg, data: { status, period, region, hit?: {...} } }
//
// 步骤对照：
//  1. 校验发票字段
//  2. 查询地区信息
//  3. 查询地区活动规则
//  4. 判断 program_status
//  5. inactive → REGION_INACTIVE
//  6. monitoring → REGION_MONITORING
//  7. paused → REGION_PAUSED
//  8. active/manual_only → 继续
//  9. 判断发票日期属于哪个期次
// 10. 查询对应期次
// 11. 未开奖 → PERIOD_NOT_DRAWN
// 12. 系统发现新公告但未审核 → SOURCE_PENDING_REVIEW
// 13. 已开奖但没有数据 → RESULT_DATA_MISSING
// 14. 使用 hash 后字段匹配开奖结果
// 15. 匹配成功 → MATCH_FOUND
// 16. 未匹配 → MATCH_NOT_FOUND
// 17. 保存查询日志

const { buildResponse, CODES } = require('./utils/errorCodes');
const {
  hashInvoiceCode,
  hashInvoiceNumber,
  hashCheckCode,
  hashOpenid,
  hashIdentityFragment,
  normalizePhonePrefix3,
  normalizePhoneSuffix4,
  normalizeNameInitial
} = require('./utils/hash');
const { maskInvoiceNumber, maskOpenid } = require('./utils/mask');
const { normalizeInvoiceDate, normalizeAmount, normalizeRegionCode } = require('./utils/normalize');
const { periodsForDrawMode, getDrawMode } = require('./utils/regionRuleLookup');
const { writeQueryLog } = require('./utils/logger');
const { getDB, getOpenid, rateLimit } = require('./utils/cloudbase');
const { DISCLAIMER_TEXT, DATA_SOURCE_NOTE } = require('./utils/complianceText');
const fallbackRegions = require('./utils/regionsFallback');
const { getPilotRegion } = require('./utils/pilotRegions');

const DEMO_REGION_CODE = '440300';
const DEMO_PERIOD = '2026-06';
const DEMO_INVOICE_NUMBER = '202606180001';

exports.main = async (event, context) => {
  const t0 = Date.now();
  const openid = getOpenid(event, context);

  // 限流：单用户每分钟最多 30 次
  if (openid && !rateLimit({ key: `queryLottery:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  const body = parseBody(event);
  const errcode = await runQuery({ body, openid, db: getDB(), t0 });
  return errcode;
};

async function runQuery({ body, openid, db, t0 }) {
  const regionCode = normalizeRegionCode(body.region_code || '');
  if (!regionCode) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.REGION_NOT_FOUND }, errcode: CODES.REGION_NOT_FOUND, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.REGION_NOT_FOUND, withCompliance(null));
  }

  // === Step 2-3：查询地区信息和活动规则。城市没有单独规则时尝试使用上级省级规则 ===
  const regionContext = await resolveRegionContext(db, regionCode, body);
  if (!regionContext.region) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.REGION_NOT_FOUND }, errcode: CODES.REGION_NOT_FOUND, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.REGION_NOT_FOUND, withCompliance(null));
  }
  const region = regionContext.queryRegion;
  const queryRegionCode = regionContext.queryRegionCode;
  const rule = regionContext.rule;
  if (!rule) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.RULE_NOT_FOUND }, errcode: CODES.RULE_NOT_FOUND, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.RULE_NOT_FOUND, withCompliance({ region_code: regionCode, region_name: regionContext.region.region_name }));
  }

  // === Step 1：按地区规则校验查询字段 ===
  const fields = validateInvoiceFields(body, rule);
  if (!fields.ok) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: fields.code }, errcode: fields.code, latencyMs: Date.now() - t0 });
    return buildResponse(fields.code, null, fields.msg);
  }

  const identityValidation = validateIdentityFragmentInput(body);
  if (!identityValidation.ok) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.PARAM_INVALID }, errcode: CODES.PARAM_INVALID, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.PARAM_INVALID, null, identityValidation.msg);
  }

  // === Step 4-8：判断 program_status ===
  const status = String(rule.program_status || region.program_status || 'monitoring').toLowerCase();
  const statusMap = {
    inactive:        CODES.REGION_INACTIVE,
    monitoring:      CODES.REGION_MONITORING,
    paused:          CODES.REGION_PAUSED
  };
  if (statusMap[status]) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: statusMap[status] }, errcode: statusMap[status], latencyMs: Date.now() - t0 });
    return buildResponse(statusMap[status], withCompliance({ region_code: queryRegionCode, region_name: region.region_name, program_status: status }));
  }
  if (status !== 'active' && status !== 'manual_only') {
    // 未知状态：保守按 monitoring 处理
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.REGION_MONITORING }, errcode: CODES.REGION_MONITORING, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.REGION_MONITORING, withCompliance({ region_code: queryRegionCode, region_name: region.region_name, program_status: status }));
  }

  // === Step 9：确定查询期次。用户可指定期次；未指定时优先按日期推算，否则取最新已整理期次 ===
  const drawMode = getDrawMode(rule);
  const periodCandidates = await resolvePeriodCandidates({ db, body, rule, regionCode: queryRegionCode, fields, drawMode });
  if (!periodCandidates.length) {
    await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: CODES.PERIOD_NOT_FOUND }, errcode: CODES.PERIOD_NOT_FOUND, latencyMs: Date.now() - t0 });
    return buildResponse(CODES.PERIOD_NOT_FOUND, withCompliance({ region_code: queryRegionCode, region_name: region.region_name, draw_mode: drawMode }));
  }

  // === Step 14-16：使用 hash 后字段匹配开奖结果 ===
  const hashes = {
    invoice_code_hash: fields.invoice_code ? hashInvoiceCode(fields.invoice_code) : '',
    invoice_number_hash: fields.invoice_number ? hashInvoiceNumber(fields.invoice_number) : '',
    check_code_hash: fields.check_code_last6 ? hashCheckCode(fields.check_code_last6) : ''
  };

  const candidateResults = [];
  for (const periodCalc of periodCandidates) {
    const outcome = await evaluatePeriodCandidate({
      db, rule, body, fields, hashes, region, regionCode: queryRegionCode, periodCalc
    });
    candidateResults.push(outcome);
    if (isImmediateOutcome(outcome.errcode)) {
      const data = {
        ...outcome.data,
        draw_mode: drawMode,
        candidate_results: candidateResults.map(toCandidateSummary)
      };
      if (outcome.errcode === CODES.MATCH_FOUND && body.save_prize_record === true) {
        await upsertUserPrizeRecord(db, { openid, fields, hashes, data });
      }
      await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: outcome.errcode, data }, errcode: outcome.errcode, latencyMs: Date.now() - t0 });
      return buildResponse(outcome.errcode, data);
    }
  }

  const finalOutcome = chooseFinalOutcome(candidateResults, drawMode);
  const finalData = {
    ...finalOutcome.data,
    draw_mode: drawMode,
    candidate_results: candidateResults.map(toCandidateSummary)
  };
  if (finalOutcome.errcode === CODES.MATCH_FOUND && body.save_prize_record === true) {
    await upsertUserPrizeRecord(db, { openid, fields, hashes, data: finalData });
  }
  await writeQueryLogSafe(db, { openid, action: 'queryLottery', input: body, output: { errcode: finalOutcome.errcode, data: finalData }, errcode: finalOutcome.errcode, latencyMs: Date.now() - t0 });
  return buildResponse(finalOutcome.errcode, finalData);
}

// ===== 字段校验 =====
function validateInvoiceFields(body, rule) {
  const invoice_number = String(body.invoice_number || '').trim();
  const invoice_date   = normalizeInvoiceDate(body.invoice_date);
  const invoice_amount = body.invoice_amount === '' || body.invoice_amount === undefined || body.invoice_amount === null
    ? null
    : normalizeAmount(body.invoice_amount);
  const region_code    = String(body.region_code || '').trim();
  const identityMode = isIdentityQueryRule(rule);
  if (!region_code) {
    return { ok: false, code: CODES.INVALID_INVOICE_FIELDS, msg: '请先选择地区' };
  }
  if (!invoice_number && !identityMode) {
    return { ok: false, code: CODES.INVALID_INVOICE_FIELDS, msg: '请填写发票号码' };
  }
  if (identityMode && !invoice_number) {
    const phonePrefix = String(body.phone_prefix3 || '').replace(/\D/g, '');
    const phoneSuffix = String(body.phone_suffix4 || '').replace(/\D/g, '');
    const nameInitial = normalizeNameInitial(body.name_initial);
    if (phonePrefix.length !== 3 || phoneSuffix.length !== 4) {
      return { ok: false, code: CODES.INVALID_INVOICE_FIELDS, msg: '请填写手机号前三位和后四位' };
    }
    if (rule.requires_name_initial && !nameInitial) {
      return { ok: false, code: CODES.INVALID_INVOICE_FIELDS, msg: '请填写姓名首字' };
    }
  }
  if (body.invoice_amount !== '' && body.invoice_amount !== undefined && body.invoice_amount !== null && invoice_amount === null) {
    return { ok: false, code: CODES.INVALID_INVOICE_FIELDS, msg: '发票金额格式不正确' };
  }
  return {
    ok: true,
    invoice_code: body.invoice_code || '',
    invoice_number,
    invoice_date,
    invoice_amount,
    check_code_last6: String(body.check_code_last6 || '').slice(-6)
  };
}

function isIdentityQueryRule(rule) {
  return Boolean(rule && (rule.special_match_enabled || rule.requires_phone_fragment || rule.requires_name_initial));
}

async function resolvePeriodCandidates({ db, body, rule, regionCode, fields, drawMode }) {
  const requestedPeriod = String(body.period || body.selected_period || '').trim();
  if (requestedPeriod) {
    return [{ period: requestedPeriod, draw_mode: body.period_draw_mode || drawMode }];
  }

  if (fields.invoice_date) {
    return periodsForDrawMode(rule, regionCode, fields.invoice_date);
  }

  return fetchLatestPeriodCandidates(db, regionCode, drawMode);
}

async function resolveRegionContext(db, regionCode, body) {
  const fallback = findFallbackRegion(regionCode);
  const region = await fetchRegion(db, regionCode) || fallbackToRegion(fallback) || (regionCode === DEMO_REGION_CODE ? demoRegion() : null);
  if (!region) return { region: null, queryRegion: null, queryRegionCode: regionCode, rule: null };

  const exactRule = await fetchRule(db, regionCode);
  const parentCode = region.parent_code || (fallback && fallback.parent_code) || '';
  const requestedPeriod = String((body && (body.period || body.selected_period)) || '').trim();
  if (parentCode === '440000' && /^gd-/i.test(requestedPeriod)) {
    const parentRule = await fetchRule(db, parentCode);
    if (parentRule) {
      const parentRegion = await fetchRegion(db, parentCode) || fallbackToRegion(findFallbackRegion(parentCode)) || {
        region_code: parentCode,
        region_name: region.region_name,
        region_short: region.region_short || ''
      };
      return { region, queryRegion: parentRegion, queryRegionCode: parentCode, rule: parentRule };
    }
  }
  if (exactRule && isQueryableRule(exactRule)) {
    return { region, queryRegion: region, queryRegionCode: regionCode, rule: exactRule };
  }

  if (regionCode === DEMO_REGION_CODE) {
    return { region, queryRegion: region, queryRegionCode: DEMO_REGION_CODE, rule: demoRule() };
  }

  if (parentCode) {
    const parentRule = await fetchRule(db, parentCode);
    if (parentRule) {
      const parentRegion = await fetchRegion(db, parentCode) || fallbackToRegion(findFallbackRegion(parentCode)) || {
        region_code: parentCode,
        region_name: region.region_name,
        region_short: region.region_short || ''
      };
      return { region, queryRegion: parentRegion, queryRegionCode: parentCode, rule: parentRule };
    }
  }

  return { region, queryRegion: region, queryRegionCode: regionCode, rule: exactRule || null };
}

function isQueryableRule(rule) {
  const status = String((rule && rule.program_status) || '').toLowerCase();
  return status === 'active' || status === 'manual_only';
}

function findFallbackRegion(code) {
  const pilot = getPilotRegion(code);
  if (pilot) return pilot;
  return fallbackRegions.find(item => item.region_code === code) || null;
}

function fallbackToRegion(item) {
  if (!item) return null;
  return {
    region_code: item.region_code,
    region_name: item.region_name,
    region_short: item.short_name || '',
    short_name: item.short_name || '',
    level: item.level || '',
    parent_code: item.parent_code || '',
    program_status: 'active',
    enabled: true
  };
}

// ===== DB 辅助 =====
function demoRegion() {
  if (!isDemoQueryEnabled()) return null;
  return {
    region_code: DEMO_REGION_CODE,
    region_name: '深圳市',
    region_short: '深圳',
    short_name: '深圳',
    level: 'planned_city',
    parent_code: '',
    program_status: 'manual_only',
    enabled: true
  };
}

function demoRule() {
  if (!isDemoQueryEnabled()) return null;
  return {
    region_code: DEMO_REGION_CODE,
    draw_mode: 'instant',
    period_type: '',
    program_status: 'manual_only',
    enabled: true,
    rule_summary: '演示数据，用于开发调试。',
    data_source_type: 'manual',
    auto_update_enabled: false
  };
}

function demoPeriod(regionCode, period) {
  if (!isDemoQueryEnabled()) return null;
  if (regionCode !== DEMO_REGION_CODE || period !== DEMO_PERIOD) return null;
  return {
    region_code: DEMO_REGION_CODE,
    period: DEMO_PERIOD,
    period_name: '2026-06 demo period',
    invoice_date_from: '2026-06-01',
    invoice_date_to: '2026-06-30',
    draw_date: '2026-06-18',
    status: 'imported',
    result_count: 1
  };
}

function demoPeriodCandidates(regionCode) {
  if (!isDemoQueryEnabled()) return [];
  return regionCode === DEMO_REGION_CODE ? [{ period: DEMO_PERIOD, draw_mode: 'instant' }] : [];
}

function demoResults(regionCode, period) {
  if (!isDemoQueryEnabled()) return [];
  if (regionCode !== DEMO_REGION_CODE || period !== DEMO_PERIOD) return [];
  return [{
    region_code: DEMO_REGION_CODE,
    period: DEMO_PERIOD,
    invoice_number_hash: hashInvoiceNumber(DEMO_INVOICE_NUMBER),
    invoice_date: '2026-06-08',
    invoice_amount: 300,
    prize_level: '演示',
    prize_amount: 500,
    is_full_match: true,
    match_fields: ['invoice_number_hash'],
    review_status: 'approved'
  }];
}

function isDemoQueryEnabled() {
  return String(process.env.ENABLE_DEMO_QUERY || '').toLowerCase() === 'true';
}

async function fetchRegion(db, code) {
  try {
    const r = await db.collection('regions').where({ region_code: code }).limit(1).get();
    return r.data && r.data[0] ? r.data[0] : null;
  } catch (e) { return null; }
}
async function fetchRule(db, code) {
  try {
    const r = await db.collection('lottery_rules').where({ region_code: code }).limit(1).get();
    const first = r.data && r.data[0] ? r.data[0] : null;
    if (!first || ['active', 'manual_only'].includes(String(first.program_status || '').toLowerCase())) {
      return first;
    }
    const all = await db.collection('lottery_rules').limit(500).get();
    return (all.data || [])
      .filter(item => item && item.region_code === code)
      .reduce(preferRule, first);
  } catch (e) { return null; }
}
async function fetchPeriod(db, regionCode, period) {
  try {
    const r = await db.collection('lottery_periods').where({ region_code: regionCode, period }).limit(1).get();
    return r.data && r.data[0] ? r.data[0] : demoPeriod(regionCode, period);
  } catch (e) { return demoPeriod(regionCode, period); }
}
async function fetchLatestPeriodCandidates(db, regionCode, drawMode) {
  try {
    const r = await db.collection('lottery_periods')
      .where({ region_code: regionCode })
      .limit(100)
      .get();
    const docs = (r.data || [])
      .filter(x => !x.deleted && x.period);
    const preferred = docs.filter(x => isDrawnPeriodStatus(x.status) || Number(x.result_count || 0) > 0 || Number(x.identity_result_count || 0) > 0);
    const list = (preferred.length ? preferred : docs)
      .sort((a, b) => periodSortValue(b) - periodSortValue(a))
      .slice(0, 1)
      .map(x => ({
        period: x.period,
        draw_mode: x.period_draw_mode || drawMode || 'scheduled'
      }));
    return list.length ? list : demoPeriodCandidates(regionCode);
  } catch (e) { return demoPeriodCandidates(regionCode); }
}
async function findPendingBatch(db, regionCode, period) {
  try {
    const r = await db.collection('auto_import_batches')
      .where({ region_code: regionCode, period, status: 'pending_review' })
      .limit(1).get();
    return r.data && r.data[0] ? r.data[0] : null;
  } catch (e) { return null; }
}
async function fetchResults(db, regionCode, period) {
  try {
    const r = await db.collection('lottery_results')
      .where({ region_code: regionCode, period })
      .limit(10000).get();
    const list = (r.data || []).filter(x => !x.deleted && ['approved', 'verified', 'imported'].includes(x.review_status));
    return list.length ? list : demoResults(regionCode, period);
  } catch (e) { return demoResults(regionCode, period); }
}

async function fetchCandidateResults(db, { regionCode, period, hashes, fields, identityContext }) {
  const results = [];
  const seen = {};
  const invoiceHash = hashes && hashes.invoice_number_hash;
  const identityHash = identityContext && identityContext.hash;

  if (!invoiceHash && identityContext && identityContext.enabled && !identityHash) {
    return { reason: 'identity_missing', results: [] };
  }

  if (invoiceHash) {
    const direct = await fetchResultsByHash(db, {
      regionCode,
      period,
      key: 'invoice_number_hash',
      value: invoiceHash
    });
    appendUniqueResults(results, seen, direct);
    const shardHit = await fetchResultShardHit(db, {
      regionCode,
      period,
      matchType: 'invoice',
      shardKey: invoiceShardKey(fields && fields.invoice_number),
      hash: invoiceHash
    });
    appendUniqueResults(results, seen, shardHit ? [shardHit] : []);
  }

  if (identityHash) {
    const direct = await fetchResultsByHash(db, {
      regionCode,
      period,
      key: 'identity_fragment_hash',
      value: identityHash
    });
    appendUniqueResults(results, seen, direct);
    const shardHit = await fetchResultShardHit(db, {
      regionCode,
      period,
      matchType: 'identity',
      shardKey: identityShardKey(identityContext),
      hash: identityHash
    });
    appendUniqueResults(results, seen, shardHit ? [shardHit] : []);
  }

  if (!results.length) {
    appendUniqueResults(results, seen, demoResults(regionCode, period).filter(item => {
      if (invoiceHash && item.invoice_number_hash === invoiceHash) return true;
      if (identityHash && item.identity_fragment_hash === identityHash) return true;
      return false;
    }));
  }

  return { results };
}

async function fetchResultsByHash(db, { regionCode, period, key, value }) {
  if (!value) return [];
  try {
    const where = { region_code: regionCode, period };
    where[key] = value;
    const r = await db.collection('lottery_results')
      .where(where)
      .limit(20)
      .get();
    return (r.data || []).filter(x => !x.deleted && ['approved', 'verified', 'imported'].includes(x.review_status));
  } catch (e) {
    return [];
  }
}

async function fetchResultShardHit(db, { regionCode, period, matchType, shardKey, hash }) {
  if (!hash || !shardKey) return null;
  try {
    const r = await db.collection('lottery_result_shards')
      .where({
        region_code: regionCode,
        period,
        match_type: matchType,
        shard_key: shardKey
      })
      .limit(1)
      .get();
    const doc = r.data && r.data[0] ? r.data[0] : null;
    if (!doc || !doc.records || !doc.records[hash]) return null;
    return shardRecordToResult({
      regionCode,
      period,
      matchType,
      hash,
      compact: doc.records[hash]
    });
  } catch (e) {
    return null;
  }
}

function appendUniqueResults(out, seen, items) {
  (items || []).forEach(item => {
    const key = [
      item.region_code || '',
      item.period || '',
      item.invoice_number_hash || '',
      item.identity_fragment_hash || '',
      item.prize_level || '',
      item.prize_amount || ''
    ].join('|');
    if (seen[key]) return;
    seen[key] = true;
    out.push(item);
  });
}

function shardRecordToResult({ regionCode, period, matchType, hash, compact }) {
  const level = Array.isArray(compact) ? compact[0] : '中奖记录';
  const amount = Array.isArray(compact) ? Number(compact[1] || 0) : 0;
  const nonCash = Array.isArray(compact) ? String(compact[2] || '') : '';
  const count = Array.isArray(compact) ? Number(compact[3] || 1) : 1;
  const result = {
    region_code: regionCode,
    period,
    prize_level: count > 1 && level !== '多条中奖记录' ? `多条中奖记录（${count}条）` : level,
    prize_amount: amount,
    non_cash_prize: nonCash,
    is_full_match: true,
    review_status: 'approved',
    match_fields: [matchType === 'identity' ? 'identity_fragment_hash' : 'invoice_number_hash'],
    identity_match_required: matchType === 'identity'
  };
  if (matchType === 'identity') result.identity_fragment_hash = hash;
  else result.invoice_number_hash = hash;
  return result;
}

function invoiceShardKey(value) {
  const text = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '');
  return text ? text.slice(-3) : '';
}

function identityShardKey(identityContext) {
  const suffix = normalizePhoneSuffix4(identityContext && identityContext.phone_suffix4);
  return suffix ? suffix.slice(-3) : '';
}

async function evaluatePeriodCandidate({ db, rule, body, fields, hashes, region, regionCode, periodCalc }) {
  const drawMode = periodCalc.draw_mode || 'scheduled';
  const base = {
    region_code: regionCode,
    region_name: region.region_name,
    period: periodCalc.period,
    period_name: periodCalc.period,
    period_draw_mode: drawMode,
    invoice_date_from: '未知',
    invoice_date_to: '未知',
    draw_date: '未知',
    disclaimer_text: DISCLAIMER_TEXT,
    data_source_note: DATA_SOURCE_NOTE
  };

  const periodDoc = await fetchPeriod(db, regionCode, periodCalc.period);
  if (!periodDoc) {
    const errcode = drawMode === 'instant' ? CODES.RESULT_DATA_MISSING : CODES.PERIOD_NOT_FOUND;
    return buildOutcome(errcode, base);
  }

  const periodBase = {
    ...base,
    ...periodDisplayFields(periodDoc)
  };

  if (isReviewPeriodStatus(periodDoc.status)) {
    return buildOutcome(CODES.SOURCE_PENDING_REVIEW, { ...periodBase, period_status: periodDoc.status });
  }
  if (isDataMissingPeriodStatus(periodDoc.status)) {
    return buildOutcome(CODES.RESULT_DATA_MISSING, { ...periodBase, period_status: periodDoc.status });
  }
  if (!isDrawnPeriodStatus(periodDoc.status)) {
    return buildOutcome(CODES.PERIOD_NOT_DRAWN, {
      ...periodBase,
      period_status: periodDoc.status
    });
  }

  const pendingBatch = await findPendingBatch(db, regionCode, periodDoc.period);
  if (pendingBatch) {
    return buildOutcome(CODES.SOURCE_PENDING_REVIEW, {
      ...periodBase,
      batch_id: pendingBatch._id
    });
  }

  const identityContext = buildIdentityContext(rule, body, regionCode, periodDoc.period);
  const lookup = await fetchCandidateResults(db, {
    regionCode,
    period: periodDoc.period,
    hashes,
    fields,
    identityContext
  });
  if (lookup.reason === 'identity_missing') {
    return buildOutcome(CODES.IDENTITY_FRAGMENT_MISSING, {
      ...periodBase,
      identity_fragment_usage_note: rule.identity_fragment_usage_note || ''
    });
  }
  const results = lookup.results;
  if (!results || results.length === 0) {
    const hasResultCount = Number(periodDoc.result_count || 0) > 0 || Number(periodDoc.identity_result_count || 0) > 0;
    return buildOutcome(hasResultCount ? CODES.MATCH_NOT_FOUND : CODES.RESULT_DATA_MISSING, periodBase);
  }

  const matchResult = matchAgainstResults(results, {
    hashes,
    invoice_date: fields.invoice_date,
    invoice_amount: fields.invoice_amount,
    identityContext
  });

  if (matchResult.reason === 'partial_publish') {
    return buildOutcome(CODES.NEED_MANUAL_CONFIRM, { ...periodBase, official_url: region.official_url || '' });
  }
  if (matchResult.reason === 'identity_missing') {
    return buildOutcome(CODES.IDENTITY_FRAGMENT_MISSING, {
      ...periodBase,
      identity_fragment_usage_note: rule.identity_fragment_usage_note || ''
    });
  }
  if (matchResult.reason === 'identity_mismatch') {
    return buildOutcome(CODES.IDENTITY_FRAGMENT_MISMATCH, periodBase);
  }
  if (matchResult.reason === 'identity_matched_need_confirm') {
    return buildOutcome(CODES.IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM, { ...periodBase, official_url: region.official_url || '' });
  }
  if (matchResult.reason === 'weak_invoice_match') {
    return buildOutcome(CODES.NEED_MANUAL_CONFIRM, { ...periodBase, official_url: region.official_url || '' });
  }
  if (matchResult.hit) {
    const prizeAmount = Number(matchResult.hit.prize_amount || 0);
    const nonCashPrize = String(matchResult.hit.non_cash_prize || '').trim();
    const prizeText = nonCashPrize && prizeAmount <= 0 ? `${nonCashPrize}（详见公告）` : formatCurrency(prizeAmount);
    return buildOutcome(CODES.MATCH_FOUND, {
      ...periodBase,
      prize_level: matchResult.hit.prize_level,
      prize_amount: prizeAmount,
      non_cash_prize: nonCashPrize,
      prize_amount_text: prizeText,
      display_emoji: '🎉',
      display_title: '🎉 恭喜中奖！',
      display_message: nonCashPrize && prizeAmount <= 0
        ? `恭喜中奖，奖项为 ${prizeText}。请以当地税务大厅 / 国家税务总局渠道为准。`
        : `恭喜中奖，中奖金额 ${formatCurrency(prizeAmount)}。请以当地税务大厅 / 国家税务总局渠道为准。`,
      match_confidence: matchResult.match_confidence || 'medium',
      match_fields: matchResult.match_fields || [],
      claim_guide_url: region.claim_guide_url || ''
    });
  }

  return buildOutcome(CODES.MATCH_NOT_FOUND, periodBase);
}

function buildOutcome(errcode, data) {
  return { errcode, data: data || {} };
}

function isImmediateOutcome(errcode) {
  return [
    CODES.MATCH_FOUND,
    CODES.NEED_MANUAL_CONFIRM,
    CODES.IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM
  ].includes(errcode);
}

function chooseFinalOutcome(outcomes, drawMode) {
  if (!outcomes.length) return buildOutcome(CODES.PERIOD_NOT_FOUND, { draw_mode: drawMode });
  const priority = [
    CODES.IDENTITY_FRAGMENT_MISSING,
    CODES.IDENTITY_FRAGMENT_MISMATCH,
    CODES.SOURCE_PENDING_REVIEW,
    CODES.PERIOD_NOT_DRAWN,
    CODES.RESULT_DATA_MISSING,
    CODES.MATCH_NOT_FOUND,
    CODES.PERIOD_NOT_FOUND
  ];
  for (const code of priority) {
    const found = outcomes.find(x => x.errcode === code);
    if (found) return found;
  }
  return outcomes[0];
}

function toCandidateSummary(outcome) {
  return {
    errcode: outcome.errcode,
    period: outcome.data && outcome.data.period,
    period_name: outcome.data && outcome.data.period_name,
    period_draw_mode: outcome.data && outcome.data.period_draw_mode,
    draw_date: outcome.data && outcome.data.draw_date,
    invoice_date_from: outcome.data && outcome.data.invoice_date_from,
    invoice_date_to: outcome.data && outcome.data.invoice_date_to,
    period_status: outcome.data && outcome.data.period_status
  };
}

function periodDisplayFields(periodDoc) {
  return {
    period_name: periodDoc.period_name || periodDoc.period || '未知',
    invoice_date_from: periodDoc.invoice_date_from || periodDoc.start_date || '未知',
    invoice_date_to: periodDoc.invoice_date_to || periodDoc.end_date || '未知',
    draw_date: periodDoc.draw_date || '未知'
  };
}

function periodSortValue(item) {
  const directDate = toTime(item.invoice_date_to || item.end_date || item.draw_date);
  if (directDate) return directDate;
  const year = Number(item.period_year || 0);
  const index = Number(item.period_index || 0);
  if (year) return year * 1000 + index;
  const text = String(item.period || '');
  const match = text.match(/(\d{4}).*?(\d{1,3})?/);
  if (!match) return 0;
  return Number(match[1]) * 1000 + Number(match[2] || 0);
}

function toTime(value) {
  if (!value || value === '未知') return 0;
  const t = Date.parse(String(value).replace(/\./g, '-').replace(/\//g, '-'));
  return Number.isFinite(t) ? t : 0;
}

function withCompliance(data) {
  return {
    ...(data || {}),
    disclaimer_text: DISCLAIMER_TEXT,
    data_source_note: DATA_SOURCE_NOTE
  };
}

function formatCurrency(amount) {
  const n = Number(amount || 0);
  if (!Number.isFinite(n)) return '未知金额';
  return `${n.toFixed(2)} 元`;
}

// ===== 匹配算法 =====
function matchAgainstResults(results, { hashes, invoice_date, invoice_amount, identityContext }) {
  // 完全匹配（地区+期次已经在外层限定）
  // 优先级：
  //   1. region_code + invoice_code_hash + invoice_number_hash + invoice_date + invoice_amount
  //   2. region_code + invoice_code_hash + invoice_number_hash + invoice_date
  //   3. region_code + invoice_number_hash + invoice_amount
  //   4. region_code + invoice_number_hash
  // 命中字段越多越优先；最终返回最佳匹配的 hit

  let bestHit = null;
  let bestScore = -1;
  let bestFields = [];
  let identityMissing = false;
  let identityMismatch = false;
  let identityMatchedWeak = false;

  for (const r of results) {
    const matchedFields = [];
    if (r.invoice_code_hash && hashes.invoice_code_hash && r.invoice_code_hash === hashes.invoice_code_hash) matchedFields.push('invoice_code_hash');
    if (r.invoice_number_hash && hashes.invoice_number_hash && r.invoice_number_hash === hashes.invoice_number_hash) matchedFields.push('invoice_number_hash');
    if (r.invoice_date && invoice_date && r.invoice_date === invoice_date) matchedFields.push('invoice_date');
    if (invoice_amount !== null && typeof r.invoice_amount === 'number' && Math.abs((r.invoice_amount - invoice_amount)) < 0.01) matchedFields.push('invoice_amount');

    const invoiceMatched = matchedFields.includes('invoice_number_hash');
    const identityEnabled = Boolean(identityContext && identityContext.enabled);
    const identityHash = identityContext && identityContext.hash;
    const identityMatched = Boolean(identityHash && r.identity_fragment_hash && r.identity_fragment_hash === identityHash);
    const identityOnlyQuery = Boolean(identityEnabled && identityHash && !hashes.invoice_number_hash);
    const requiresIdentity = Boolean((identityOnlyQuery && identityEnabled) || (r.identity_match_required && !invoiceMatched));

    if (requiresIdentity) {
      if (!identityHash) {
        identityMissing = true;
        continue;
      }
      if (identityMatched) {
        matchedFields.push('identity_fragment_hash');
      } else if (r.identity_fragment_hash) {
        identityMismatch = true;
        continue;
      } else {
        identityMissing = true;
        continue;
      }
    }

    // 最低匹配要求：发票号码命中，或该地区规则明确允许身份片段命中。
    if (invoiceMatched || (identityEnabled && identityMatched)) {
      const score = matchedFields.length + (invoiceMatched ? 2 : 0);
      if (score > bestScore) { bestScore = score; bestHit = r; bestFields = matchedFields; }
    }
  }

  // 完整公告应该匹配到 ≥1 个至少 invoice_number_hash 一致的记录；
  // 如果没有任何一条含 invoice_number_hash → 视为部分公告
  const hasAnyNumberHash = results.some(r => r.invoice_number_hash);
  const identityOnlyQuery = Boolean(identityContext && identityContext.enabled && identityContext.hash && !hashes.invoice_number_hash);
  if (!hasAnyNumberHash && results.length > 0 && !identityOnlyQuery) {
    return { reason: 'partial_publish' };
  }
  if (!bestHit && identityMissing) return { reason: 'identity_missing' };
  if (!bestHit && identityMismatch) return { reason: 'identity_mismatch' };
  if (bestHit && bestScore >= 1) {
    return {
      hit: { ...bestHit, match_fields: bestFields },
      match_fields: bestFields,
      match_confidence: bestFields.length >= 4 ? 'high' : bestFields.length >= 2 ? 'medium' : 'low'
    };
  }
  return { hit: null };
}

function matchedFieldsOf(r, hashes, invoice_date, invoice_amount) {
  const f = [];
  if (r.invoice_code_hash === hashes.invoice_code_hash) f.push('invoice_code_hash');
  if (r.invoice_number_hash === hashes.invoice_number_hash) f.push('invoice_number_hash');
  if (r.invoice_date === invoice_date) f.push('invoice_date');
  if (invoice_amount !== null && typeof r.invoice_amount === 'number' && Math.abs(r.invoice_amount - invoice_amount) < 0.01) f.push('invoice_amount');
  return f;
}

async function writeQueryLogSafe(db, payload) {
  try { await writeQueryLog(db, payload); } catch (e) { /* ignore */ }
}

async function upsertUserPrizeRecord(db, { openid, fields, hashes, data }) {
  if (!openid || !data || data.prize_amount === undefined) return;
  if (!fields.invoice_number || !hashes.invoice_number_hash) return;
  try {
    const openid_hash = hashOpenid(openid);
    const existing = await db.collection('user_prize_records')
      .where({
        openid_hash,
        region_code: data.region_code,
        period: data.period,
        invoice_number_hash: hashes.invoice_number_hash,
        deleted: false
      })
      .limit(1)
      .get();
    if (existing.data && existing.data[0]) return;
    const now = Date.now();
    await db.collection('user_prize_records').add({
      data: {
        openid_hash,
        openid_masked: maskOpenid(openid),
        region_code: data.region_code,
        region_name: data.region_name || '',
        period: data.period,
        invoice_number_hash: hashes.invoice_number_hash,
        invoice_number_hash_version: 'v1',
        invoice_number_masked: maskInvoiceNumber(fields.invoice_number),
        prize_level: data.prize_level || '未注明',
        prize_amount: Number(data.prize_amount || 0),
        prize_date: new Date().toISOString().slice(0, 10),
        source_type: 'query',
        source_result_id: '',
        note: '',
        deleted: false,
        created_at: now,
        updated_at: now
      }
    });
  } catch (e) { /* 中奖记录写入失败不能影响查询结果 */ }
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function isDrawnPeriodStatus(status) {
  return ['drawn', 'published', 'imported', 'verified'].includes(String(status || '').toLowerCase());
}

function isReviewPeriodStatus(status) {
  return ['detected', 'parsing', 'parsed', 'pending_review'].includes(String(status || '').toLowerCase());
}

function isDataMissingPeriodStatus(status) {
  return ['data_missing', 'failed'].includes(String(status || '').toLowerCase());
}

function validateIdentityFragmentInput(body) {
  const rawPrefix = String(body.phone_prefix3 || '');
  const rawSuffix = String(body.phone_suffix4 || '');
  const rawName = String(body.name_initial || '');
  const rawPhone = String(body.phone || body.mobile || '');
  if (/^\d{11}$/.test(rawPhone) || /^\d{11}$/.test(rawPrefix) || /^\d{11}$/.test(rawSuffix)) {
    return { ok: false, msg: '请只填写手机号前三位和后四位，不要填写完整手机号' };
  }
  if (rawPrefix && !/^\d{3}$/.test(rawPrefix)) return { ok: false, msg: '手机号前三位必须是 3 位数字' };
  if (rawSuffix && !/^\d{4}$/.test(rawSuffix)) return { ok: false, msg: '手机号后四位必须是 4 位数字' };
  if (Array.from(rawName.trim()).length > 1) return { ok: false, msg: '请只填写姓名首字，不要填写完整姓名' };
  return { ok: true };
}

function buildIdentityContext(rule, body, region_code, period) {
  const specialEnabled = Boolean(rule && rule.special_match_enabled);
  const requiresPhone = Boolean(rule && rule.requires_phone_fragment);
  const requiresName = Boolean(rule && rule.requires_name_initial);
  if (!specialEnabled && !requiresPhone && !requiresName) return { enabled: false, hash: '' };

  const phone_prefix3 = normalizePhonePrefix3(body.phone_prefix3);
  const phone_suffix4 = normalizePhoneSuffix4(body.phone_suffix4);
  const name_initial = normalizeNameInitial(body.name_initial);
  const phoneReady = !requiresPhone || (phone_prefix3 && phone_suffix4);
  const nameReady = !requiresName || name_initial;
  if (!phoneReady || !nameReady) return { enabled: true, hash: '', missing: true };

  return {
    enabled: true,
    phone_prefix3,
    phone_suffix4,
    name_initial,
    hash: hashIdentityFragment({ region_code, period, phone_prefix3, phone_suffix4, name_initial })
  };
}

function preferRule(current, next) {
  if (!current) return next;
  return ruleRank(next) >= ruleRank(current) ? next : current;
}

function ruleRank(rule) {
  const status = String((rule && rule.program_status) || '').toLowerCase();
  if (status === 'active') return 4;
  if (status === 'manual_only') return 3;
  if (status === 'paused') return 2;
  if (status === 'monitoring') return 1;
  return 0;
}


