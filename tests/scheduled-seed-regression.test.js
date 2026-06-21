const assert = require('assert');
const fs = require('fs');
const path = require('path');

const projectRoot = path.resolve(__dirname, '..');
const { SCHEDULED_FALLBACK, LOCAL_PERIODS_BY_REGION } = require(path.join(projectRoot, 'pages/index/scheduledData.generated.js'));
const report = require(path.join(projectRoot, 'seeds/scheduled_import_report.json'));

const allPeriods = Object.values(LOCAL_PERIODS_BY_REGION).flat();

function periods(code) {
  return LOCAL_PERIODS_BY_REGION[code] || [];
}

function period(code, id) {
  return periods(code).find(item => item.period === id);
}

function assertAllInvoice(code) {
  const list = periods(code);
  assert.ok(list.length > 0, `expected periods for ${code}`);
  list.forEach(item => {
    assert.strictEqual(item.query_method, 'invoice', `${code}/${item.period} should use invoice query`);
    assert.strictEqual(item.requires_phone_fragment, false, `${code}/${item.period} should not ask for phone fragment`);
    assert.strictEqual(item.requires_name_initial, false, `${code}/${item.period} should not ask for name initial`);
  });
}

function assertIdentity(item, options = {}) {
  assert.ok(item, 'expected identity period to exist');
  assert.strictEqual(item.query_method, 'identity', `${item.period} should use identity query`);
  assert.strictEqual(item.requires_phone_fragment, true, `${item.period} should ask for phone fragment`);
  assert.strictEqual(item.requires_name_initial, options.name !== false, `${item.period} name requirement mismatch`);
}

function uniqueCodes(rows) {
  return [...new Set((rows || []).map(item => item.region_code))].sort();
}

(async () => {
  assert.strictEqual(report.summary.records, 4515428, 'scheduled import should keep all parsed winning rows');
  assert.strictEqual(report.summary.identity_records, 1033779, 'scheduled import should keep identity-query rows');
  assert.strictEqual(report.summary.periods, 139, 'scheduled import should expose all parsed and pending periods');
  assert.strictEqual(report.summary.shard_docs, 88306, 'scheduled import should keep the current shard count');

  assert.strictEqual(allPeriods.length, 139, 'local period fallback should mirror scheduled period seed');
  assert.strictEqual(SCHEDULED_FALLBACK.total_count, 31, 'homepage scheduled block should cover the 31 cities with organized data/progress');
  assert.strictEqual(SCHEDULED_FALLBACK.drawn_count, 31, 'drawn homepage block should include one latest drawn row per organized city');
  assert.strictEqual(SCHEDULED_FALLBACK.remaining_period_count, 21, 'upcoming homepage block should use the progress overview pending periods');
  assert.strictEqual(SCHEDULED_FALLBACK.drawn_period_count, 118, 'drawn period count should exclude pending periods');

  [
    '140100', '150100', '210100', '320100', '321100', '321300', '330500', '330600',
    '330800', '340100', '340300', '341000', '341300', '350100', '350200', '350500',
    '360700', '370100', '370200', '371100', '410100', '410200', '420100', '430300',
    '440700', '441900', '450100', '460100', '500000', '610400', '640100'
  ].forEach(code => {
    assert.ok(uniqueCodes(SCHEDULED_FALLBACK.drawn).includes(code), `drawn block should include ${code}`);
  });

  [
    '140100', '320100', '330500', '330600', '330800', '350200',
    '370100', '371100', '410100', '420100', '441900', '450100'
  ].forEach(code => {
    assert.ok(uniqueCodes(SCHEDULED_FALLBACK.upcoming).includes(code), `upcoming block should include ${code}`);
  });

  // Phone-fragment + name-initial cities.
  periods('410100').forEach(assertIdentity); // Zhengzhou: 5 imported periods + next pending period.
  periods('210100').forEach(assertIdentity); // Shenyang.
  periods('440700').forEach(assertIdentity); // Jiangmen.
  periods('321100').forEach(assertIdentity); // Zhenjiang.

  // Huzhou week 17/18 and pending week 19-22 include phone fragments.
  ['huzhou-2026-week17-specialprize-promo', 'huzhou-2026-week17-week',
   'huzhou-2026-week18-specialprize-promo', 'huzhou-2026-week18-week',
   'huzhou-2026-week19', 'huzhou-2026-week20', 'huzhou-2026-week21', 'huzhou-2026-week22']
    .forEach(id => assertIdentity(period('330500', id)));
  // Huzhou week 16 source files contain name + ID + invoice number, but no phone column,
  // so they must remain invoice-query instead of presenting an impossible phone query.
  ['huzhou-2026-week16-specialprize-promo', 'huzhou-2026-week16-week'].forEach(id => {
    const item = period('330500', id);
    assert.ok(item, `${id} should exist`);
    assert.strictEqual(item.query_method, 'invoice', `${id} should remain invoice query because source has no phone`);
  });

  // Qingdao has masked contact numbers but no name column, so phone fragment only.
  periods('370200').forEach(item => assertIdentity(item, { name: false }));

  // Xiangtan and Quzhou are mixed by period according to the actual columns.
  assertIdentity(period('430300', 'xiangtan-2026-issue02'));
  assert.strictEqual(period('430300', 'xiangtan-doc-xlsx').query_method, 'invoice');
  assertIdentity(period('330800', 'quzhou-20260608'));
  periods('330800')
    .filter(item => item.period !== 'quzhou-20260608')
    .forEach(item => assert.strictEqual(item.query_method, 'invoice', `${item.period} should stay invoice query`));

  // Name-only public lists remain invoice query because they cannot support phone fragment matching.
  ['370100', '330600', '500000'].forEach(assertAllInvoice);

  // Explicit invoice-only cities from the import requirement.
  [
    '140100', '450100', '320100', '360700', '350100', '150100', '441900', '610400',
    '460100', '410200', '321300', '350200', '340300', '640100', '341000', '341300'
  ].forEach(assertAllInvoice);

  const cloudChunkDir = path.join(projectRoot, 'cloudfunctions/adminSeedDatabase/seeds/scheduled_result_shard_chunks');
  assert.strictEqual(fs.existsSync(cloudChunkDir), false, 'large shard chunks should not be bundled in the cloudfunction package');

  const indexJs = fs.readFileSync(path.join(projectRoot, 'pages/index/index.js'), 'utf8');
  const indexWxml = fs.readFileSync(path.join(projectRoot, 'pages/index/index.wxml'), 'utf8');
  assert.ok(indexJs.includes('function buildScheduledGroups'), 'homepage should group scheduled cities by province');
  assert.ok(indexJs.includes('toggleScheduledGroup'), 'homepage should allow province scheduled groups to collapse');
  assert.ok(indexJs.includes('scheduledGroupCollapse'), 'homepage should keep collapse state for scheduled tabs');
  assert.ok(indexJs.includes('remaining_text'), 'homepage should compute remaining-period badges');
  assert.ok(indexWxml.includes('scheduled-group'), 'homepage WXML should render grouped scheduled city cards');
  assert.ok(indexWxml.includes('toggleScheduledGroup'), 'homepage WXML should bind province group collapse toggles');
  assert.ok(indexWxml.includes('group.expanded'), 'homepage WXML should hide city rows when a province group is collapsed');
  assert.ok(indexWxml.includes('scheduled-remaining-badge'), 'homepage WXML should render remaining-period badges');

  console.log('scheduled-seed-regression: 1 passed, 0 failed');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
