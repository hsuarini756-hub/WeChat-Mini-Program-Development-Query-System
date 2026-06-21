const assert = require('assert');
const fs = require('fs');
const path = require('path');

const WORKSPACE = path.resolve(__dirname, '..');
const periods = readJson('seeds/lottery_periods.seed.json');
const winners = readJson('seeds/public_winning_items.seed.json');

assert.ok(periods.length >= 4, 'public seed should contain Guangdong periods and at least one Shanghai period');
assert.strictEqual(winners.length, 313, 'public seed should contain 313 real public winning items');
assert.strictEqual(winners.filter(item => item.region_code === '440000').length, 213, 'Guangdong public seed should contain 213 winning items');
assert.strictEqual(winners.filter(item => item.region_code === '310000').length, 100, 'Shanghai public seed should contain 100 conservative sample items');
assert.ok(winners.find(item => item.period === 'gd-2022-07-08' && item.invoice_number === '95581455' && item.prize_amount === 100000), 'known first-prize invoice should exist');
assert.ok(winners.find(item => item.period === 'sh-2020-06-05' && item.invoice_number === '79300534'), 'known Shanghai public invoice should exist');
assert.ok(winners.find(item => item.non_cash_prize && item.prize_amount === 0), 'non-cash special prizes should be retained without fake cash amount');

console.log('public-seeds: 1 passed, 0 failed');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(WORKSPACE, file), 'utf8'));
}
