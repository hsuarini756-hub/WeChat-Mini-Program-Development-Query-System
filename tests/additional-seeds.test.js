const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WORKSPACE = path.resolve(__dirname, '..');
const items = expandAdditionalItems(readJson('seeds/additional_winning_items.seed.json'));
const periods = readJson('seeds/additional_periods.seed.json');
const rules = readJson('seeds/lottery_rules.seed.json');

assert.strictEqual(items.length, 212107, 'additional real winning items should be fully generated');
assert.strictEqual(periods.length, 11, 'additional periods should include 11 imported periods');
assert.strictEqual(rules.filter(item => item.program_status === 'active').length, 51, '50 cities plus Guangdong parent rule should be active');

assertSample('26157000000058486304', '150100', 'hohhot-2026-issue2', 800);
assertSample('26942000000218739346', '350200', 'xiamen-2026-issue1', 200);
assertSample('26447000000524617080', '441900', 'dongguan-2026-03', 700);
assertSample('26142000000446043436', '140100', 'taiyuan-2026-issue4', 100000);
assertSample('26357000000106747486', '350100', 'fuzhou-2026-issue1', 300);
assertSample('26332000001260372871', '330800', 'quzhou-2026-issue1', 20000);
assertSample('26452000000361100191', '450100', 'nanning-2026-issue5', 800);

console.log('additional-seeds: 1 passed, 0 failed');

function assertSample(invoiceNumber, regionCode, period, amount) {
  const item = items.find(x => x.invoice_number === invoiceNumber);
  assert.ok(item, `missing invoice ${invoiceNumber}`);
  assert.strictEqual(item.region_code, regionCode);
  assert.strictEqual(item.period, period);
  assert.strictEqual(item.prize_amount, amount);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(WORKSPACE, file), 'utf8'));
}

function expandAdditionalItems(items) {
  return items.map(item => Array.isArray(item)
    ? {
        region_code: item[0],
        region_name: item[1],
        period: item[2],
        invoice_number: item[3],
        prize_level: item[4],
        prize_amount: item[5],
        non_cash_prize: item[6],
        draw_mode: item[7],
        published_source: item[8],
        import_batch_id: item[9]
      }
    : item);
}
