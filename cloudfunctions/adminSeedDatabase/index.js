const { buildResponse, CODES } = require('./utils/errorCodes');
const {
  verifyAdminToken,
  verifyTaskToken,
  hasRole,
  writeAudit
} = require('./utils/adminAuth');
const {
  hashInvoiceCode,
  hashInvoiceNumber,
  hashCheckCode,
  hashIdentityFragment,
  normalizePhonePrefix3,
  normalizePhoneSuffix4,
  normalizeNameInitial
} = require('./utils/hash');
const { getDB, parseEventBody } = require('./utils/cloudbase');

const ALLOWED_STATUS = new Set(['active', 'manual_only', 'monitoring', 'inactive', 'paused']);
const ALLOWED_DRAW_MODE = new Set(['instant', 'scheduled', 'hybrid']);
const ALLOWED_PERIOD_STATUS = new Set([
  'pending',
  'detected',
  'parsing',
  'parsed',
  'published',
  'imported',
  'verified',
  'failed',
  'archived',
  'drawn',
  'data_missing'
]);

const DEMO_CONFIRM_TEXT = 'IMPORT_DEMO_DATA';
const DEFAULT_DEMO_REGION_CODE = '440300';
const BOOTSTRAP_COLLECTIONS = [
  'regions',
  'lottery_rules',
  'lottery_periods',
  'lottery_results',
  'lottery_result_shards',
  'invoice_histories',
  'query_logs',
  'ad_events',
  'official_sources',
  'source_snapshots',
  'auto_import_batches',
  'feedbacks',
  'subscriptions',
  'admins',
  'admin_audit_logs',
  'user_prize_records',
  'profit_ledger_records',
  'user_hit_notifications',
  'auto_run_logs'
];

exports.main = async (event) => {
  const body = parseEventBody(event);
  const auth = authorize(body);
  if (!auth) return buildResponse(CODES.ADMIN_AUTH_FAILED, null, 'invalid seed auth');

  const db = getDB();
  const stats = {
    schema: null,
    regions: emptyStats(),
    rules: emptyStats(),
    activated_rules: emptyStats(),
    periods: emptyStats(),
    results: emptyStats(),
    demo_purge: emptyStats(),
    additional_seed: {
      total: 0,
      offset: 0,
      limit: 0,
      imported: 0,
      has_more: false
    },
    scheduled_seed: {
      regions: emptyStats(),
      rules: emptyStats(),
      periods: emptyStats(),
      shards: emptyStats(),
      total: 0,
      offset: 0,
      limit: 0,
      imported: 0,
      has_more: false
    },
    errors: []
  };

  try {
    if (body.init_schema !== false) {
      stats.schema = await initSchema(db);
    }

    if (body.import_seed !== false && body.scheduled_seed_only !== true) {
      const seedStats = await importBaseSeeds(db, Boolean(body.refresh_seed), auth, body);
      stats.regions = seedStats.regions;
      stats.rules = seedStats.rules;
      mergeStats(stats.periods, seedStats.periods);
      mergeStats(stats.results, seedStats.results);
      mergeStats(stats.activated_rules, seedStats.activated_rules);
      stats.additional_seed = seedStats.additional_seed || stats.additional_seed;
    }

    if (body.import_scheduled_seed === true) {
      const scheduledStats = await importScheduledSeeds(db, auth, body);
      mergeStats(stats.regions, scheduledStats.regions);
      mergeStats(stats.rules, scheduledStats.rules);
      mergeStats(stats.periods, scheduledStats.periods);
      stats.scheduled_seed = scheduledStats.scheduled_seed || stats.scheduled_seed;
    }

    const demoEnabled = body.dev_demo === true || body.import_demo === true || body.mode === 'current_known';
    const demoPurgeEnabled = body.purge_demo_data === true;
    if ((demoEnabled || demoPurgeEnabled) && body.demo_confirm_text !== DEMO_CONFIRM_TEXT) {
      return buildResponse(
        CODES.PARAM_INVALID,
        stats,
        `demo_confirm_text must be ${DEMO_CONFIRM_TEXT}`
      );
    }

    if (demoPurgeEnabled) {
      stats.demo_purge = await purgeDemoData(db);
    }

    const activations = normalizeActivationInput(body.activate_regions);
    if (demoEnabled && !activations.some(item => item.region_code === DEFAULT_DEMO_REGION_CODE)) {
      activations.push(buildDemoActivation());
    }
    for (const item of activations) {
      const result = await upsertActivatedRule(db, item, auth);
      bump(stats.activated_rules, result);
    }

    const periods = normalizePeriodInput(body.periods);
    if (demoEnabled) periods.push(...buildDemoPeriods());
    for (const period of periods) {
      const result = await upsertPeriod(db, period);
      bump(stats.periods, result);
    }

    const winningItems = normalizeWinningInput(body.winning_items);
    if (demoEnabled) winningItems.push(...buildDemoWinningItems());
    for (const item of winningItems) {
      const result = await upsertWinningItem(db, item);
      bump(stats.results, result);
      if (['created', 'updated', 'exists'].includes(result)) {
        const activation = activationFromWinningItem(item);
        if (activation && !activations.some(x => x.region_code === activation.region_code)) {
          const activeResult = await upsertActivatedRule(db, activation, auth);
          bump(stats.activated_rules, activeResult);
          activations.push(activation);
        }
      }
    }

    await refreshTouchedPeriodCounts(db, winningItems);

    await writeAudit(db, {
      admin_username: auth.username || auth.kind,
      action: 'adminSeedDatabase',
      target: 'database',
      after: stats,
      result: 'ok',
      created_at: Date.now()
    });

    return buildResponse(CODES.OK, stats);
  } catch (e) {
    stats.errors.push(e.message || String(e));
    try {
      await writeAudit(db, {
        admin_username: auth.username || auth.kind,
        action: 'adminSeedDatabase',
        target: 'database',
        after: stats,
        result: 'failed',
        created_at: Date.now()
      });
    } catch (auditError) {
      // ignore audit failures during bootstrap
    }
    return buildResponse(CODES.INTERNAL, stats, e.message || 'seed failed');
  }
};

