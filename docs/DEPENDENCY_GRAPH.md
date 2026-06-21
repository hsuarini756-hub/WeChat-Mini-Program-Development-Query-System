# 模块依赖图（Dependency Graph）

本文档是 `README.md` 第 3 节的展开版，列出所有跨目录/跨文件的 require / import 关系，便于重构与排障。

## 1. 文件级依赖清单

> 通过 `grep -r "require(" --include="*.js"` 与 `grep -r "import" --include="*.js"` 从各 mini 工作区抽样得到。canonical 版本以 mini4 的 cloudfunctions 与 mini5 的 parsers 为准。

### 1.1 cloudfunctions/* 依赖 utils/

| 云函数 | 引用的 utils/ |
|---|---|
| login | cloudbase, errorCodes, logger |
| queryLottery | cloudbase, errorCodes, hash, mask, normalize, regionResolver, regionRuleLookup, invoiceParser, logger |
| parseInvoice | invoiceParser, normalize, mask, errorCodes |
| parseAttachment | httpClient, normalize |
| getRegions | cloudbase, errorCodes |
| getRegionDetail | cloudbase, errorCodes, regionResolver |
| getClaimGuide | cloudbase, errorCodes |
| getInvoiceHistory | cloudbase, errorCodes, mask |
| saveInvoiceHistory | cloudbase, errorCodes, hash, mask, normalize |
| deleteInvoiceHistory | cloudbase, errorCodes |
| adminLogin | adminAuth, errorCodes, logger |
| adminGetDashboard | cloudbase, adminAuth, errorCodes |
| adminCreatePeriod | cloudbase, adminAuth, errorCodes, normalize |
| adminImportResults | cloudbase, adminAuth, errorCodes, hash, mask |
| adminUpdateRegionRule | cloudbase, adminAuth, errorCodes |
| adminUpdateSource | cloudbase, adminAuth, errorCodes |
| adminReviewAutoBatch | cloudbase, adminAuth, errorCodes, mask |
| adminRejectAutoBatch | cloudbase, adminAuth, errorCodes |
| adminRetryParseSource | cloudbase, adminAuth, errorCodes, httpClient |
| detectRegion | regionResolver, normalize, errorCodes |
| detectNoticeType | normalize, errorCodes |
| fetchOfficialSource | httpClient, errorCodes, logger |
| parseNoticeContent | normalize, errorCodes |
| scheduledCheckSources | cloudbase, logger, errorCodes |
| sourceHealthCheck | cloudbase, logger, errorCodes |
| createAutoImportBatch | cloudbase, errorCodes, hash |
| autoMatchPendingInvoices | cloudbase, errorCodes, hash, mask |
| sendDrawNotifications | cloudbase, errorCodes |
| submitFeedback | cloudbase, errorCodes, mask |
| trackAdEvent | cloudbase, errorCodes |
| subscribeDrawNotice | cloudbase, errorCodes, hash |

### 1.2 cloudfunctions/parseNoticeContent 依赖 parsers/

