const assert = require('assert');
const path = require('path');
const Module = require('module');

process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';
process.env.ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || 'test-admin-token-secret-only';
process.env.INTERNAL_TASK_TOKEN = process.env.INTERNAL_TASK_TOKEN || 'test-internal-task-token-only';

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

  orderBy(field, direction) {
    return new MemoryQuery(this.db, this.name).orderBy(field, direction);
  }

  doc(id) {
    return {
      get: async () => ({ data: this.rows().filter(item => item._id === id) }),
      update: async (patch) => {
        const rows = this.rows();
        const index = rows.findIndex(item => item._id === id);
        if (index >= 0) rows[index] = { ...rows[index], ...patch };
        return { updated: index >= 0 ? 1 : 0 };
      }
    };
  }

  async add(payload) {
    const rows = this.rows();
    const data = payload && Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
    const records = Array.isArray(data) ? data : [data || {}];
    records.forEach(record => rows.push({ ...record, _id: record._id || `mock-${this.name}-${rows.length + 1}` }));
    return { id: rows[rows.length - 1]._id, ids: records.map((_, i) => rows[rows.length - records.length + i]._id) };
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
    this.sort = null;
  }

  where(query) {
    this.query = query || {};
    return this;
  }

  limit(value) {
    this.max = Number(value);
    return this;
  }

  orderBy(field, direction) {
    this.sort = { field, direction };
    return this;
  }

  async get() {
    let rows = (this.db.seed[this.name] || [])
      .filter(item => Object.keys(this.query).every(key => item[key] === this.query[key]))
      .map(item => ({ ...item }));
    if (this.sort) {
      const factor = this.sort.direction === 'desc' ? -1 : 1;
      rows = rows.sort((a, b) => {
        const av = a[this.sort.field] || 0;
        const bv = b[this.sort.field] || 0;
        return av > bv ? factor : av < bv ? -factor : 0;
      });
    }
    if (Number.isFinite(this.max)) rows = rows.slice(0, this.max);
    return { data: rows };
  }
}

const db = new MemoryDB({
  regions: [
    { region_code: '110000', region_name: '北京市', short_name: '北京', enabled: true },
    { region_code: '440300', region_name: '深圳市', short_name: '深圳', enabled: true }
  ],
  lottery_rules: [],
  lottery_periods: [],
  lottery_results: [],
  query_logs: [],
  admin_audit_logs: []
});

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      getCloudInfo: () => ({ OPENID: 'local-openid' }),
      init: () => ({
        database: () => db,
        callFunction: async () => ({ result: { errcode: 'OK' } })
      })
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  const adminImportResults = require(path.resolve(__dirname, '../cloudfunctions/adminImportResults/index.js'));
  const queryLottery = require(path.resolve(__dirname, '../cloudfunctions/queryLottery/index.js'));

  const invoiceImport = await adminImportResults.main({
    task_token: process.env.INTERNAL_TASK_TOKEN,
    region_code: '110000',
    period: '2026-01',
    draw_mode: 'scheduled',
    period_meta: {
      period_name: '2026年第1期',
      invoice_date_from: '2026-01-01',
      invoice_date_to: '2026-01-31',
      draw_date: '2026-02-15'
    },
    winning_items: [{
      invoice_number: 'INV2026010001',
      invoice_date: '2026-01-08',
      invoice_amount: 88,
      prize_level: 'test',
      prize_amount: 300
    }]
  });
  assert.strictEqual(invoiceImport.errcode, 'OK');
  assert.strictEqual(invoiceImport.data.success, 1);

  const invoiceQuery = await queryLottery.main({
    region_code: '110000',
    period: '2026-01',
    invoice_number: 'INV2026010001'
  }, {});
  assert.strictEqual(invoiceQuery.errcode, 'MATCH_FOUND');
  assert.strictEqual(invoiceQuery.data.prize_amount, 300);

  const identityImport = await adminImportResults.main({
    task_token: process.env.INTERNAL_TASK_TOKEN,
    region_code: '440300',
    period: 'instant-2026-06-18',
    draw_mode: 'instant',
    period_meta: {
      period_name: '2026-06-18即时整理',
      invoice_date_from: '2026-06-18',
      invoice_date_to: '2026-06-18',
      draw_date: '2026-06-18'
    },
    winning_items: [{
      phone_prefix3: '138',
      phone_suffix4: '1234',
      name_initial: '张',
      prize_level: 'test',
      prize_amount: 100
    }]
  });
  assert.strictEqual(identityImport.errcode, 'OK');
  assert.strictEqual(identityImport.data.success, 1);

  const identityQuery = await queryLottery.main({
    region_code: '440300',
    period: 'instant-2026-06-18',
    phone_prefix3: '138',
    phone_suffix4: '1234',
    name_initial: '张'
  }, {});
  assert.strictEqual(identityQuery.errcode, 'MATCH_FOUND');
  assert.strictEqual(identityQuery.data.prize_amount, 100);

  const stored = db.seed.lottery_results.find(item => item.region_code === '440300');
  assert.ok(stored.identity_fragment_hash, 'identity imports should store only identity hash');
  assert.strictEqual(stored.invoice_number_hash, '', 'identity imports should not require invoice number hash');

  console.log('admin-import-results: 2 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