function authorize(body) {
  const setupToken = process.env.SETUP_TOKEN || process.env.ADMIN_SEED_TOKEN || process.env.ADMIN_TOKEN || '';
  if (setupToken && body && String(body.setup_token || '') === String(setupToken)) {
    return { kind: 'setup', username: 'setup-token', role: 'setup' };
  }

  const tokenInfo = verifyAdminToken(body && body.admin_token);
  if (tokenInfo && hasRole(tokenInfo, 'data_admin')) {
    return { kind: 'admin', username: tokenInfo.username, role: tokenInfo.role };
  }

  if (verifyTaskToken(body && body.task_token)) {
    return { kind: 'task', username: 'internal-task', role: 'task' };
  }

  return null;
}

async function initSchema(db) {
  const collections = [];
  for (const name of BOOTSTRAP_COLLECTIONS) {
    collections.push(await createCollectionSafe(db, name));
  }
  return { collections, indexes: [] };
}

async function importBaseSeeds(db, refreshSeed, auth, options) {
  await ensureCollection(db, 'regions');
  await ensureCollection(db, 'lottery_rules');
  const regions = require('./seeds/regions.seed.json');
  const rules = require('./seeds/lottery_rules.seed.json');
  const stats = {
    regions: emptyStats(),
    rules: emptyStats(),
    activated_rules: emptyStats(),
    periods: emptyStats(),
    results: emptyStats(),
    additional_seed: {
      total: 0,
      offset: 0,
      limit: 0,
      imported: 0,
      has_more: false
    }
  };
  const regionRecords = regions
    .filter(item => item && item.region_code)
    .map(item => ({
      ...item,
      enabled: item.enabled !== false,
      updated_at: item.updated_at || Date.now()
    }));
  const ruleRecords = rules
    .filter(item => item && item.region_code)
    .map(item => ({
      ...item,
      enabled: item.enabled !== false,
      program_status: item.program_status || 'monitoring',
      updated_at: item.updated_at || Date.now()
    }));

  if (!refreshSeed) {
    const [existingRegionCodes, existingRuleCodes] = await Promise.all([
      existingKeySet(db, 'regions', 'region_code'),
      existingKeySet(db, 'lottery_rules', 'region_code')
    ]);
    const missingRegions = regionRecords.filter(item => !existingRegionCodes.has(item.region_code));
    const missingRules = ruleRecords.filter(item => !existingRuleCodes.has(item.region_code));

    if (missingRegions.length) {
      await addMany(db, 'regions', missingRegions);
      stats.regions.created += missingRegions.length;
    }
    if (missingRules.length) {
      await addMany(db, 'lottery_rules', missingRules);
      stats.rules.created += missingRules.length;
    }
    stats.regions.exists += regionRecords.length - missingRegions.length;
    stats.rules.exists += ruleRecords.length - missingRules.length;
    const publicStats = await importPublicResultSeeds(db, auth, options);
    mergeStats(stats.periods, publicStats.periods);
    mergeStats(stats.results, publicStats.results);
    mergeStats(stats.activated_rules, publicStats.activated_rules);
    stats.additional_seed = publicStats.additional_seed || stats.additional_seed;
    return stats;
  }

  for (const item of regionRecords) {
    if (!item || !item.region_code) continue;
    const result = await upsertByKey(db, 'regions', { region_code: String(item.region_code) }, {
      ...item,
      enabled: item.enabled !== false,
      updated_at: item.updated_at || Date.now()
    }, { skipExisting: !refreshSeed });
    bump(stats.regions, result);
  }

  for (const item of ruleRecords) {
    if (!item || !item.region_code) continue;
    const result = await upsertByKey(db, 'lottery_rules', { region_code: String(item.region_code) }, {
      ...item,
      enabled: item.enabled !== false,
      program_status: item.program_status || 'monitoring',
      updated_at: item.updated_at || Date.now()
    }, { skipExisting: !refreshSeed });
    bump(stats.rules, result);
  }

  const publicStats = await importPublicResultSeeds(db, auth, options);
  mergeStats(stats.periods, publicStats.periods);
  mergeStats(stats.results, publicStats.results);
  mergeStats(stats.activated_rules, publicStats.activated_rules);
  stats.additional_seed = publicStats.additional_seed || stats.additional_seed;
  return stats;
}

