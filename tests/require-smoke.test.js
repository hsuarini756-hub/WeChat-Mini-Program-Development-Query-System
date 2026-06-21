// tests/require-smoke.test.js
// 用 require 校验所有云函数/解析器/共享模块语法正确。
// 不能跑业务逻辑（依赖 wx-server-sdk / 微信云开发），但能保证 import 链可解析。

const fs = require("fs");
const path = require("path");
process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || "test-secret-for-local-smoke-only";
process.env.ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || "test-admin-token-secret-only";
process.env.INTERNAL_TASK_TOKEN = process.env.INTERNAL_TASK_TOKEN || "test-internal-task-token-only";

// 给 cloud functions 提供 wx-server-sdk mock
const Module = require("module");
const origResolve = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...rest) {
  if (req === "wx-server-sdk") {
    return path.resolve(__dirname, "mocks/wx-server-sdk.js");
  }
  return origResolve.call(this, req, parent, ...rest);
};

// 在 require 之前先写 mock
const MOCK_DIR = path.resolve(__dirname, "mocks");
if (!fs.existsSync(MOCK_DIR)) fs.mkdirSync(MOCK_DIR, { recursive: true });
fs.writeFileSync(
  path.join(MOCK_DIR, "wx-server-sdk.js"),
  `
class FakeDB {
  constructor() { this._cmd = new Proxy({}, { get: (_, k) => ({}) }); }
  get cmd() { return this._cmd; }
  collection() {
    return {
      where: () => ({ limit: () => ({ get: async () => ({ data: [] }) }), get: async () => ({ data: [] }) }),
      doc: () => ({ get: async () => ({ data: null }), update: async () => ({ }), add: async () => ({ }), remove: async () => ({ }), set: async () => ({ }) }),
      add: async () => ({ }),
      limit: () => ({ get: async () => ({ data: [] }) }),
      get: async () => ({ data: [] })
    };
  }
}
module.exports = {
  init: () => {},
  DYNAMIC_CURRENT_ENV: "mock",
  database: () => new FakeDB(),
  callFunction: async () => ({ result: { ok: false, error: { code: "MOCK", message: "noop" } } })
};
`
);

const WORKSPACE = path.resolve(__dirname, "..");
const TARGETS = [
  "common/collection-names",
  "common/response",
  "common/hash",
  "common/redact",
  "common/batch-id",
  "common/http-fetch",
  "common/run-log",
  "common/parser-registry",
  "common/prize-level",
  "db/init",
  "parsers/generic_html",
  "parsers/generic_pdf",
  "parsers/generic_excel",
  "parsers/generic_csv",
  "parsers/generic_word",
  "parsers/custom_region_parser",
  "parsers/manual_only",
  "parsers/regions/_example",
  "cloudfunctions/scheduledCheckSources/index",
  "cloudfunctions/fetchOfficialSource/index",
  "cloudfunctions/detectNoticeType/index",
  "cloudfunctions/parseNoticeContent/index",
  "cloudfunctions/adminListSources/index",
  "cloudfunctions/adminUpdateSource/index",
  "cloudfunctions/adminDeleteSource/index",
  "cloudfunctions/adminListBatches/index",
  "cloudfunctions/adminCountBatches/index",
  "cloudfunctions/adminGetBatch/index",
  "cloudfunctions/adminListRunLogs/index",
  "cloudfunctions/sourceHealthCheck/index",
  "cloudfunctions/adminReviewAutoBatch/index",
  "cloudfunctions/autoMatchPendingInvoices/index",
  "cloudfunctions/savePrizeRecord/index",
  "cloudfunctions/getUserPrizeStats/index",
  "cloudfunctions/deletePrizeRecord/index",
  "cloudfunctions/saveProfitLedger/index",
  "cloudfunctions/getProfitLedger/index",
  "cloudfunctions/deleteProfitLedger/index",
  "cloudfunctions/adminSeedDatabase/index",
  "cloudfunctions/adminHealthCheck/index",
  "cloudfunctions/getRegionDetail/index",
  "cloudfunctions/getRegionPeriods/index",
  "cloudfunctions/getScheduledCities/index",
  "cloudfunctions/queryLottery/index"
];

let pass = 0,
  fail = 0;
for (const t of TARGETS) {
  const abs = path.join(WORKSPACE, t);
  try {
    require(abs);
    console.log("  ✓ " + t);
    pass++;
  } catch (e) {
    console.log("  ✗ " + t + "  →  " + e.message);
    fail++;
  }
}

console.log("--------------------------------------");
console.log("require-smoke: " + pass + " passed, " + fail + " failed");
if (fail > 0) process.exit(1);
console.log("ALL GREEN ✓");
