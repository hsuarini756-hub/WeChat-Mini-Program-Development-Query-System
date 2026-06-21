const assert = require('assert');
const path = require('path');
const Module = require('module');

process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';
process.env.ENABLE_DEMO_QUERY = 'true';

class MemoryDB {
  constructor(seed) {
    this.seed = seed || {};
  }

  collection(name) {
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

  async add(payload) {
    const list = this.db.seed[this.name] || (this.db.seed[this.name] = []);
    if (
      payload &&
      typeof payload === 'object' &&
      !Array.isArray(payload) &&
      Object.prototype.hasOwnProperty.call(payload, 'data') &&
      Object.keys(payload).length === 1
    ) {
      throw new Error('MemoryDB uses @cloudbase/node-sdk add(data) semantics, not add({ data })');
    }
    const data = payload;
    if (Array.isArray(data)) {
      data.forEach(item => list.push({ ...item, _id: item._id || `mock-${list.length + 1}` }));
      return { ids: data.map((_, index) => `mock-${list.length - data.length + index + 1}`) };
    }
    const id = `mock-${list.length + 1}`;
    list.push({ ...(data || {}), _id: id });
    return { id };
  }

  doc(id) {
    return {
      update: async (patch) => {
        const list = this.db.seed[this.name] || [];
        const index = list.findIndex(item => item._id === id);
        if (index >= 0) list[index] = { ...list[index], ...patch };
        return {};
      }
    };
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
  regions: [],
  lottery_rules: [],
  lottery_periods: [],
  lottery_results: [],
  query_logs: []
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
  const queryLottery = require(path.resolve(__dirname, '../cloudfunctions/queryLottery/index.js'));

  const withPeriod = await queryLottery.main({
    region_code: '440300',
    period: '2026-06',
    invoice_number: '202606180001'
  }, {});

  assert.strictEqual(withPeriod.errcode, 'MATCH_FOUND');
  assert.strictEqual(withPeriod.data.prize_amount, 500);

  const latestPeriod = await queryLottery.main({
    region_code: '440300',
    invoice_number: '202606180001'
  }, {});

  assert.strictEqual(latestPeriod.errcode, 'MATCH_FOUND');
  assert.strictEqual(latestPeriod.data.period, '2026-06');
  assert.strictEqual(latestPeriod.data.prize_amount, 500);

  console.log('query-lottery-demo: 2 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