async function importPublicResultSeeds(db, auth, options) {
  const stats = {
    activated_rules: emptyStats(),
    periods: emptyStats(),
    results: emptyStats(),
    additional_seed: {
      total: 0,
      offset: 0,
      limit: 0,
      imported: 0,
      has_more: false
    }
  };
  const publicPeriods = loadOptionalSeed('./seeds/lottery_periods.seed.json');
  const additionalEnabled = options && options.import_additional_seed === true;
  const additionalOnly = additionalEnabled && options && options.additional_seed_only === true;
  const publicWinningItems = additionalOnly ? [] : loadOptionalSeed('./seeds/public_winning_items.seed.json');
  const effectivePublicPeriods = additionalOnly ? [] : publicPeriods;
  const additionalPeriods = additionalEnabled ? loadOptionalSeed('./seeds/additional_periods.seed.json') : [];
  const additionalOffset = Math.max(0, Math.trunc(Number((options && options.additional_seed_offset) || 0)));
  const additionalLimit = clampInt(options && options.additional_seed_limit, 200, 1, 200);
  const additionalSlice = additionalEnabled
    ? loadAdditionalWinningSlice(additionalOffset, additionalLimit)
    : { items: [], total: 0, has_more: false };
  const additionalWinningItems = additionalSlice.items;
  stats.additional_seed = {
    total: additionalSlice.total,
    offset: additionalOffset,
    limit: additionalLimit,
    imported: additionalWinningItems.length,
    has_more: additionalSlice.has_more,
    chunked: Boolean(additionalSlice.chunked)
  };

  if (effectivePublicPeriods.length || publicWinningItems.length) {
    const activation = sanitizeActivation({
      region_code: '440000',
      program_status: 'active',
      draw_mode: 'hybrid',
      period_type: 'custom',
      draw_cycle: '即时开奖 + 按公告期次定期开奖',
      draw_day_rule: '定期开奖日期以各期公告为准',
      period_rule: '未选择期次时默认最近整理期次；已导入广东省公开定期开奖名单。',
      rule_summary: '广东省公开有奖发票活动包含即时开奖和定期开奖；本工具已导入部分公开定期开奖中奖名单用于号码查询。',
      claim_deadline_days: 60,
      claim_method: '按公告到指定地点提交材料兑付，具体以对应公告为准',
      claim_materials: ['本人身份证明', '银行卡', '参与登记手机号', '中奖发票原件或版式文件'],
      data_source_type: 'manual',
      official_source_name: '国家税务总局广东省税务局公开公告',
      official_source_url: 'https://guangdong.chinatax.gov.cn/',
      auto_update_enabled: false
    });
    const result = await upsertActivatedRule(db, activation, auth || { username: 'seed', kind: 'seed' });
    bump(stats.activated_rules, result);
  }

  for (const period of effectivePublicPeriods) {
    const result = await upsertPeriod(db, period);
    bump(stats.periods, result);
  }
  for (const period of additionalPeriods) {
    const result = await upsertPeriod(db, period);
    bump(stats.periods, result);
  }

  const activatedByPublicResult = new Set();
  for (const item of publicWinningItems.concat(additionalWinningItems)) {
    const result = await upsertWinningItem(db, item);
    bump(stats.results, result);
    if (['created', 'updated', 'exists'].includes(result)) {
      const activation = activationFromWinningItem(item);
      if (activation && !activatedByPublicResult.has(activation.region_code)) {
        const activeResult = await upsertActivatedRule(db, activation, auth || { username: 'seed', kind: 'seed' });
        bump(stats.activated_rules, activeResult);
        activatedByPublicResult.add(activation.region_code);
      }
    }
  }

  await refreshTouchedPeriodCounts(db, publicWinningItems.concat(additionalWinningItems));
  return stats;
}

async function importScheduledSeeds(db, auth, options) {
  const stats = {
    regions: emptyStats(),
    rules: emptyStats(),
    periods: emptyStats(),
    scheduled_seed: {
      regions: emptyStats(),
      rules: emptyStats(),
      periods: emptyStats(),
      shards: emptyStats(),
      total: 0,
      offset: 0,
      limit: 0,
      imported: 0,
      has_more: false
    }
  };
  const metadataOnly = options && options.scheduled_metadata_only === true;
  const resultsOnly = options && options.scheduled_results_only === true;

  await ensureCollection(db, 'regions');
  await ensureCollection(db, 'lottery_rules');
  await ensureCollection(db, 'lottery_periods');
  await ensureCollection(db, 'lottery_result_shards');

  if (!resultsOnly) {
    const regions = loadOptionalSeed('./seeds/scheduled_regions.seed.json');
    const rules = loadOptionalSeed('./seeds/scheduled_rules.seed.json');
    const periods = loadOptionalSeed('./seeds/scheduled_periods.seed.json');

    for (const item of regions) {
      if (!item || !item.region_code) continue;
      const result = await upsertByKey(db, 'regions', { region_code: String(item.region_code) }, {
        ...item,
        enabled: item.enabled !== false,
        updated_at: item.updated_at || Date.now()
      }, { skipExisting: false });
      bump(stats.regions, result);
      bump(stats.scheduled_seed.regions, result);
    }

    for (const item of rules) {
      const activation = sanitizeActivation(item);
      if (!activation) {
        bump(stats.rules, 'skipped');
        bump(stats.scheduled_seed.rules, 'skipped');
        continue;
      }
      const result = await upsertActivatedRule(db, activation, auth || { username: 'seed', kind: 'seed' });
      bump(stats.rules, result);
      bump(stats.scheduled_seed.rules, result);
    }

    for (const item of periods) {
      const period = sanitizePeriod(item);
      if (!period) {
        bump(stats.periods, 'skipped');
        bump(stats.scheduled_seed.periods, 'skipped');
        continue;
      }
      const result = await upsertPeriod(db, period);
      bump(stats.periods, result);
      bump(stats.scheduled_seed.periods, result);
    }
  }

  const eventShards = Array.isArray(options && options.scheduled_shards) ? options.scheduled_shards : [];
  if (!metadataOnly && eventShards.length) {
    stats.scheduled_seed.total = eventShards.length;
    stats.scheduled_seed.offset = 0;
    stats.scheduled_seed.limit = eventShards.length;
    stats.scheduled_seed.imported = eventShards.length;
    stats.scheduled_seed.has_more = false;
    stats.scheduled_seed.inline = true;

    for (const shard of eventShards) {
      const result = await upsertResultShard(db, shard);
      bump(stats.scheduled_seed.shards, result);
    }
  } else if (!metadataOnly && options && options.import_scheduled_results === true) {
    const offset = Math.max(0, Math.trunc(Number((options && options.scheduled_seed_offset) || 0)));
    const limit = clampInt(options && options.scheduled_seed_limit, 10, 1, 100);
    const slice = loadScheduledShardSlice(offset, limit);
    stats.scheduled_seed.total = slice.total;
    stats.scheduled_seed.offset = offset;
    stats.scheduled_seed.limit = limit;
    stats.scheduled_seed.imported = slice.items.length;
    stats.scheduled_seed.has_more = slice.has_more;
    stats.scheduled_seed.chunked = Boolean(slice.chunked);

    for (const shard of slice.items) {
      const result = await upsertResultShard(db, shard);
      bump(stats.scheduled_seed.shards, result);
    }
  }

  return stats;
}

