# 第五板块 自动化/半自动化更新体系

工作区根目录：`C:/Users/21402/AppData/Local/hermes/kanban/workspaces/t_32afe0a7/`

> 一句话定位：让官方公告（市/省/国税总局）一发布，系统就自动抓取 + 识别 + 解析，先进"待审核批次"，
> 管理员在后台审过后再写入 `lottery_results` 并匹配用户发票；任何阶段都能回滚，全程留痕。

## 目录速览

```
t_32afe0a7/
├── docs/tables/                       # 4 张表 JSON Schema
│   ├── 01-official_sources.md         #   官方来源配置
│   ├── 02-source_snapshots.md         #   抓取原始快照（含 source_hash 去重）
│   ├── 03-auto_import_batches.md      #   待审核批次
│   └── 04-auto_parsed_results.md      #   解析后的明细
├── common/                            # 9 个共享模块
│   ├── collection-names.js
│   ├── response.js
│   ├── hash.js
│   ├── redact.js
│   ├── batch-id.js
│   ├── http-fetch.js
│   ├── run-log.js
│   ├── parser-registry.js
│   └── prize-level.js
├── parsers/                           # 7 个解析器 + 地区定制目录
│   ├── generic_html.js                #   HTML 表格公告
│   ├── generic_pdf.js                 #   PDF 公告（pdf-parse）
│   ├── generic_excel.js               #   Excel 公告（xlsx）
│   ├── generic_csv.js                 #   CSV 公告
│   ├── generic_word.js                #   Word 公告（mammoth）
│   ├── custom_region_parser.js        #   地区定制分发器
│   ├── manual_only.js                 #   占位：不解析，只入快照
│   └── regions/                       #   各省/市定制解析器（按需）
├── cloudfunctions/                    # 6 个云函数
│   ├── scheduledCheckSources/         #   定时巡检（云函数定时触发器）
│   ├── fetchOfficialSource/           #   抓取 + 串联 detect/parse
│   ├── detectNoticeType/              #   公告类型识别
│   ├── parseNoticeContent/            #   内容解析 + 落 auto_parsed_results
│   ├── adminReviewAutoBatch/          #   管理员审核（approve/reject/retry/rollback）
│   └── autoMatchPendingInvoices/      #   匹配用户历史发票 + 发送订阅消息
├── admin/pages/                       # 3 个管理员小程序页面
│   ├── admin-sources/                 #   官方来源增删改
│   ├── admin-auto-batches/            #   批次审核（5 个操作）
│   └── admin-auto-logs/               #   运行日志查询
└── tests/                             # 烟雾测试
    ├── parser-smoke.test.js           #   31 用例：解析器 + 共享模块
    ├── require-smoke.test.js          #   23 用例：import 链
    └── README.md
```

## 数据流（5 步）

```
official_sources (配置)
       │
       │ scheduledCheckSources 定时触发
       ▼
fetchOfficialSource ───► source_snapshots  (source_hash 去重)
       │
       ▼
detectNoticeType ────► notice_type / parser_type
       │
       ▼
parseNoticeContent ─► auto_parsed_results
                      auto_import_batches (status: pending_review)
       │
       │ 管理员在 admin-auto-batches 审核
       ▼
adminReviewAutoBatch ──► lottery_results  (status: imported)
       │
       │ 触发 autoMatchPendingInvoices
       ▼
invoice_histories  status: pending → won
subscription 异步发送中奖通知
```

## 运行测试

```bash
cd "C:/Users/21402/AppData/Local/hermes/kanban/workspaces/t_32afe0a7"
node tests/parser-smoke.test.js    # 31/31
node tests/require-smoke.test.js   # 23/23
```

最近一次实测结果：**parser-smoke 31/31 PASS · require-smoke 23/23 PASS**。

## 部署清单

| 步骤 | 说明 |
|---|---|
| 1. 上传表 schema | 在云控制台导入 `docs/tables/0[1-4]-*.md` 的 JSON |
| 2. 部署共享模块 | `common/` 必须随每个云函数一同上传（云开发不支持跨函数共享 require） |
| 3. 安装解析器依赖 | `parsers/` 需要的 `pdf-parse` / `mammoth` / `xlsx` 在用到时随云函数一起打包 |
| 4. 配置环境变量 | 6 个云函数都需设置 `INVOICE_HASH_SALT`（生产值） |
| 5. 定时触发器 | 在 `scheduledCheckSources` 上挂 cron（每天 9:00 跑一次，详见 `config.json`） |
| 6. 配置数据源 | 在 `official_sources` 表里加真实来源；可先 1 个测试源 |
| 7. 接入后台 | 把 3 个 admin 页面挂到管理后台；先给一个测试 admin 账号 |
| 8. 端到端试跑 | 手动 `fetchOfficialSource` 一次 → 审核 → `autoMatchPendingInvoices` |

## 不在本次范围内（后续任务）

- 短信/邮件通知（当前仅微信订阅消息）
- 公告源健康监控（异常率告警）
- 反爬策略（高频抓取、验证码）
- 多语言支持
- 用户自助认领未匹配发票的入口
