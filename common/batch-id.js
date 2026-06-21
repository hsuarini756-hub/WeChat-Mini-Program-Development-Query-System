// common/batch-id.js
// auto_import_batches._id 生成器。
// 规则：batch_ + 14 位日期时间 + 6 位随机 hex，保证可排序、不会冲突。

const crypto = require("crypto");

function newBatchId() {
  const now = new Date();
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const stamp =
    now.getFullYear() +
    pad(now.getMonth() + 1) +
    pad(now.getDate()) +
    pad(now.getHours()) +
    pad(now.getMinutes()) +
    pad(now.getSeconds());
  const rand = crypto.randomBytes(3).toString("hex");
  return "batch_" + stamp + "_" + rand;
}

module.exports = { newBatchId };