function loadScheduledShardSlice(offset, limit) {
  const manifest = loadOptionalObject('./seeds/scheduled_result_shard_manifest.seed.json');
  if (!manifest || !Array.isArray(manifest.chunks) || !manifest.chunks.length) {
    return { items: [], total: 0, has_more: false, chunked: false };
  }

  const total = Number(manifest.total || 0);
  const end = Math.min(total, offset + limit);
  const items = [];
  for (const chunk of manifest.chunks) {
    const chunkOffset = Number(chunk.offset || 0);
    const chunkCount = Number(chunk.count || 0);
    const chunkEnd = chunkOffset + chunkCount;
    if (chunkEnd <= offset || chunkOffset >= end) continue;
    const packed = loadOptionalSeed(`./seeds/scheduled_result_shard_chunks/${chunk.file}`);
    const from = Math.max(0, offset - chunkOffset);
    const to = Math.min(chunkCount, end - chunkOffset);
    items.push(...packed.slice(from, to));
  }
  return {
    items,
    total,
    has_more: end < total,
    chunked: true
  };
}

async function upsertResultShard(db, packed) {
  if (!Array.isArray(packed) || packed.length < 5) return 'skipped';
  const regionCode = normalizeRegionCode(packed[0]);
  const period = String(packed[1] || '').trim();
  const matchType = String(packed[2] || '').trim();
  const shardKey = String(packed[3] || '').trim();
  const items = Array.isArray(packed[4]) ? packed[4] : [];
  if (!regionCode || !period || !['invoice', 'identity'].includes(matchType) || !shardKey || !items.length) {
    return 'skipped';
  }

  const records = buildShardRecordMap({ regionCode, period, matchType, items });
  const keys = Object.keys(records);
  if (!keys.length) return 'skipped';

  const existing = await findOne(db, 'lottery_result_shards', {
    region_code: regionCode,
    period,
    match_type: matchType,
    shard_key: shardKey
  });
  const payload = {
    region_code: regionCode,
    period,
    match_type: matchType,
    shard_key: shardKey,
    records,
    result_count: keys.reduce((sum, key) => sum + Number(records[key][3] || 1), 0),
    unique_count: keys.length,
    hash_version: 'v1',
    import_batch_id: 'scheduled-2026-06-20',
    updated_at: Date.now()
  };

  if (existing) {
    await db.collection('lottery_result_shards').doc(existing._id).update(payload);
    return 'updated';
  }

  payload.created_at = Date.now();
  await db.collection('lottery_result_shards').add({ data: payload });
  return 'created';
}

function buildShardRecordMap({ regionCode, period, matchType, items }) {
  const records = {};
  for (const item of items) {
    if (!Array.isArray(item)) continue;
    let hash = '';
    let compact = null;
    if (matchType === 'invoice') {
      const invoiceNumber = String(item[0] || '').trim();
      if (!invoiceNumber) continue;
      hash = hashInvoiceNumber(invoiceNumber);
      compact = compactShardRecord(item[1], item[2], item[3]);
    } else {
      const phonePrefix = normalizePhonePrefix3(item[0]);
      const phoneSuffix = normalizePhoneSuffix4(item[1]);
      const initial = normalizeNameInitial(item[2]);
      if (!phonePrefix || !phoneSuffix) continue;
      hash = hashIdentityFragment({
        region_code: regionCode,
        period,
        phone_prefix3: phonePrefix,
        phone_suffix4: phoneSuffix,
        name_initial: initial
      });
      compact = compactShardRecord(item[3], item[4], item[5]);
    }
    if (!hash || !compact) continue;
    records[hash] = mergeShardRecord(records[hash], compact);
  }
  return records;
}

function compactShardRecord(level, amount, nonCash) {
  return [
    String(level || '中奖记录').slice(0, 80),
    numberOrDefault(amount, 0),
    String(nonCash || '').slice(0, 100),
    1
  ];
}

function mergeShardRecord(current, next) {
  if (!current) return next;
  const amount = numberOrDefault(current[1], 0) + numberOrDefault(next[1], 0);
  const count = numberOrDefault(current[3], 1) + numberOrDefault(next[3], 1);
  return [
    count > 1 ? '多条中奖记录' : (current[0] || next[0] || '中奖记录'),
    amount,
    current[2] || next[2] || '',
    count
  ];
}

function loadOptionalSeed(file) {
  try {
    const resolved = require.resolve(file);
    delete require.cache[resolved];
    const data = require(resolved);
    return Array.isArray(data) ? data : [];
  } catch (e) {
    return [];
  }
}

