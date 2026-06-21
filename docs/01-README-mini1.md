# 第一板块文档包 — 有奖发票查询助手

> 任务 ID：t_751ba563
> 项目：有奖发票查询助手（微信小程序）
> 板块定位：**第一板块 — 产品定义 / 用户流程 / 页面挂载 / 合规 / 数据安全**
> 编写人：mini1
> 编写时间：2026-06-18
> 版本：v2.0（重做版）
> 替代：v1.0（t_449d6ced，旧版被弃用，原因是套用了电商模板）

---

## 0. 一句话总结

本产品是**有奖发票查询工具**，不是电商产品。所有 5 份文档必须围绕"基于公开信息整理、查询结果仅供参考"这一核心定位展开。

---

## 1. 5 份文档清单

| # | 文档 | 路径 | 字数 | 作用 |
|---|---|---|---|---|
| 1 | PRD | `01-PRD.md` | ~ 30 KB | 产品定义 / 原则 / Persona / 场景 / KPI / 里程碑 |
| 2 | 用户流程 | `02-user-flow.md` | ~ 28 KB | 6 主流程 + 4 异常 + 3 管理流程 + Mermaid |
| 3 | 页面规格 | `03-page-spec.md` | ~ 27 KB | 22 页面挂载位 + 8 广告位 + 12 免责声明 + 字段对齐 |
| 4 | 合规包 | `04-compliance.md` | ~ 30 KB | 用户协议 + 隐私政策 + 免责 + 广告 + 审核 + 30+ 禁词 |
| 5 | 数据安全 | `05-data-security.md` | ~ 22 KB | 字段分级 / hash / 日志 / 删除 / 管理员最小可见 / 备份 |

---

## 2. 推荐阅读顺序

| 顺序 | 读者 | 阅读路径 |
|---|---|---|
| 1 | 项目负责人 / 产品经理 | 01-PRD.md（先看 §0.1 与 §1.1） |
| 2 | 设计师 | 03-page-spec.md（看 22 页面挂载位） |
| 3 | 前端开发 | 02-user-flow.md（看流程图）→ 03-page-spec.md（看字段）→ 05-data-security.md（看脱敏） |
| 4 | 后端开发 | 02-user-flow.md（看异常流程）→ 05-data-security.md（看 hash / 日志） |
| 5 | 合规 / 法务 | 04-compliance.md（全文，重点 §1 / §2 / §3 / §6）→ 05-data-security.md §4 / §5 |
| 6 | 运营 / 客服 | 02-user-flow.md（看 11 状态）→ 04-compliance.md §3（看免责文案） |
| 7 | 管理层 / 投资人 | 01-PRD.md（看 §1.1 / §8 KPI / §9 风险） |

---

## 3. 关键决策一览

| 决策 | 选择 | 来源 |
|---|---|---|
| 产品名称 | 有奖发票查询助手 | 开发指南 §一.2 |
| 商业模式 | 仅微信流量主广告 | 01-PRD §1.3 |
| 扫码方案 | 方案 A（wx.scanCode 弹窗） | mini3 §4.2 |
| 录入字段 | 6 字段（code/number/date/amount/checkCode/region） | mini3 §4.3 |
| 缺失字段处理 | 降权不阻断 | 02-user-flow §2.3 |
| result 状态数 | 11 种（前端展示） | mini3 §4.4 + 本文档 §1.7.1 |
| 地区状态数 | 5 种（后端存储） | mini2 + 01-PRD §1.7.2 |
| 广告位数 | 8 个（用户页） | 03-page-spec §3.1 |
| 免责声明挂载 | 12 个（用户页） | 03-page-spec §3.2 |
| 用户数据删除 | 3 粒度（单条 / 批量 / 全部） | 05-data-security §4 |
| Hash 算法 | sha256 + 64 字节 salt | 05-data-security §2 |
| 管理员分几级 | 3 级（A1 运营 / A2 超级 / A3 系统） | 05-data-security §5.1 |
| 自动化数据源 | 5 种（rss / sitemap / html / pdf / manual_upload） | 05-data-security §8.1 |
| 限速 | 1 req / 10s | 05-data-security §8.2 |
| 备份策略 | 异地 + AES-256 + 7+30 天清除 | 05-data-security §6 |

