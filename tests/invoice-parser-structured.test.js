const assert = require('assert');
const { parseInvoice } = require('../utils/invoiceParser');

const jsonResult = parseInvoice(JSON.stringify({
  fpdm: '044002000000',
  fphm: '12345678',
  kprq: '20240115',
  je: '88.50',
  jym: '123456789012'
}));

assert.strictEqual(jsonResult.success, true);
assert.strictEqual(jsonResult.invoice.invoice_code, '044002000000');
assert.strictEqual(jsonResult.invoice.invoice_number, '12345678');
assert.strictEqual(jsonResult.invoice.invoice_date, '2024-01-15');
assert.strictEqual(jsonResult.invoice.invoice_amount, 88.5);
assert.strictEqual(jsonResult.invoice.check_code_last6, '789012');

const urlResult = parseInvoice('https://example.test/scan?fpdm=044002000000&fphm=87654321&kprq=20240201&je=19.90&jym=654321');
assert.strictEqual(urlResult.success, true);
assert.strictEqual(urlResult.invoice.invoice_code, '044002000000');
assert.strictEqual(urlResult.invoice.invoice_number, '87654321');
assert.strictEqual(urlResult.invoice.invoice_date, '2024-02-01');
assert.strictEqual(urlResult.invoice.invoice_amount, 19.9);
assert.strictEqual(urlResult.invoice.check_code_last6, '654321');

console.log('invoice-parser-structured: 1 passed, 0 failed');