function loadAdditionalWinningSlice(offset, limit) {
  const manifest = loadOptionalObject('./seeds/additional_winning_manifest.seed.json');
  if (manifest && Array.isArray(manifest.chunks) && manifest.chunks.length) {
    const total = Number(manifest.total || 0);
    const end = Math.min(total, offset + limit);
    const items = [];

    for (const chunk of manifest.chunks) {
      const chunkOffset = Number(chunk.offset || 0);
      const chunkCount = Number(chunk.count || 0);
      const chunkEnd = chunkOffset + chunkCount;
      if (chunkEnd <= offset || chunkOffset >= end) continue;

      const packed = loadOptionalSeed(`./seeds/additional_winning_chunks/${chunk.file}`);
      const from = Math.max(0, offset - chunkOffset);
      const to = Math.min(chunkCount, end - chunkOffset);
      items.push(...expandAdditionalWinningItems(packed.slice(from, to)));
    }

    return {
      items,
      total,
      has_more: end < total,
      chunked: true
    };
  }

  const all = expandAdditionalWinningItems(loadOptionalSeed('./seeds/additional_winning_items.seed.json'));
  const end = Math.min(all.length, offset + limit);
  return {
    items: all.slice(offset, end),
    total: all.length,
    has_more: end < all.length,
    chunked: false
  };
}

function loadOptionalObject(file) {
  try {
    const resolved = require.resolve(file);
    delete require.cache[resolved];
    const data = require(resolved);
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch (e) {
    return null;
  }
}

function expandAdditionalWinningItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map(item => {
    if (!Array.isArray(item)) return item;
    return {
      region_code: item[0],
      region_name: item[1],
      period: item[2],
      invoice_number: item[3],
      prize_level: item[4],
      prize_amount: item[5],
      non_cash_prize: item[6],
      draw_mode: item[7] || 'scheduled',
      published_source: item[8] || '',
      import_batch_id: item[9] || '',
      program_status: 'active',
      review_status: 'approved',
      is_full_match: true,
      match_fields: ['invoice_number_hash']
    };
  });
}

function normalizeActivationInput(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map(item => {
      if (typeof item === 'string') return { region_code: item, program_status: 'manual_only' };
      return item || {};
    })
    .map(item => sanitizeActivation(item))
    .filter(Boolean);
}

function sanitizeActivation(item) {
  const regionCode = normalizeRegionCode(item.region_code);
  if (!regionCode) return null;

  const status = String(item.program_status || 'manual_only');
  if (!ALLOWED_STATUS.has(status)) return null;

  const drawMode = String(item.draw_mode || 'scheduled');
  if (!ALLOWED_DRAW_MODE.has(drawMode)) return null;

  const out = pickDefined({
    region_code: regionCode,
    enabled: item.enabled !== false,
    program_status: status,
    draw_mode: drawMode,
    period_type: item.period_type || '',
    draw_cycle: item.draw_cycle || '',
    draw_day_rule: item.draw_day_rule || '',
    period_rule: item.period_rule || '',
    rule_summary: item.rule_summary || '',
    notes: item.notes || item.admin_note || '',
    admin_note: item.admin_note || item.notes || '',
    require_invoice_amount_min: numberOrDefault(item.require_invoice_amount_min, 0),
    require_invoice_amount_max: numberOrDefault(item.require_invoice_amount_max, 0),
    require_categories: arrayOrDefault(item.require_categories),
    exclude_categories: arrayOrDefault(item.exclude_categories),
    draw_offset_days: numberOrDefault(item.draw_offset_days, 0),
    special_match_enabled: Boolean(item.special_match_enabled),
    requires_phone_fragment: Boolean(item.requires_phone_fragment),
    requires_name_initial: Boolean(item.requires_name_initial),
    phone_prefix_length: clampInt(item.phone_prefix_length, 3, 1, 6),
    phone_suffix_length: clampInt(item.phone_suffix_length, 4, 1, 6),
    identity_fragment_usage_note: item.identity_fragment_usage_note || '',
    claim_deadline_days: item.claim_deadline_days === undefined ? null : Number(item.claim_deadline_days),
    claim_method: item.claim_method || '',
    claim_materials: arrayOrDefault(item.claim_materials),
    data_source_type: item.data_source_type || 'manual',
    auto_update_enabled: Boolean(item.auto_update_enabled),
    program_name: item.program_name || '',
    official_source_name: item.official_source_name || '',
    official_source_url: item.official_source_url || '',
    official_notice_url: item.official_notice_url || '',
    invoice_types: arrayOrDefault(item.invoice_types),
    eligible_industries: arrayOrDefault(item.eligible_industries),
    excluded_industries: arrayOrDefault(item.excluded_industries),
    min_amount: item.min_amount === undefined ? null : Number(item.min_amount),
    max_amount: item.max_amount === undefined ? null : Number(item.max_amount)
  });

  return out;
}

async function upsertActivatedRule(db, patch, auth) {
  await ensureCollection(db, 'lottery_rules');
  await ensureCollection(db, 'regions');
  const now = Date.now();
  const existing = await findOne(db, 'lottery_rules', { region_code: patch.region_code });
  const payload = {
    ...(existing || {}),
    ...patch,
    updated_by: auth.username || auth.kind,
    updated_at: now
  };
  deleteMetaFields(payload);

  let status;
  if (existing) {
    await db.collection('lottery_rules').doc(existing._id).update(payload);
    status = 'updated';
  } else {
    payload.created_at = now;
    await db.collection('lottery_rules').add({ data: payload });
    status = 'created';
  }

  await upsertRegionStatus(db, patch.region_code, {
    program_status: patch.program_status,
    enabled: true,
    updated_at: now
  });

  return status;
}

async function upsertRegionStatus(db, regionCode, patch) {
  await ensureCollection(db, 'regions');
  const existing = await findOne(db, 'regions', { region_code: regionCode });
  if (existing) {
    await db.collection('regions').doc(existing._id).update(patch);
    return;
  }

  await db.collection('regions').add({
    data: {
      ...regionDefaults(regionCode),
      enabled: true,
      ...patch,
      created_at: Date.now()
    }
  });
}

