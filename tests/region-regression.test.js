const assert = require('assert');
const path = require('path');
const Module = require('module');
const { PILOT_REGION_CODES } = require(path.resolve(__dirname, '../utils/pilotRegions.js'));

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

  async get() {
    return new MemoryQuery(this.db, this.name).get();
  }

  async add(payload) {
    const list = this.db.seed[this.name] || (this.db.seed[this.name] = []);
    const record = payload && payload.data ? payload.data : payload;
    list.push({ ...(record || {}), _id: `mock-${this.name}-${list.length + 1}` });
    return { id: list[list.length - 1]._id };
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

    if (Number.isFinite(this.max)) rows = rows.slice(0, this.max);
    return { data: rows };
  }
}

function matchesQuery(item, query) {
  return Object.keys(query || {}).every(key => item[key] === query[key]);
}

const db = new MemoryDB({
  regions: [],
  lottery_rules: [],
  lottery_periods: []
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
  const getRegions = require(path.resolve(__dirname, '../cloudfunctions/getRegions/index.js'));
  const getRegionDetail = require(path.resolve(__dirname, '../cloudfunctions/getRegionDetail/index.js'));
  const getScheduledCities = require(path.resolve(__dirname, '../cloudfunctions/getScheduledCities/index.js'));

  const regionsResult = await getRegions.main({});
  assert.strictEqual(regionsResult.errcode, 'OK');
  assert.ok(regionsResult.data.list.length > 10, 'empty DB fallback should show many collected regions, not only Shenzhen');
  assert.strictEqual(regionsResult.data.list.length, PILOT_REGION_CODES.length, 'fallback region list should contain exactly the current pilot city list');
  ['110000', '130100', '321100', '321300', '340300', '341300', '371100', '440100', '441900', '440700', '650100'].forEach(code => {
    assert.ok(regionsResult.data.list.some(item => item.region_code === code), `pilot list should include ${code}`);
  });
  assert.ok(!regionsResult.data.list.some(item => item.region_code === '330100'), 'pilot list should not include non-listed Hangzhou');
  const shenzhen = regionsResult.data.list.find(item => item.region_code === '440300');
  assert.ok(shenzhen, 'fallback region list should include Shenzhen');
  assert.strictEqual(shenzhen.draw_mode, 'instant', 'Shenzhen fallback should be instant, not scheduled');
  assert.strictEqual(shenzhen.can_query, false, 'fallback regions should not pretend real results are queryable');

  const ruleResult = await getRegionDetail.main({ region_code: '110000' });
  assert.strictEqual(ruleResult.errcode, 'OK');
  assert.ok(ruleResult.data.rule, 'region rule page should have non-empty fallback rule details');
  assert.strictEqual(ruleResult.data.program_status, 'active');
  assert.ok(ruleResult.data.rule.rule_summary.includes('北京市'), 'fallback rule summary should be city-specific');

  db.seed.lottery_rules.push({
    region_code: '440300',
    region_name: '深圳市',
    program_status: 'manual_only',
    draw_mode: 'scheduled',
    enabled: true
  });
  db.seed.lottery_periods.push({
    region_code: '440300',
    period: '2026-06',
    period_name: 'old demo period',
    draw_date: '2026-06-18',
    status: 'imported',
    result_count: 1
  });

  const staleOnly = await getScheduledCities.main({ limit: 10 });
  assert.strictEqual(staleOnly.errcode, 'OK');
  assert.strictEqual(staleOnly.data.upcoming.length + staleOnly.data.drawn.length, 0, 'stale Shenzhen scheduled demo data must not enter scheduled city block');

  db.seed.regions.push({ region_code: '110000', region_name: '北京市', short_name: '北京', enabled: true });
  db.seed.lottery_rules.push({
    region_code: '110000',
    region_name: '北京市',
    program_status: 'manual_only',
    draw_mode: 'scheduled',
    enabled: true
  });
  db.seed.lottery_periods.push({
    region_code: '110000',
    period: '2999-01',
    period_name: '2999年第1期',
    invoice_date_from: '2999-01-01',
    invoice_date_to: '2999-01-31',
    draw_date: '2999-02-15',
    status: 'pending',
    result_count: 0
  });

  const realScheduled = await getScheduledCities.main({ limit: 10 });
  assert.strictEqual(realScheduled.errcode, 'OK');
  assert.ok(realScheduled.data.upcoming.some(item => item.region_code === '110000'), 'real scheduled region with period should appear');
  assert.ok(!realScheduled.data.upcoming.concat(realScheduled.data.drawn).some(item => item.region_code === '440300'), 'Shenzhen should still be excluded from scheduled block');

  db.seed.regions.push({ region_code: '440000', region_name: '广东省', short_name: '广东', enabled: true });
  db.seed.lottery_rules.push({
    region_code: '440000',
    region_name: '广东省',
    program_status: 'active',
    draw_mode: 'hybrid',
    enabled: true
  });
  db.seed.lottery_periods.push({
    region_code: '440000',
    period: 'gd-parent',
    period_name: '广东省父级期次',
    invoice_date_from: '2026-01-01',
    invoice_date_to: '2026-01-31',
    draw_date: '2026-02-15',
    status: 'imported',
    result_count: 1
  });
  const inheritedScheduled = await getScheduledCities.main({ limit: 30 });
  assert.strictEqual(inheritedScheduled.errcode, 'OK');
  const inheritedCodes = inheritedScheduled.data.drawn.map(item => item.region_code);
  ['440100', '441900', '440700'].forEach(code => {
    assert.ok(inheritedCodes.includes(code), `Guangdong parent period should appear for child city ${code}`);
  });
  assert.ok(!inheritedCodes.includes('440300'), 'Guangdong parent period should not make Shenzhen scheduled');

  console.log('region-regression: 5 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
