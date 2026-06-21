// common/response.js
// 统一云函数返回结构。所有云函数都应通过 ok()/fail() 返回。
//
//  成功：{ ok: true,  data: ... }
//  失败：{ ok: false, error: { code, message, details? } }

function ok(data) {
  return { ok: true, data: data || null };
}

function fail(code, message, details) {
  const err = { code, message };
  if (details !== undefined) err.details = details;
  return { ok: false, error: err };
}

// 错误码枚举
const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",            // 401 — 未登录或非管理员
  FORBIDDEN: "FORBIDDEN",                  // 403 — 无权限
  NOT_FOUND: "NOT_FOUND",                  // 404
  BAD_REQUEST: "BAD_REQUEST",              // 400 — 参数错
  CONFLICT: "CONFLICT",                    // 409 — 重复
  RATE_LIMITED: "RATE_LIMITED",            // 429
  SOURCE_DISABLED: "SOURCE_DISABLED",      // 来源已 disabled
  PARSE_FAILED: "PARSE_FAILED",            // 解析失败
  CONFIDENCE_TOO_LOW: "CONFIDENCE_TOO_LOW",// 置信度不足
  DUPLICATE_SNAPSHOT: "DUPLICATE_SNAPSHOT",// 重复 source_hash
  BATCH_LOCKED: "BATCH_LOCKED",            // 批次状态不允许该操作
  ROLLBACK_DENIED: "ROLLBACK_DENIED",      // 已超过回滚窗口
  INTERNAL: "INTERNAL"                     // 500
};

module.exports = { ok, fail, ErrorCode };