function normalizePeriodInput(value) {
  if (!Array.isArray(value)) return [];
  return value.map(sanitizePeriod).filter(Boolean);
}

function sanitizePeriod(item) {
  const regionCode = normalizeRegionCode(item && item.region_code);
  if (!regionCode || !item.period) return null;
  const parsed = parsePeriodParts(item.period);
  const status = String(item.status || 'pending');
  if (!ALLOWED_PERIOD_STATUS.has(status)) return null;

  return pickDefined({
    region_code: regionCode,
    period: String(item.period).trim(),
    period_name: String(item.period_name || item.period).slice(0, 80),
    period_year: numberOrDefault(item.period_year, parsed.period_year || 0),
    period_index: item.period_index === undefined ? parsed.period_index : Number(item.period_index),
    period_half: item.period_half || parsed.period_half || '',
    draw_date: normalizeDateText(item.draw_date),
    invoice_date_from: normalizeDateText(item.invoice_date_from || item.start_date),
    invoice_date_to: normalizeDateText(item.invoice_date_to || item.end_date),
    status,
    query_method: item.query_method || '',
    requires_phone_fragment: Boolean(item.requires_phone_fragment),
    requires_name_initial: Boolean(item.requires_name_initial),
    phone_prefix_length: clampInt(item.phone_prefix_length, 3, 1, 6),
    phone_suffix_length: clampInt(item.phone_suffix_length, 4, 1, 6),
    draw_mode: item.draw_mode || item.period_draw_mode || '',
    drawn_at: ['drawn', 'published', 'imported', 'verified'].includes(status) ? Date.now() : 0,
    result_count: numberOrDefault(item.result_count, 0),
    import_batch_id: item.import_batch_id || '',
    source_url: item.source_url || '',
    source_snapshot_url: item.source_snapshot_url || '',
    deleted: Boolean(item.deleted),
    updated_at: Date.now()
  });
}

async function upsertPeriod(db, period) {
  await ensureCollection(db, 'lottery_periods');
  const existing = await findOne(db, 'lottery_periods', {
    region_code: period.region_code,
    period: period.period
  });
  const payload = { ...(existing || {}), ...period, updated_at: Date.now() };
  deleteMetaFields(payload);

  if (existing) {
    await db.collection('lottery_periods').doc(existing._id).update(payload);
    return 'updated';
  }

  payload.created_at = Date.now();
  await db.collection('lottery_periods').add({ data: payload });
  return 'created';
}

function normalizeWinningInput(value) {
  if (!Array.isArray(value)) return [];
  return value.map(item => item || {});
}

async function upsertWinningItem(db, item) {
  await ensureCollection(db, 'lottery_results');
  const regionCode = normalizeRegionCode(item.region_code);
  const period = String(item.period || '').trim();
  if (!regionCode || !period) return 'skipped';

  const invoiceNumber = String(item.invoice_number || '').trim();
  const identityHash = buildIdentityHash(item, regionCode, period);
  if (!invoiceNumber && !identityHash) return 'skipped';

  const invoiceNumberHash = invoiceNumber ? hashInvoiceNumber(invoiceNumber) : '';
  const record = pickDefined({
    region_code: regionCode,
    period,
    invoice_code_hash: item.invoice_code ? hashInvoiceCode(item.invoice_code) : '',
    invoice_number_hash: invoiceNumberHash,
    check_code_hash: item.check_code_last6 ? hashCheckCode(item.check_code_last6) : '',
    invoice_date: normalizeDateText(item.invoice_date),
    invoice_amount: item.invoice_amount === undefined ? null : Number(item.invoice_amount),
    prize_level: String(item.prize_level || 'prize'),
    prize_amount: Number(item.prize_amount || 0),
    non_cash_prize: String(item.non_cash_prize || '').slice(0, 100),
    is_full_match: item.is_full_match !== undefined ? Boolean(item.is_full_match) : Boolean(invoiceNumber),
    match_fields: Array.isArray(item.match_fields)
      ? item.match_fields
      : (invoiceNumber ? ['invoice_number_hash'] : ['identity_fragment_hash']),
    published_source: item.published_source || 'manual_seed',
    import_batch_id: item.import_batch_id || '',
    review_status: item.review_status || 'approved',
    identity_fragment_hash: identityHash,
    identity_match_required: Boolean(item.identity_match_required || identityHash),
    deleted: Boolean(item.deleted),
    created_at: Date.now()
  });

  const where = { region_code: regionCode, period };
  if (invoiceNumberHash) where.invoice_number_hash = invoiceNumberHash;
  else where.identity_fragment_hash = identityHash;

  await ensurePeriodForResult(db, regionCode, period);
  const existing = await findOne(db, 'lottery_results', where);
  if (existing) {
    const payload = { ...existing, ...record, updated_at: Date.now() };
    deleteMetaFields(payload);
    await db.collection('lottery_results').doc(existing._id).update(payload);
    return 'updated';
  }

  await db.collection('lottery_results').add({ data: record });
  return 'created';
}

function buildIdentityHash(item, regionCode, period) {
  const phonePrefix = normalizePhonePrefix3(item.phone_prefix3);
  const phoneSuffix = normalizePhoneSuffix4(item.phone_suffix4);
  const nameInitial = normalizeNameInitial(item.name_initial);
  if (!phonePrefix && !phoneSuffix && !nameInitial) return '';
  return hashIdentityFragment({
    region_code: regionCode,
    period,
    phone_prefix3: phonePrefix,
    phone_suffix4: phoneSuffix,
    name_initial: nameInitial
  });
}

