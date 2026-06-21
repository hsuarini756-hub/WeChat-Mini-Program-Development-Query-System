const assert = require('assert');
const fs = require('fs');
const path = require('path');

const indexJs = fs.readFileSync(path.resolve(__dirname, '../pages/index/index.js'), 'utf8');

assert.ok(indexJs.includes('function appendInvoiceNumber'), 'index page should keep a dedicated append helper');
assert.ok(/return `\$\{current\}\\n\$\{next\}`;/.test(indexJs), 'scan helper should append later scans on a new line');
assert.ok(/const mergedInvoiceNumber = appendInvoiceNumber\(this\.data\.form\.invoice_number, invoiceNumber\);/.test(indexJs), 'fillInvoice should merge scanned invoice number with existing textarea value');
assert.ok(/invoice_number: mergedInvoiceNumber/.test(indexJs), 'fillInvoice should write merged invoice numbers, not overwrite with latest scan only');

console.log('scan-append-static: 1 passed, 0 failed');