| 入口 | 解析器 | 来源 |
|---|---|---|
| CSV 文件 | parsers/generic_csv.js | mini5 |
| Excel 文件 | parsers/generic_excel.js | mini5 |
| HTML 页面 | parsers/generic_html.js | mini5 |
| PDF 文件 | parsers/generic_pdf.js | mini5 |
| Word 文件 | parsers/generic_word.js | mini5 |
| 不支持格式 | parsers/manual_only.js | mini5 |
| 地区特殊 | parsers/custom_region_parser.js + parsers/regions/*.js | mini5 |

注册中心：`common/parser-registry.js`（按 file_extension → parser 路由）。

### 1.3 parsers/ 依赖 common/

| 解析器 | 引用的 common/ |
|---|---|
| generic_csv.js | collection-names, batch-id |
| generic_excel.js | collection-names, batch-id |
| generic_html.js | collection-names, batch-id |
| generic_pdf.js | collection-names, batch-id |
| generic_word.js | collection-names, batch-id |
| custom_region_parser.js | collection-names, parser-registry |
| regions/_example.js | collection-names, response |

### 1.4 admin/pages/* 调用云函数

```
admin/pages/admin-auto-batches/admin-auto-batches.js
  → wx.cloud.callFunction({ name: 'adminReviewAutoBatch' })
  → wx.cloud.callFunction({ name: 'adminRejectAutoBatch' })

admin/pages/admin-auto-logs/admin-auto-logs.js
  → wx.cloud.callFunction({ name: 'getInvoiceHistory' })  // 或自定义 queryLogs CF
  → wx.cloud.callFunction({ name: 'sourceHealthCheck' })

admin/pages/admin-sources/admin-sources.js
  → wx.cloud.callFunction({ name: 'adminUpdateSource' })
  → wx.cloud.callFunction({ name: 'fetchOfficialSource' })
```

## 2. 数据流（端到端）

### 2.1 用户查询中奖

```
[小程序首页] scanCode / 手动录入
   │ raw_qr_text / invoice_number+date+amount
   ▼
[CF parseInvoice] → utils/invoiceParser → utils/normalize
   │ 标准字段
   ▼
[CF detectRegion] → utils/regionResolver（计划单列市优先）
   │ region_code + confidence
   ▼
[小程序结果页] wx.cloud.callFunction({ name: 'queryLottery' })
   ▼
[CF queryLottery]
   1. regions 集合 → 检查 region.program_status
      ├ inactive  → return region_inactive
      ├ paused    → return region_paused
      └ monitoring → return region_monitoring
   2. active/manual_only：lottery_results 集合按 hash 匹配
      ├ 命中 + 来源 verified → return won (high confidence)
      ├ 命中但来源 auto_parsed_results → return source_pending_review
      ├ 部分字段命中 → return won (medium) 或 need_manual_confirm
      └ 未命中 → return not_won
   3. 期次状态检查
      ├ published + result_count=0 → return data_missing
      └ pending → return not_drawn
   ▼
[小程序结果页] 渲染 + 免责声明
```

### 2.2 自动开奖采集

```
[CF scheduledCheckSources] (cron 每 N 小时)
   │ 遍历 config/sources.yaml 中 active 的官方源
   ▼
[CF fetchOfficialSource] → utils/httpClient（超时 8s、白名单）
   │ HTML/JSON 原文
   ▼
[CF detectNoticeType] → utils/normalize
   │ notice_type: lottery_announcement | period_update | other
   ▼
[CF parseNoticeContent]
   │ 按扩展名/类型路由到 parsers/*
   │ parsers → common/batch-id → common/collection-names
   ▼
写入临时批次: auto_import_batches (status=pending_review)
   ▼
[admin/pages/admin-auto-batches] 管理员审核
   │
   ├ [CF adminReviewAutoBatch] → 写入 lottery_results (status=verified)
   │  触发 [CF autoMatchPendingInvoices] → 给已订阅用户发通知
   └ [CF adminRejectAutoBatch] → 批次 rejected，不污染正式数据
```

## 3. 重叠模块合并建议

| 重叠文件 | 推荐保留 | 推荐删除 | 理由 |
|---|---|---|---|
| utils/hash.js vs common/hash.js | utils/hash.js（mini4 出，覆盖所有 CF） | common/hash.js | mini4 是所有 31 个 CF 的依赖，迁移成本最低 |
| utils/mask.js vs common/redact.js | utils/mask.js | common/redact.js | 同上 |
| utils/httpClient.js vs common/http-fetch.js | utils/httpClient.js | common/http-fetch.js | mini4 在 fetchOfficialSource/adminRetryParseSource 中已使用 |
| cloudfunctions/adminCreatePeriod vs createAutoImportBatch | 都保留 | — | 职责不同：前者手工建期次，后者从自动批次衍生期次 |

合并动作（如需执行）：删除 `common/{hash,redact,http-fetch}.js`，修改所有 parser 中的 require 路径指向 `utils/` 对应文件。

## 4. 部署拓扑

```
微信云开发环境（一个 env）
├── 数据库（collections）
│   ├── regions, lottery_rules, lottery_periods, lottery_results
│   ├── invoice_histories, query_logs, ad_events, feedback
│   ├── official_sources, source_snapshots
│   ├── auto_import_batches, auto_parsed_results
│   ├── admin_users, admin_permissions, admin_audit_logs
│   └── import_snapshots
├── 云函数（cloudfunctions/，31 个）
│   └── 部署顺序建议：utils → login → getRegions → ...
├── 静态托管（miniprogram/ 前端代码，**待开发**）
└── 定时触发器
    └── scheduledCheckSources: "0 */6 * * *"（每 6 小时）
```

## 5. 演进路线

- **MVP**：人工录入 + 人工导入开奖数据 + queryLottery + 历史记录 + 删除
- **P1**：扫码优化 + 后台管理页 + 用户反馈 + 订阅消息
- **P2**：HTML/Excel/CSV 公告自动解析 + 半自动审核批次
- **P3**：PDF/Word/OCR + 地区自定义解析器
- **P4**：微信流量主广告 + 数据看板 + 留存优化

详细对应 `../有奖发票小程序开发指南.txt` 第九章「MVP 范围、阶段边界与上线节奏补充」。