async function ensurePeriodForResult(db, regionCode, period) {
  const existing = await findOne(db, 'lottery_periods', { region_code: regionCode, period });
  if (existing) return;
  await upsertPeriod(db, {
    region_code: regionCode,
    period,
    period_name: period,
    draw_date: 'unknown',
    invoice_date_from: 'unknown',
    invoice_date_to: 'unknown',
    status: 'imported',
    result_count: 0
  });
}

async function refreshTouchedPeriodCounts(db, winningItems) {
  await ensureCollection(db, 'lottery_periods');
  await ensureCollection(db, 'lottery_results');
  const keys = {};
  (winningItems || []).forEach(item => {
    const regionCode = normalizeRegionCode(item.region_code);
    const period = String(item.period || '').trim();
    if (regionCode && period) keys[`${regionCode}|${period}`] = { regionCode, period };
  });

  for (const key of Object.keys(keys)) {
    const { regionCode, period } = keys[key];
    const count = await countResults(db, regionCode, period);
    const periodDoc = await findOne(db, 'lottery_periods', { region_code: regionCode, period });
    if (!periodDoc) continue;
    await db.collection('lottery_periods').doc(periodDoc._id).update({
      result_count: count,
      status: count > 0 ? 'imported' : (periodDoc.status || 'data_missing'),
      drawn_at: count > 0 ? Date.now() : (periodDoc.drawn_at || 0),
      updated_at: Date.now()
    });
  }
}

async function countResults(db, regionCode, period) {
  const query = db.collection('lottery_results').where({ region_code: regionCode, period });
  if (query && typeof query.count === 'function') {
    try {
      const res = await query.count();
      if (Number.isFinite(Number(res.total))) return Number(res.total);
    } catch (e) {
      // fall through to compatibility read
    }
  }

  const results = await db.collection('lottery_results')
    .where({ region_code: regionCode, period })
    .limit(10000)
    .get();
  return (results.data || []).filter(item => !item.deleted).length;
}

async function purgeDemoData(db) {
  await ensureCollection(db, 'lottery_results');
  await ensureCollection(db, 'lottery_periods');
  await ensureCollection(db, 'lottery_rules');

  const stats = emptyStats();
  const now = Date.now();
  const demoHash = hashInvoiceNumber('202606180001');

  const resultRes = await db.collection('lottery_results')
    .where({ region_code: DEFAULT_DEMO_REGION_CODE, period: '2026-06' })
    .limit(100)
    .get();
  for (const item of resultRes.data || []) {
    const isDemo = item.prize_level === 'demo' || item.invoice_number_hash === demoHash;
    if (!isDemo || item.deleted) {
      bump(stats, 'skipped');
      continue;
    }
    await db.collection('lottery_results').doc(item._id).update({
      deleted: true,
      review_status: 'rejected',
      admin_note: 'purged demo data',
      updated_at: now
    });
    bump(stats, 'updated');
  }

  const periodRes = await db.collection('lottery_periods')
    .where({ region_code: DEFAULT_DEMO_REGION_CODE, period: '2026-06' })
    .limit(10)
    .get();
  for (const item of periodRes.data || []) {
    const name = String(item.period_name || '').toLowerCase();
    const isDemo = name.includes('demo') || Number(item.result_count || 0) === 1;
    if (!isDemo || item.deleted) {
      bump(stats, 'skipped');
      continue;
    }
    await db.collection('lottery_periods').doc(item._id).update({
      deleted: true,
      status: 'data_missing',
      result_count: 0,
      admin_note: 'purged demo period',
      updated_at: now
    });
    bump(stats, 'updated');
  }

  const ruleRes = await db.collection('lottery_rules')
    .where({ region_code: DEFAULT_DEMO_REGION_CODE })
    .limit(20)
    .get();
  for (const item of ruleRes.data || []) {
    const notes = String(item.notes || item.admin_note || item.rule_summary || '').toLowerCase();
    const isDemoLike = notes.includes('demo') || String(item.draw_mode || '').toLowerCase() === 'scheduled';
    if (!isDemoLike) {
      bump(stats, 'skipped');
      continue;
    }
    await db.collection('lottery_rules').doc(item._id).update({
      program_status: 'monitoring',
      draw_mode: 'instant',
      period_type: '',
      draw_cycle: 'instant',
      period_rule: 'instant results; query by imported result data',
      rule_summary: '',
      notes: '',
      admin_note: 'demo data purged; waiting for real imported results',
      auto_update_enabled: false,
      updated_at: now
    });
    bump(stats, 'updated');
  }

  return stats;
}

async function upsertByKey(db, collectionName, where, data, options) {
  await ensureCollection(db, collectionName);
  const existing = await findOne(db, collectionName, where);
  if (existing && options && options.skipExisting) return 'exists';

  const payload = { ...data };
  if (existing) {
    deleteMetaFields(payload);
    await db.collection(collectionName).doc(existing._id).update(payload);
    return 'updated';
  }

  await db.collection(collectionName).add({ data: payload });
  return 'created';
}

async function findOne(db, collectionName, where) {
  try {
    const res = await db.collection(collectionName).where(where).limit(1).get();
    return res.data && res.data[0] ? res.data[0] : null;
  } catch (e) {
    return null;
  }
}

async function collectionHasAny(db, collectionName) {
  try {
    const res = await db.collection(collectionName).limit(1).get();
    return Boolean(res.data && res.data.length);
  } catch (e) {
    return false;
  }
}

async function existingKeySet(db, collectionName, key) {
  try {
    const res = await db.collection(collectionName).limit(1000).get();
    return new Set((res.data || []).map(item => item && item[key]).filter(Boolean));
  } catch (e) {
    return new Set();
  }
}

async function addMany(db, collectionName, records) {
  if (!records.length) return;
  try {
    await db.collection(collectionName).add({ data: records });
  } catch (e) {
    for (const record of records) {
      await db.collection(collectionName).add({ data: record });
    }
  }
}

