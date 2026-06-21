const assert = require('assert');
const path = require('path');
const Module = require('module');
const { PILOT_REGION_CODES } = require(path.resolve(__dirname, '../utils/pilotRegions.js'));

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

  orderBy(field, direction) {
    return new MemoryQuery(this.db, this.name).orderBy(field, direction);
  }

  async get() {
    return new MemoryQuery(this.db, this.name).get();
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
    records.forEach(record => {
      const id = record._id || `mock-${this.name}-${list.length + 1}`;
      list.push({ ...record, _id: id });
    });
    return {
      id: records.length === 1 ? list[list.length - 1]._id : undefined,
      ids: records.map((_, index) => list[list.length - records.length + index]._id)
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
    this.offset = 0;
    this.sort = null;
  }

  where(query) {
    this.query = query || {};
    return this;
  }

  orderBy(field, direction) {
    this.sort = { field, direction };
    return this;
  }

  skip(value) {
    this.offset = Number(value || 0);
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

    if (this.sort) {
      const factor = this.sort.direction === 'desc' ? -1 : 1;
      rows = rows.sort((a, b) => {
        const av = a[this.sort.field] || 0;
        const bv = b[this.sort.field] || 0;
        return av > bv ? factor : av < bv ? -factor : 0;
      });
    }

    if (this.offset) rows = rows.slice(this.offset);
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

const db = new MemoryDB({});
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      getCloudInfo: () => ({ OPENID: 'goal-openid' }),
      init: () => ({ database: () => db })
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  const adminSeedDatabase = require(path.resolve(__dirname, '../cloudfunctions/adminSeedDatabase/index.js'));
  const getRegions = require(path.resolve(__dirname, '../cloudfunctions/getRegions/index.js'));
  const getRegionDetail = require(path.resolve(__dirname, '../cloudfunctions/getRegionDetail/index.js'));
  const getScheduledCities = require(path.resolve(__dirname, '../cloudfunctions/getScheduledCities/index.js'));
  const queryLottery = require(path.resolve(__dirname, '../cloudfunctions/queryLottery/index.js'));
  const savePrizeRecord = require(path.resolve(__dirname, '../cloudfunctions/savePrizeRecord/index.js'));
  const getUserPrizeStats = require(path.resolve(__dirname, '../cloudfunctions/getUserPrizeStats/index.js'));
  const deletePrizeRecord = require(path.resolve(__dirname, '../cloudfunctions/deletePrizeRecord/index.js'));
  const saveProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/saveProfitLedger/index.js'));
  const getProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/getProfitLedger/index.js'));
  const deleteProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/deleteProfitLedger/index.js'));
  const adminHealthCheck = require(path.resolve(__dirname, '../cloudfunctions/adminHealthCheck/index.js'));
  const { parseInvoice } = require(path.resolve(__dirname, '../utils/invoiceParser.js'));

  const seedResult = await adminSeedDatabase.main({
    setup_token: process.env.SETUP_TOKEN,
    init_schema: true,
    import_seed: true,
    refresh_seed: true
  });

  assert.strictEqual(seedResult.errcode, 'OK', 'seed import should succeed');
  assert.ok(db.seed.regions.length >= 51, 'real region seed should be imported');
  assert.ok(db.seed.lottery_rules.length >= 48, 'rule seed should be imported');
  assert.ok(db.seed.lottery_periods.length >= 4, 'period seed should be imported');
  assert.ok(db.seed.lottery_results.length >= 313, 'real public result seed should be imported');

  const regions = await getRegions.main({});
  assert.strictEqual(regions.errcode, 'OK');
  assert.strictEqual(regions.data.list.length, PILOT_REGION_CODES.length, 'region picker should show the visible pilot city list');
  ['110000', '310000', '321100', '321300', '340300', '341300', '371100', '440100', '441900', '440700', '650100'].forEach(code => {
    assert.ok(regions.data.list.some(item => item.region_code === code), `region picker should include ${code}`);
  });
  const shenzhen = regions.data.list.find(item => item.region_code === '440300');
  assert.ok(shenzhen, 'region picker should include Shenzhen');
  assert.strictEqual(shenzhen.draw_mode, 'instant', 'Shenzhen must be shown as instant, not scheduled');

  const guangzhouRule = await getRegionDetail.main({ region_code: '440100' });
  assert.strictEqual(guangzhouRule.errcode, 'OK');
  assert.ok(guangzhouRule.data.rule && guangzhouRule.data.rule.rule_summary, 'city rule detail should not be blank');
  assert.strictEqual(guangzhouRule.data.query_region_code, '440100', 'Guangzhou rule page should show its own city rule');

  const scheduled = await getScheduledCities.main({ limit: 30 });
  assert.strictEqual(scheduled.errcode, 'OK');
  const scheduledCodes = scheduled.data.upcoming.concat(scheduled.data.drawn).map(item => item.region_code);
  ['440100', '441900', '440700'].forEach(code => {
    assert.ok(scheduledCodes.includes(code), `scheduled block should include Guangdong child city ${code}`);
  });
  assert.ok(!scheduledCodes.includes('440300'), 'scheduled block must exclude Shenzhen');

  const guangzhouQuery = await queryLottery.main({
    region_code: '440100',
    period: 'gd-2022-07-08',
    invoice_number: '95581455',
    save_prize_record: true
  }, {});
  assert.strictEqual(guangzhouQuery.errcode, 'MATCH_FOUND');
  assert.strictEqual(guangzhouQuery.data.region_code, '440000');
  assert.strictEqual(guangzhouQuery.data.prize_amount, 100000);

  const shanghaiQuery = await queryLottery.main({
    region_code: '310000',
    period: 'sh-2020-06-05',
    invoice_number: '79300534'
  }, {});
  assert.strictEqual(shanghaiQuery.errcode, 'MATCH_FOUND');
  assert.strictEqual(shanghaiQuery.data.region_code, '310000');

  assert.strictEqual(parseInvoice('95581455').invoice.invoice_number, '95581455');
  assert.strictEqual(parseInvoice('https://example.test/a?invoiceNumber=95581455').invoice.invoice_number, '95581455');

  const prize = await savePrizeRecord.main({
    region_code: '440000',
    region_name: 'Guangdong',
    period: 'gd-2022-07-08',
    invoice_number: '95581455',
    prize_level: 'first',
    prize_amount: 100000,
    prize_date: '2026-06-18'
  }, {});
  assert.strictEqual(prize.errcode, 'OK');

  const prizeStats = await getUserPrizeStats.main({ pageSize: 20 }, {});
  assert.strictEqual(prizeStats.errcode, 'OK');
  assert.ok(prizeStats.data.total_prize_amount >= 100000, 'prize stats should include saved winning amount');
  assert.ok(prizeStats.data.region_totals.some(item => item.region_code === '440000'), 'prize stats should group by region');

  const ledger = await saveProfitLedger.main({
    record_date: '2026-06-18',
    expense_amount: 300,
    prize_amount: 500,
    ticket_count: 3,
    region_code: '440000',
    region_name: 'Guangdong',
    note: 'goal acceptance'
  }, {});
  assert.strictEqual(ledger.errcode, 'OK');
  assert.strictEqual(ledger.data.profit_amount, 200);

  const ledgerStats = await getProfitLedger.main({ pageSize: 20 }, {});
  assert.strictEqual(ledgerStats.errcode, 'OK');
  assert.ok(ledgerStats.data.summary.profit_amount >= 200, 'profit ledger should summarize saved profit');

  const deletePrize = await deletePrizeRecord.main({ id: prize.data.id }, {});
  assert.strictEqual(deletePrize.errcode, 'OK');
  const deleteLedger = await deleteProfitLedger.main({ id: ledger.data.id }, {});
  assert.strictEqual(deleteLedger.errcode, 'OK');

  const health = await adminHealthCheck.main({ setup_token: process.env.SETUP_TOKEN });
  assert.strictEqual(health.errcode, 'OK');
  assert.strictEqual(health.data.checks.shenzhen_instant, true);
  assert.strictEqual(health.data.checks.samples_ok, true);
  assert.strictEqual(health.data.deploy_hints.length, 0);

  console.log('goal-acceptance: 1 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
