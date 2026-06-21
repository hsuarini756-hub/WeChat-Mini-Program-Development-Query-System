const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');

process.env.SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token';
process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';
process.env.ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || 'test-admin-token-secret-only';
process.env.INTERNAL_TASK_TOKEN = process.env.INTERNAL_TASK_TOKEN || 'test-internal-task-token-only';

class MemoryDB {
  constructor(seed) {
    this.seed = seed || {};
    this.command = {
      in: (values) => ({ $in: values }),
      neq: (value) => ({ $ne: value }),
      gt: (value) => ({ $gt: value })
    };
  }

  collection(name) {
    if (!this.seed[name]) this.seed[name] = [];
    return new MemoryCollection(this, name);
  }

  async createCollection(name) {
    if (!this.seed[name]) this.seed[name] = [];
    return { ok: 1 };
  }
}

class MemoryCollection {
  constructor(db, name) {
    this.db = db;
    this.name = name;
  }

  where(query) {
    return new MemoryQuery(this.db, this.name).where(query);
  }

  limit(value) {
    return new MemoryQuery(this.db, this.name).limit(value);
  }

  doc(id) {
    return {
      get: async () => ({ data: this.rows().filter(item => item._id === id) }),
      update: async (patch) => {
        const list = this.rows();
        const index = list.findIndex(item => item._id === id);
        if (index >= 0) list[index] = { ...list[index], ...patch };
        return { updated: index >= 0 ? 1 : 0 };
      }
    };
  }

  async add(payload) {
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Object.prototype.hasOwnProperty.call(payload, 'data') &&
      Object.keys(payload).length === 1
    ) {
      throw new Error('MemoryDB uses @cloudbase/node-sdk add(data) semantics, not add({ data })');
    }

    const list = this.rows();
    const records = Array.isArray(payload) ? payload : [payload || {}];
    for (const record of records) {
      list.push({ ...record, _id: record._id || `mock-${this.name}-${list.length + 1}` });
    }
    return {
      id: records.length === 1 ? list[list.length - 1]._id : undefined,
      ids: records.map((_, index) => list[list.length - records.length + index]._id),
      inserted: records.length
    };
  }

  rows() {
    return this.db.seed[this.name] || (this.db.seed[this.name] = []);
  }
}

class MemoryQuery {
  constructor(db, name) {
    this.db = db;
    this.name = name;
    this.query = {};
    this.max = null;
  }

  where(query) {
    this.query = query || {};
    return this;
  }

  limit(value) {
    this.max = Number(value);
    return this;
  }

  async get() {
    let rows = (this.db.seed[this.name] || [])
      .filter(item => matchesQuery(item, this.query))
      .map(item => ({ ...item }));
    if (Number.isFinite(this.max)) rows = rows.slice(0, this.max);
    return { data: rows };
  }
}

function matchesQuery(item, query) {
  return Object.keys(query || {}).every(key => {
    const expected = query[key];
    if (expected && typeof expected === 'object' && Array.isArray(expected.$in)) {
      return expected.$in.includes(item[key]);
    }
    if (expected && typeof expected === 'object' && Object.prototype.hasOwnProperty.call(expected, '$ne')) {
      return item[key] !== expected.$ne;
    }
    if (expected && typeof expected === 'object' && Object.prototype.hasOwnProperty.call(expected, '$gt')) {
      return item[key] > expected.$gt;
    }
    return item[key] === expected;
  });
}

