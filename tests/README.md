# Smoke Tests

## Usage

```bash
# 1) Project structure and packaging smoke
node tests/project-smoke.test.js

# 2) Parsers + shared modules (no WeChat dependency)
node tests/parser-smoke.test.js

# 3) Demo query path
node tests/query-lottery-demo.test.js

# 4) Seed import + CloudBase add compatibility
node tests/admin-seed-cloudbase-compat.test.js

# 5) Cloud function require chain
node tests/require-smoke.test.js

# 6) Security and review-risk smoke
node tests/security-smoke.test.js
```

## Covered

### `project-smoke.test.js` (Project structure)
- JSON parse check
- Every app page has `.js/.json/.wxml/.wxss`
- Basic WXML tag balance
- No UTF-8 BOM
- Cloud functions using CloudBase declare `@cloudbase/node-sdk`
- Cloud functions do not require project-root shared modules

### `parser-smoke.test.js` (Unit tests)
- `batch-id` — format & uniqueness
- `response` — ok/fail wrappers
- `hash` — stability, case sensitivity, hex length
- `redact` — phone/invoice masking
- `prize-level` — Chinese prize name normalization
- `parser-registry` — 5 generic parsers + custom + manual
- `generic_html` — table extraction, period/date detection
- `generic_csv` — header detection + amount parsing
- `generic_pdf` — graceful failure when pdf-parse missing
- `generic_excel` — graceful failure when xlsx missing
- `manual_only` — passthrough
- `custom_region_parser` — fallback to html

### `require-smoke.test.js` (Syntax + import chain)
- All `common/*` modules
- All `parsers/*` modules
- Registered cloud function `index.js` files

### `query-lottery-demo.test.js` (Demo query)
- `queryLottery` returns `MATCH_FOUND` for Shenzhen demo invoice `202606180001`
- Default latest period lookup returns the same 500 yuan demo hit

### `admin-seed-cloudbase-compat.test.js` (Seed + CloudBase)
- Simulates old nested `{ data: ... }` records left by earlier deployments
- Runs `adminSeedDatabase`
- Verifies top-level `region_code` data is created
- Verifies `queryLottery` can query the imported Shenzhen demo result

## What's NOT covered (requires real WeChat CloudBase)
- HTTP fetch against real `source_url` → needs outbound network
- Real remote DB permissions and indexes → needs deployed CloudBase env
- WeChat scheduled trigger firing → needs deployed cloud function
- Subscribed message delivery → needs `wx.requestSubscribeMessage`

## Deploy-time checks
- Install optional parser deps in cloudfunction dir: `pdf-parse`, `mammoth`, `xlsx`
- Set environment variable `INVOICE_HASH_SECRET` on cloud functions
- Grant DB collection read/write perms in WeChat CloudBase console
