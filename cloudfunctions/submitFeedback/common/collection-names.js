// common/collection-names.js
// 中央化所有集合名常量，避免拼写不一致。
// 任何新云函数都应从这里 import。

module.exports = {
  // 用户/发票侧
  USERS: "users",
  INVOICE_HISTORIES: "invoice_histories",
  LOTTERY_PERIODS: "lottery_periods",
  LOTTERY_RESULTS: "lottery_results",

  // 自动化体系（§五）
  OFFICIAL_SOURCES: "official_sources",
  SOURCE_SNAPSHOTS: "source_snapshots",
  AUTO_IMPORT_BATCHES: "auto_import_batches",
  AUTO_PARSED_RESULTS: "auto_parsed_results",

  // 运维
  ADMIN_AUDIT_LOGS: "admin_audit_logs",
  ADMIN_NOTIFICATIONS: "admin_notifications",
  AUTO_RUN_LOGS: "auto_run_logs", // 自动任务运行日志

  // 业务
  REGIONS: "regions",
  LOTTERY_RULES: "lottery_rules",
  AD_EVENTS: "ad_events"
};