const db = new MemoryDB({
  regions: [{ _id: 'old-nested-region', data: { region_code: '440300', region_name: '深圳市' } }],
  lottery_rules: [{ _id: 'old-nested-rule', data: { region_code: '440300', program_status: 'manual_only' } }]
});
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      getCloudInfo: () => ({ OPENID: 'local-openid' }),
      init: () => ({ database: () => db })
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  const adminSeedDatabase = require(path.resolve(__dirname, '../cloudfunctions/adminSeedDatabase/index.js'));
  const seedResult = await adminSeedDatabase.main({
    setup_token: process.env.SETUP_TOKEN,
    mode: 'current_known',
    demo_confirm_text: 'IMPORT_DEMO_DATA',
    init_schema: true,
    import_seed: true,
    refresh_seed: false
  });

  assert.strictEqual(seedResult.errcode, 'OK');
  assert.ok(db.seed.regions.find(item => item.region_code === '440300'), 'Shenzhen region should be top-level');
  assert.ok(db.seed.lottery_rules.find(item => item.region_code === '440300'), 'Shenzhen rule should be top-level');
  assert.ok(db.seed.lottery_periods.find(item => item.region_code === '440300' && item.period === '2026-06'));
  assert.ok(db.seed.lottery_results.find(item => item.region_code === '440300' && item.period === '2026-06'));
  assert.ok(db.seed.lottery_rules.some(item => item.data && item.data.region_code === '440300'), 'test should preserve old nested data fixture');
  assert.ok(db.seed.lottery_periods.find(item => item.region_code === '440000' && item.period === 'gd-2022-07-08'), 'Guangdong public period should be imported');
  assert.ok(db.seed.lottery_results.find(item => item.region_code === '440000' && item.period === 'gd-2022-07-08'), 'Guangdong public winning results should be imported');
  assert.ok(db.seed.lottery_rules.find(item => item.region_code === '440000' && item.draw_mode === 'hybrid' && item.program_status === 'active'), 'Guangdong rule should be active hybrid after public seed import');

  const queryLottery = require(path.resolve(__dirname, '../cloudfunctions/queryLottery/index.js'));
  const queryResult = await queryLottery.main({
    region_code: '440300',
    period: '2026-06',
    invoice_number: '202606180001'
  }, {});

  assert.strictEqual(queryResult.errcode, 'MATCH_FOUND');
  assert.strictEqual(queryResult.data.prize_amount, 500);

  const gdQueryResult = await queryLottery.main({
    region_code: '440000',
    period: 'gd-2022-07-08',
    invoice_number: '95581455'
  }, {});

  assert.strictEqual(gdQueryResult.errcode, 'MATCH_FOUND');
  assert.strictEqual(gdQueryResult.data.prize_amount, 100000);
  assert.strictEqual(gdQueryResult.data.period_name, '广东省2022年第一期定期开奖');

  const gzInheritedQueryResult = await queryLottery.main({
    region_code: '440100',
    period: 'gd-2022-07-08',
    invoice_number: '95581455'
  }, {});

  assert.strictEqual(gzInheritedQueryResult.errcode, 'MATCH_FOUND', 'Guangzhou should query Guangdong parent public results');
  assert.strictEqual(gzInheritedQueryResult.data.region_code, '440000');
  assert.strictEqual(gzInheritedQueryResult.data.prize_amount, 100000);

  const shQueryResult = await queryLottery.main({
    region_code: '310000',
    period: 'sh-2020-06-05',
    invoice_number: '79300534'
  }, {});

  assert.strictEqual(shQueryResult.errcode, 'MATCH_FOUND');
  assert.strictEqual(shQueryResult.data.region_code, '310000');
  assert.strictEqual(shQueryResult.data.period_name, '上海市2020年第1期第二次开奖');

  const additionalItems = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../seeds/additional_winning_items.seed.json'), 'utf8'));
  const additionalOffset = additionalItems.findIndex(item => (Array.isArray(item) ? item[3] : item.invoice_number) === '26157000000058486304');
  assert.ok(additionalOffset >= 0, 'additional Hohhot sample should exist');

  const additionalImportResult = await adminSeedDatabase.main({
    setup_token: process.env.SETUP_TOKEN,
    init_schema: false,
    import_seed: true,
    refresh_seed: false,
    import_additional_seed: true,
    additional_seed_offset: additionalOffset,
    additional_seed_limit: 1
  });

  assert.strictEqual(additionalImportResult.errcode, 'OK');
  assert.strictEqual(additionalImportResult.data.additional_seed.imported, 1);
  assert.strictEqual(additionalImportResult.data.additional_seed.chunked, true);

  const hohhotQueryResult = await queryLottery.main({
    region_code: '150100',
    period: 'hohhot-2026-issue2',
    invoice_number: '26157000000058486304'
  }, {});

  assert.strictEqual(hohhotQueryResult.errcode, 'MATCH_FOUND');
  assert.strictEqual(hohhotQueryResult.data.prize_amount, 800);

  const purgeResult = await adminSeedDatabase.main({
    setup_token: process.env.SETUP_TOKEN,
    init_schema: false,
    import_seed: false,
    purge_demo_data: true,
    demo_confirm_text: 'IMPORT_DEMO_DATA'
  });

  assert.strictEqual(purgeResult.errcode, 'OK');
  assert.ok(db.seed.lottery_results.find(item => item.region_code === '440300' && item.period === '2026-06' && item.deleted === true), 'demo winning result should be soft deleted');
  assert.ok(db.seed.lottery_periods.find(item => item.region_code === '440300' && item.period === '2026-06' && item.deleted === true), 'demo period should be soft deleted');
  assert.ok(db.seed.lottery_rules.find(item => item.region_code === '440300' && item.draw_mode === 'instant'), 'Shenzhen rule should be corrected to instant');

  console.log('admin-seed-cloudbase-compat: 1 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