---

## 4. 字段命名对齐表

### 4.1 与 mini2（数据库）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `region_code` | 地区码（4 位） | string | mini2 |
| `region_name` | 地区名 | string | mini2 |
| `region_status` | 地区 5 状态 | enum | mini2 |
| `program_status` | 活动状态 | enum | mini2 |
| `period_code` | 期次编码 | string | mini2 |
| `period_status` | 期次 9 状态 | enum | mini2 |
| `draw_date` | 开奖日期 | date | mini2 |
| `result_count` | 中奖数量 | int | mini2 |

### 4.2 与 mini3（前端）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `status` | result 11 状态 | enum | mini3 result-card |
| `invoice` | 发票完整字段 | object | mini3 manual-entry |
| `period` | 期次信息 | object | mini3 result |
| `prize` | 奖项信息（仅 won） | object | mini3 result |
| `sourceUrl` | 官方来源链接 | string | mini3 result |
| `updatedAt` | 更新时间 | date | mini3 result |
| `ads.position` | 广告位标识 | string | mini3 ad-slot |

### 4.3 与 mini4（云函数）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `openid` | 微信用户标识 | string | mini4 |
| `openid_hash` | openid hash 前 16 位 | string | mini4 |
| `invoice_code_hash` | 发票代码 sha256 | string | mini4 |
| `invoice_number_hash` | 发票号码 sha256 | string | mini4 |
| `check_code_hash` | 校验码 sha256 | string | mini4 |
| `query_status` | 查询 6 状态（后端） | enum | mini4 |
| `display_status` | result 11 状态（前端） | enum | mini3 |

### 4.4 状态映射（后端 6 状态 → 前端 11 状态）

| 后端 query_status | 前端 display_status | 触发条件 |
|---|---|---|
| `won` | `won` | 命中 approved |
| `not_won` | `not_won` | imported 但未命中 |
| `pending_draw` | `not_drawn` | 期次 pending |
| `no_program` | `region_inactive` / `region_paused` | inactive / paused |
| `manual_only` | `not_won`（manual_only 文案） | 地区 manual_only |
| `error` | `data_missing` / `invalid_invoice` / `source_pending_review` | 异常细分 |

---

## 5. 9 大原则落地对照表

来源：开发指南 §一.1 第 6-15 行

| # | 原则 | 落地文档 / 章节 |
|---|---|---|
| 1 | "全国覆盖"=覆盖监测，**不代表全国都有活动** | 01-PRD §1.1 + §2.2 |
| 2 | 所有地区都建档，只有确认有活动且数据可用的才进入匹配 | 01-PRD §1.2 + 04-compliance §3.1 D4 |
| 3 | 不确定的地区规则、期次、中奖名单**不能硬编** | 01-PRD §1.2 + 04-compliance §8（应急）+ 05-data-security §8（自动化） |
| 4 | 查询结果**必须展示免责声明** | 03-page-spec §3.2 + 04-compliance §3 |
| 5 | **不绕过验证码**，不调用非公开接口 | 01-PRD §1.2 + 04-compliance §1.1 第 3 条 + 05-data-security §8.3 |
| 6 | 发票敏感字段**必须脱敏或 hash 保存** | 05-data-security §1 + §2 |
| 7 | 广告位**必须明确标识**，不能伪装 | 03-page-spec §3.1 + 04-compliance §4 |
| 8 | 自动化更新**只能基于公开来源** | 05-data-security §8.1（5 种 source_type） |
| 9 | 自动采集失败时**进入半自动审核** | 01-PRD §1.2 + 05-data-security §8.4 + 02-user-flow §8.1 A1 |

---

## 6. 5 份文档之间的引用关系

```
01-PRD.md (产品定义)
  │
  ├─→ 02-user-flow.md (用户流程)
  │     │
  │     └─→ 03-page-spec.md (页面挂载)
  │
  ├─→ 04-compliance.md (合规)
  │     │
  │     └─→ 05-data-security.md (数据安全)
  │
  └─→ 05-data-security.md (数据安全)
        │
        └─→ 03-page-spec.md (脱敏展示位置)
```

---

## 7. 下游对接

### 7.1 mini2（数据库）

