const assert = require('assert');
const path = require('path');
const Module = require('module');

process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || 'test-secret-for-local-smoke-only';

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

  async add(payload) {
    const list = this.db.seed[this.name] || (this.db.seed[this.name] = []);
    const data = payload && payload.data && Object.keys(payload).length === 1 ? payload.data : payload;
    const records = Array.isArray(data) ? data : [data || {}];
    records.forEach(record => {
      const id = record._id || `mock-${this.name}-${list.length + 1}`;
      list.push({ ...record, _id: id });
    });
    return {
      id: list[list.length - 1]._id,
      ids: records.map((_, index) => list[list.length - records.length + index]._id)
    };
  }

  doc(id) {
    const list = this.db.seed[this.name] || (this.db.seed[this.name] = []);
    return {
      get: async () => ({ data: list.filter(item => item._id === id) }),
      update: async (patch) => {
        const index = list.findIndex(item => item._id === id);
        if (index >= 0) list[index] = { ...list[index], ...patch };
        return { updated: index >= 0 ? 1 : 0 };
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

    if (this.offset) rows = rows.slice(this.offset);
    if (Number.isFinite(this.max)) rows = rows.slice(0, this.max);
    return { data: rows };
  }
}

const db = new MemoryDB({
  user_prize_records: [],
  profit_ledger_records: []
});

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@cloudbase/node-sdk') {
    return {
      SYMBOL_CURRENT_ENV: 'mock',
      getCloudInfo: () => ({ OPENID: 'openid-user-records' }),
      init: () => ({ database: () => db })
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

(async () => {
  const savePrizeRecord = require(path.resolve(__dirname, '../cloudfunctions/savePrizeRecord/index.js'));
  const getUserPrizeStats = require(path.resolve(__dirname, '../cloudfunctions/getUserPrizeStats/index.js'));
  const deletePrizeRecord = require(path.resolve(__dirname, '../cloudfunctions/deletePrizeRecord/index.js'));
  const saveProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/saveProfitLedger/index.js'));
  const getProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/getProfitLedger/index.js'));
  const deleteProfitLedger = require(path.resolve(__dirname, '../cloudfunctions/deleteProfitLedger/index.js'));

  const prize = await savePrizeRecord.main({
    region_code: '440000',
    region_name: '广东省',
    period: 'gd-2022-07-08',
    invoice_number: '95581455',
    prize_level: '一等奖',
    prize_amount: 100000,
    prize_date: '2026-06-18'
  }, {});
  assert.strictEqual(prize.errcode, 'OK');
  assert.ok(prize.data.id);

  const stats = await getUserPrizeStats.main({ pageSize: 10 }, {});
  assert.strictEqual(stats.errcode, 'OK');
  assert.strictEqual(stats.data.total_prize_amount, 100000);
  assert.strictEqual(stats.data.record_count, 1);
  assert.strictEqual(stats.data.region_totals[0].region_code, '440000');
  assert.strictEqual(stats.data.records[0].id, prize.data.id);

  const ledger = await saveProfitLedger.main({
    record_date: '2026-06-18',
    expense_amount: 300,
    prize_amount: 500,
    ticket_count: 3,
    region_code: '440000',
    region_name: '广东省',
    note: '测试利润'
  }, {});
  assert.strictEqual(ledger.errcode, 'OK');
  assert.strictEqual(ledger.data.profit_amount, 200);

  const ledgerStats = await getProfitLedger.main({ pageSize: 10 }, {});
  assert.strictEqual(ledgerStats.errcode, 'OK');
  assert.strictEqual(ledgerStats.data.summary.expense_amount, 300);
  assert.strictEqual(ledgerStats.data.summary.prize_amount, 500);
  assert.strictEqual(ledgerStats.data.summary.profit_amount, 200);
  assert.strictEqual(ledgerStats.data.records[0].id, ledger.data.id);

  const deletePrize = await deletePrizeRecord.main({ id: prize.data.id }, {});
  assert.strictEqual(deletePrize.errcode, 'OK');
  const emptyStats = await getUserPrizeStats.main({ pageSize: 10 }, {});
  assert.strictEqual(emptyStats.data.record_count, 0);

  const deleteLedger = await deleteProfitLedger.main({ id: ledger.data.id }, {});
  assert.strictEqual(deleteLedger.errcode, 'OK');
  const emptyLedger = await getProfitLedger.main({ pageSize: 10 }, {});
  assert.strictEqual(emptyLedger.data.summary.record_count, 0);

  console.log('user-records: 1 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
