// common/run-log.js
// 自动任务运行日志写入器。
// 每条运行记录落到 auto_run_logs，便于 admin-auto-logs 页面回放。

const crypto = require("crypto");
const C = require("./collection-names");

/**
 * 写一条运行日志；调用方在出错路径也应调用，error 字段填入。
 * 推荐用法：try { ... } catch (e) { await logRun(..., { error: e.message, status: 'failed' }); throw e; }
 */
async function logRun(db, entry) {
  const e = Object.assign(
    {
      _id: "run_" + Date.now() + "_" + crypto.randomBytes(4).toString("hex"),
      created_at: new Date()
    },
    entry
  );
  try {
    await db.collection(C.AUTO_RUN_LOGS).add({ data: e });
  } catch (err) {
    // 日志写失败不能影响主流程；避免把业务 payload 打到控制台。
    console.error("[run-log] write failed", err && err.message);
  }
  return e;
}

module.exports = { logRun };
