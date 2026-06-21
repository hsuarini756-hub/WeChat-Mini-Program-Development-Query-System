const assert = require('assert');
const fs = require('fs');
const path = require('path');

const seedDir = path.resolve(__dirname, '../cloudfunctions/adminSeedDatabase/seeds');
const legacySingleFile = path.join(seedDir, 'additional_winning_items.seed.json');
const manifestFile = path.join(seedDir, 'additional_winning_manifest.seed.json');
const chunkDir = path.join(seedDir, 'additional_winning_chunks');

assert.strictEqual(fs.existsSync(legacySingleFile), false, 'cloud function package must not include the huge single additional winning seed file');
assert.ok(fs.existsSync(manifestFile), 'chunk manifest should exist');
assert.ok(fs.existsSync(chunkDir), 'chunk directory should exist');

const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
assert.strictEqual(manifest.total, 212107, 'manifest should preserve total additional winning count');
assert.ok(manifest.chunks.length > 100, 'real data should be split into many small chunks');

const firstChunk = path.join(chunkDir, manifest.chunks[0].file);
const firstChunkSize = fs.statSync(firstChunk).size;
assert.ok(firstChunkSize < 1024 * 1024, 'each chunk should stay below 1MB');

console.log('additional-seed-chunks: 1 passed, 0 failed');