const ensuredCollections = new Set();

async function ensureCollection(db, name) {
  if (ensuredCollections.has(name)) return;
  await createCollectionSafe(db, name);
  ensuredCollections.add(name);
}

async function createCollectionSafe(db, name) {
  if (!db || typeof db.createCollection !== 'function') {
    return { name, status: 'skipped', reason: 'createCollection unavailable' };
  }
  try {
    await db.createCollection(name);
    return { name, status: 'created' };
  } catch (e) {
    const message = e && e.message ? e.message : String(e || '');
    if (/exist|duplicate|collection/i.test(message)) {
      return { name, status: 'exists' };
    }
    return { name, status: 'skipped', error: message };
  }
}

function deleteMetaFields(data) {
  delete data._id;
  delete data._openid;
}

function normalizeRegionCode(value) {
  const text = String(value || '').replace(/\D/g, '');
  return /^\d{6}$/.test(text) ? text : '';
}

function normalizeDateText(value) {
  if (value === undefined || value === null || value === '') return 'unknown';
  const text = String(value).trim();
  if (!text || text === 'unknown') return 'unknown';
  const match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (!match) return text.slice(0, 20);
  return [
    match[1],
    match[2].padStart(2, '0'),
    match[3].padStart(2, '0')
  ].join('-');
}

function parsePeriodParts(value) {
  const text = String(value || '').trim();
  const monthly = text.match(/^(\d{4})[-/](\d{1,2})$/);
  if (monthly) {
    return { period_year: Number(monthly[1]), period_index: Number(monthly[2]), period_half: '' };
  }
  const half = text.match(/^(\d{4})[-/]S([12])$/i);
  if (half) {
    return { period_year: Number(half[1]), period_index: 0, period_half: `S${half[2]}` };
  }
  return { period_year: 0, period_index: 0, period_half: '' };
}

function regionDefaults(regionCode) {
  let seed = null;
  try {
    seed = require('./seeds/regions.seed.json')
      .find(item => item && item.region_code === regionCode);
  } catch (e) {
    seed = null;
  }
  return {
    region_code: regionCode,
    region_name: (seed && seed.region_name) || regionCode,
    short_name: (seed && (seed.short_name || seed.region_short)) || regionCode,
    region_short: (seed && (seed.region_short || seed.short_name)) || regionCode,
    level: (seed && seed.level) || '',
    parent_code: (seed && seed.parent_code) || ''
  };
}

function buildDemoActivation() {
  return sanitizeActivation({
    region_code: DEFAULT_DEMO_REGION_CODE,
    program_status: 'manual_only',
    draw_mode: 'instant',
    period_type: '',
    draw_cycle: 'instant',
    period_rule: '即时开奖演示数据，仅用于开发调试',
    notes: 'Demo data only. Replace before release.',
    auto_update_enabled: false
  });
}

function activationFromWinningItem(item) {
  const regionCode = normalizeRegionCode(item && item.region_code);
  if (!regionCode) return null;
  const drawMode = regionCode === '440000'
    ? 'hybrid'
    : (regionCode === DEFAULT_DEMO_REGION_CODE ? 'instant' : (item.draw_mode || 'scheduled'));
  return sanitizeActivation({
    region_code: regionCode,
    program_status: item.program_status || 'manual_only',
    draw_mode: drawMode,
    period_type: item.period_type || 'monthly',
    draw_cycle: item.draw_cycle || '',
    period_rule: item.period_rule || '未选择期次时默认最近整理期次',
    rule_summary: item.rule_summary || '已导入人工整理的有奖发票开奖结果，可按已导入期次查询。',
    notes: item.notes || '由开奖结果导入自动激活',
    requires_phone_fragment: Boolean(item.phone_prefix3 || item.phone_suffix4 || item.requires_phone_fragment),
    requires_name_initial: Boolean(item.name_initial || item.requires_name_initial),
    special_match_enabled: Boolean(item.phone_prefix3 || item.phone_suffix4 || item.name_initial || item.special_match_enabled),
    data_source_type: 'manual',
    auto_update_enabled: false
  });
}

function buildDemoPeriods() {
  return [
    sanitizePeriod({
      region_code: DEFAULT_DEMO_REGION_CODE,
      period: '2026-06',
      period_name: '2026-06 demo period',
      period_year: 2026,
      period_index: 6,
      invoice_date_from: '2026-06-01',
      invoice_date_to: '2026-06-30',
      draw_date: '2026-06-18',
      status: 'imported',
      result_count: 1
    })
  ];
}

function buildDemoWinningItems() {
  return [
    {
      region_code: DEFAULT_DEMO_REGION_CODE,
      period: '2026-06',
      invoice_number: '202606180001',
      invoice_date: '2026-06-08',
      invoice_amount: 300,
      prize_level: 'demo',
      prize_amount: 500,
      draw_mode: 'instant',
      review_status: 'approved'
    }
  ];
}

function emptyStats() {
  return { created: 0, updated: 0, exists: 0, skipped: 0 };
}

function bump(stats, status) {
  if (!stats[status] && stats[status] !== 0) stats[status] = 0;
  stats[status] += 1;
}

function mergeStats(target, source) {
  if (!target || !source) return;
  ['created', 'updated', 'exists', 'skipped'].forEach(key => {
    target[key] = Number(target[key] || 0) + Number(source[key] || 0);
  });
}

function pickDefined(obj) {
  return Object.keys(obj).reduce((out, key) => {
    if (obj[key] !== undefined) out[key] = obj[key];
    return out;
  }, {});
}

function arrayOrDefault(value) {
  return Array.isArray(value) ? value : [];
}

function numberOrDefault(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clampInt(value, fallback, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}


