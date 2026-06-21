const assert = require('assert');
const crypto = require('crypto');
const path = require('path');
const Module = require('module');

process.env.SETUP_TOKEN = process.env.SETUP_TOKEN || 'local-setup-token';
process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';

function hashInvoiceNumber(value) {
  return crypto
    .createHmac('sha256', process.env.INVOICE_HASH_SECRET)
    .update('invoice_number|' + String(value || '').trim().toUpperCase().replace(/[\s\-–—，,、_]+/g, ''))
    .digest('hex');
}

class MemoryDB {
  constructor(seed) {
    this.seed = seed || {};
  }

  collection(name) {
    if (!this.seed[name]) this.seed[name] = [];
    return new MemoryCollection(this, name);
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

  async count() {
    const rows = this.db.seed[this.name] || [];
    return { total: rows.filter(item => !item.deleted).length };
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

  async count() {
    const rows = (this.db.seed[this.name] || [])
      .filter(item => Object.keys(this.query).every(key => item[key] === this.query[key]))
      .filter(item => !item.deleted);
    return { total: rows.length };
  }

  async get() {
    let rows = (this.db.seed[this.name] || [])
      .filter(item => Object.keys(this.query).every(key => item[key] === this.query[key]))
      .map(item => ({ ...item }));
    if (Number.isFinite(this.max)) rows = rows.slice(0, this.max);
    return { data: rows };
  }
}

const db = new MemoryDB({
  regions: Array.from({ length: 51 }, (_, index) => ({ region_code: String(index).padStart(6, '0') })),
  lottery_rules: [
    { region_code: '440300', draw_mode: 'instant' },
    ...Array.from({ length: 47 }, (_, index) => ({ region_code: `r${index}` }))
  ],
  lottery_periods: Array.from({ length: 139 }, (_, index) => ({ period: `p${index}` })),
  lottery_results: [
    {
      region_code: '440000',
      period: 'gd-2022-07-08',
      invoice_number_hash: hashInvoiceNumber('95581455'),
      prize_level: '一等奖',
      prize_amount: 100000
    },
    {
      region_code: '310000',
      period: 'sh-2020-06-05',
      invoice_number_hash: hashInvoiceNumber('79300534'),
      prize_level: '公开名单',
      prize_amount: 0
    },
    ...Array.from({ length: 311 }, (_, index) => ({
      region_code: 'x',
      period: 'p',
      invoice_number_hash: `hash-${index}`,
      prize_amount: 0
    }))
  ],
  lottery_result_shards: Array.from({ length: 88306 }, (_, index) => ({
    region_code: 'x',
    period: 'p',
    match_type: 'invoice',
    shard_key: String(index).padStart(3, '0'),
    records: {}
  })),
  user_prize_records: [],
  profit_ledger_records: []
});

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      init: () => ({ database: () => db })
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  const adminHealthCheck = require(path.resolve(__dirname, '../cloudfunctions/adminHealthCheck/index.js'));

  const denied = await adminHealthCheck.main({});
  assert.strictEqual(denied.errcode, 'ADMIN_AUTH_FAILED');

  const ok = await adminHealthCheck.main({ setup_token: process.env.SETUP_TOKEN, scheduled_required: true });
  assert.strictEqual(ok.errcode, 'OK');
  assert.strictEqual(ok.data.counts.regions, 51);
  assert.strictEqual(ok.data.counts.lottery_periods, 139);
  assert.strictEqual(ok.data.counts.lottery_results, 313);
  assert.strictEqual(ok.data.counts.lottery_result_shards, 88306);
  assert.strictEqual(ok.data.checks.shenzhen_instant, true);
  assert.strictEqual(ok.data.scheduled_checks.scheduled_period_count_ok, true);
  assert.strictEqual(ok.data.scheduled_checks.scheduled_shard_count_ok, true);
  assert.strictEqual(ok.data.checks.scheduled_period_count_ok, true);
  assert.strictEqual(ok.data.checks.scheduled_shard_count_ok, true);
  assert.strictEqual(ok.data.checks.samples_ok, true);
  assert.strictEqual(ok.data.deploy_hints.length, 0);

  console.log('admin-health-check: 1 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