需要 mini2 实现：
- `regions` collection（含 5 状态字段）
- `lottery_periods` collection（含 9 状态）
- `lottery_results` collection（含 invoice_number_hash 字段）
- `lottery_rules` collection（版本控制）

### 7.2 mini3（前端）

需要 mini3 实现：
- 22 页面（含 WXML / 组件）
- 11 个 result-card 11 状态 UI
- 8 个 ad-slot 组件（带"广告"角标 + 间距）
- 12 个 disclaimer 组件（挂载点）
- mask 工具（脱敏展示）
- invoice-parser 工具（QR 解析）

### 7.3 mini4（云函数）

需要 mini4 实现：
- 13 业务云函数（parseInvoiceQR / parseManualInvoice / queryInvoice / saveInvoiceHistory / ...）
- 9 后台云函数（adminLogin / adminStats / ...）
- 9 自动化云函数（autoFetch / autoParse / autoMatch / ...）
- hash 工具（sha256 + salt）
- deleteAllUserData API（一键删除）
- admin_audit_logs 写入

### 7.4 mini5（自动化）

需要 mini5 实现：
- `official_sources` collection（5 种 source_type）
- `auto_import_batches` collection（4 状态）
- `auto_parsed_results` collection
- 限速 1 req / 10s + 退避
- 失败 3 次转半自动

---

## 8. 验收检查清单（5 文档合集）

| # | 文档 | 验收项 | 通过条件 |
|---|---|---|---|
| 1 | 01-PRD | 产品定义清晰 | "不是电商" 在 §0.1 明确 |
| 2 | 01-PRD | 9 原则全覆盖 | §1.2 表格完整 |
| 3 | 01-PRD | 11 状态 + 5 状态 | §7.1 / §7.2 完整 |
| 4 | 02-user-flow | 6 主流程 + Mermaid | §1-§6 全部含 Mermaid |
| 5 | 02-user-flow | 11 状态处理矩阵 | §9.2 完整 |
| 6 | 03-page-spec | 22 页面挂载 | §1 + §2 各 12/10 |
| 7 | 03-page-spec | 8 广告位 + 12 免责 | §3.1 / §3.2 完整 |
| 8 | 03-page-spec | 字段对齐 | §4 完整 |
| 9 | 04-compliance | 用户协议 11 条 | §1.1 完整 |
| 10 | 04-compliance | 隐私政策 7 章节 | §2.1 完整 |
| 11 | 04-compliance | 30+ 禁词 | §6 完整 |
| 12 | 05-data-security | 字段 4 级分类 | §1.1 完整 |
| 13 | 05-data-security | hash 策略 | §2 完整 |
| 14 | 05-data-security | 3 类日志分离 | §3 完整 |
| 15 | 05-data-security | 3 种删除粒度 | §4 完整 |
| 16 | 05-data-security | 管理员最小可见 | §5.2 / §5.5 完整 |
| 17 | 全部 | 字段命名对齐 | §4 完整 |
| 18 | 全部 | 9 原则落地 | §5 表格完整 |
| 19 | 全部 | 下游对接 | §7 完整 |
| 20 | 全部 | 文档互引 | §6 完整 |

---

## 9. 文档维护规则

| 规则 | 体现 |
|---|---|
| 版本号 | 任何修改 +1 minor version |
| 修订日期 | 任何修改记录"最后更新"日期 |
| 关联文档 | 跨文档修改时同步更新被引用方 |
| 跨会话记忆 | mini1-记忆文件记录关键决策 |
| 法务 review | 04-compliance.md 任何修改必须经法务 review |

---

## 10. 关联文档

- 自身 5 份文档：见 §1
- 跨会话记忆：`C:\Users\21402\Documents\省钱计划\mini1-记忆文件`
- 任务来源：开发指南 §一 第 18-192 行
- 关联板块：
  - mini2（数据库 / 地区库）
  - mini3（前端 / 22 页面 + 11 组件）
  - mini4（云函数 / 13 业务 + 9 后台 + 9 自动化）
  - mini5（自动化 / 数据源 + 批次审核）
- 上轮 v1.0（已弃）：`C:\Users\21402\AppData\Local\hermes\kanban\workspaces\t_449d6ced\`（仅参考合规文案）
