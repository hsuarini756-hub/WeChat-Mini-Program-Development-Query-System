# 数据库集合设计 — 第二板块

> 来源：有奖发票小程序开发指南.txt 第 193-437 行 §二
> 适用：微信小程序云开发（MongoDB 风格文档数据库）
> 本板块共 5 个核心集合 + 2 个关联辅助集合（在第五板块中独立维护）

## 1. 集合总览

| 集合 | 文档数（估） | 主键 | 主要写入方 | 主要读取方 |
|---|---|---|---|---|
| `regions` | 36（静态种子） | `region_code` | 初始化导入 / 后台 admin | 用户侧、查询侧 |
| `lottery_rules` | 36（动态维护） | `region_code` | 后台 admin / 自动更新 | 查询匹配、地区活动页 |
| `lottery_periods` | 数百（按地区+期次） | 复合 `(region_code, period)` | 后台导入 / 自动批次 | 用户查询、订阅 |
| `lottery_results` | 数千至数万 | 复合 `(region_code, period, hash)` | 后台导入 / 自动批次 | 用户中奖匹配 |
| `invoice_histories` | 每用户数十条 | 复合 `(openid, invoice_hash)` | 用户查询 / 订阅 | 用户历史页 |

> 本板块明确职责：**地区库 + 规则库 + 期次骨架 + 结果骨架 + 用户历史骨架**。
> 自动化相关的 `official_sources` / `source_snapshots` / `auto_import_batches` / `auto_parsed_results` 属于第五板块。

## 2. regions 集合

### 2.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 稳定 ID，格式 `region_<region_code>` |
| `region_code` | string(6) | 是 | 行政区划代码，6 位数字字符串。**全集合唯一** |
| `region_name` | string | 是 | 行政区正式名称，如"深圳市" |
| `short_name` | string | 是 | 短名称，列表/标签用，如"深圳" |
| `level` | enum | 是 | `province` / `planned_city` |
| `parent_code` | string(6) | 否（province 为 null，city 必填） | 父级 region_code，计划单列市指向所属省 |
| `tax_authority_name` | string | 是 | 主管税务机关全称 |
| `official_site_url` | string(url) | 否 | 税务局门户首页，可能为空字符串 |
| `search_keywords` | string[] | 是 | 用于搜索引擎站内检索的关键词，至少 3 条 |
| `sort_order` | int | 是 | 列表排序权重，1..36 连续 |
| `is_mainland` | bool | 是 | 是否大陆辖区。当前种子全部 true；HK/MO/TW 不入种子 |
| `enabled` | bool | 是 | 管理员快速下线开关 |
| `created_at` | datetime | 是 | ISO 8601 |
| `updated_at` | datetime | 是 | ISO 8601，每次更新由云函数刷新 |

### 2.2 关键约束

- `region_code` 必须唯一（不论 `_id` 如何）
- `level=planned_city` 时 `parent_code` 必填且 `level=province`
- `level=province` 时 `parent_code=null`
- `sort_order` 在 1..36 范围

### 2.3 业务约束（应用层校验）

- 不允许新增 71/81/82 开头的地区（HK/MO/TW）
- 不允许删除已有 region_code（软下线：`enabled=false`）

## 3. lottery_rules 集合

### 3.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 稳定 ID，格式 `rule_<region_code>` |
| `region_code` | string(6) | 是 | 关联 regions.region_code，**全集合唯一** |
| `region_name` | string | 是 | 冗余字段，避免查询 join |
| `program_status` | enum | 是 | 见 §状态枚举 文档 |
| `program_name` | string | 否 | 活动官方名称 |
| `official_source_name` | string | 否 | 数据来源平台名 |
| `official_source_url` | string(url) | 否 | 数据来源 URL（首页或专题页） |
| `official_notice_url` | string(url) | 否 | 当前活动公告 URL |
| `invoice_types` | string[] | 否 | 允许的发票类型（增值税电子普通发票 / 全电发票 / 卷式发票 等） |
| `eligible_industries` | string[] | 否 | 允许的行业大类（按国民经济行业分类） |
| `excluded_industries` | string[] | 否 | 排除行业 |
| `min_amount` | decimal | 否 | 最低参与金额（含） |
| `max_amount` | decimal | 否 | 最高参与金额（含） |
| `draw_cycle` | enum | 否 | `monthly` / `bimonthly` / `quarterly` / `half_year` / `yearly` / `irregular` |
| `draw_day_rule` | string | 否 | 自然语言描述，如"次月 10 日" |
| `period_rule` | string | 否 | 期次命名规则，如"YYYY-MM" / "YYYY-Qn" |
| `claim_deadline_days` | int | 否 | 自开奖日起兑奖截止天数 |
| `claim_method` | string | 否 | 自然语言 |
| `claim_materials` | string[] | 否 | 兑奖材料清单 |
| `need_original_invoice` | bool | 是 | 默认 true |
| `need_identity` | bool | 是 | 默认 true |
| `tax_withholding_note` | string | 否 | 代扣代缴说明 |
| `rule_summary` | string | 否 | 给用户看的活动简介（1-2 句话） |
| `admin_note` | string | 否 | 管理员内部备注 |
| `last_checked_at` | datetime | 否 | 自动检查时间 |
| `last_verified_at` | datetime | 否 | 人工复核时间 |
| `data_source_type` | enum | 是 | `manual` / `auto` / `mixed` |
| `auto_update_enabled` | bool | 是 | 是否启用自动更新 |
| `enabled` | bool | 是 | 是否启用（与 regions.enabled 联动） |
| `created_at` | datetime | 是 | |
| `updated_at` | datetime | 是 | |

### 3.2 关键约束

- `region_code` 全集合唯一；一个地区只允许一条当前规则（历史规则通过独立 `lottery_rule_history` 集合管理，不在本板块）
- `program_status` 只能取 5 种枚举值之一
- `data_source_type` 只能取 3 种枚举值之一
- `auto_update_enabled=true` 时必须存在 `official_source_url`
- `program_status=active` 时 `draw_cycle` 与 `period_rule` 必填

### 3.3 业务规则

- 只有 `program_status in (active, manual_only)` 才进入中奖匹配
- `paused` / `inactive` / `monitoring` 不进入匹配，但可以展示历史活动
- 用户切换 program_status 时必须记录变更日志（第五板块日志表中处理）

## 4. lottery_periods 集合

### 4.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 稳定 ID，格式 `period_<region_code>_<period>` |
| `region_code` | string(6) | 是 | |
| `period` | string | 是 | 期次标识，如 `2026-01` / `2026-Q1` |
| `period_name` | string | 是 | 展示名，如"2026 年第 1 期" |
| `start_date` | date | 是 | 发票可参与起始日 |
| `end_date` | date | 是 | 发票可参与截止日 |
| `draw_date` | date | 否 | 开奖日期 |
| `claim_deadline` | date | 否 | 兑奖截止日 |
| `status` | enum | 是 | 见 §状态枚举 文档 |
| `source_url` | string(url) | 否 | 期次公告 URL |
| `source_snapshot_url` | string(url) | 否 | 公告快照（OSS 永久存储） |
| `source_hash` | string | 否 | 公告原文 SHA-256，用于去重 |
| `result_count` | int | 是 | 实际中奖条目数，默认 0 |
| `import_batch_id` | string | 否 | 关联导入批次 ID |
| `created_by` | string | 是 | `system` / `admin:<openid>` |
| `reviewed_by` | string | 否 | 审核人 openid |
| `created_at` | datetime | 是 | |
| `updated_at` | datetime | 是 | |

### 4.2 关键约束

- `(region_code, period)` 复合唯一
- `end_date >= start_date`
- `draw_date >= end_date`（若填）
- `claim_deadline >= draw_date`（若填）
- `status=published` 时 `draw_date` 与 `source_url` 必填
- `status=archived` 时 `result_count` 必须 > 0 或 =0（皆可，但业务上不允许把空期次归档）

### 4.3 状态推进建议

```
pending → detected → parsing → parsed → published → imported → verified → archived
                                                                   ↘ failed (任意阶段可失败)
```

## 5. lottery_results 集合

### 5.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 稳定 ID，格式 `result_<region_code>_<period>_<seq>` 或含 hash |
| `region_code` | string(6) | 是 | |
| `period` | string | 是 | |
| `invoice_code_hash` | string(64) | 是 | 发票代码 SHA-256 |
| `invoice_number_hash` | string(64) | 是 | 发票号码 SHA-256 |
| `invoice_number_masked` | string | 是 | 脱敏展示，格式 `****1234` |
| `invoice_date` | date | 是 | 开票日期 |
| `invoice_amount` | decimal | 是 | 价税合计，保留 2 位 |
| `prize_level` | string | 是 | 如"一等奖" / "二等奖" / "五等奖" / "参与奖" |
| `prize_amount` | decimal | 是 | 奖金金额，0 表示实物或参与奖 |
| `claim_deadline` | date | 是 | 兑奖截止 |
| `source_url` | string(url) | 是 | 数据来源公告 URL |
| `source_snapshot_url` | string(url) | 否 | 公告快照 |
| `import_batch_id` | string | 是 | 关联导入批次 |
| `confidence` | decimal | 是 | 0..1，自动解析置信度；手动导入固定 1.0 |
| `review_status` | enum | 是 | `pending` / `approved` / `rejected` / `needs_recheck` |
| `created_at` | datetime | 是 | |

### 5.2 关键约束

- **禁止保存明文发票代码或发票号码**（合规要求）
- 同一个 `(region_code, period, invoice_code_hash, invoice_number_hash)` 在 `review_status=approved` 状态下唯一
- `prize_amount >= 0`
- `confidence` ∈ [0, 1]
- `review_status=approved` 才能进入用户中奖匹配
- `source_url` 与 `import_batch_id` 必填——保证可追溯

## 6. invoice_histories 集合

### 6.1 字段定义

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `_id` | string | 是 | 稳定 ID，格式 `hist_<openid_hash>_<invoice_hash>` |
| `openid` | string | 是 | 用户 openid |
| `region_code` | string(6) | 是 | |
| `region_name` | string | 是 | |
| `invoice_code_hash` | string(64) | 是 | |
| `invoice_number_hash` | string(64) | 是 | |
| `invoice_number_masked` | string | 是 | 脱敏展示 |
| `invoice_date` | date | 是 | |
| `invoice_amount` | decimal | 是 | |
| `check_code_hash` | string(64) | 否 | 校验码后六位 hash，可选 |
| `query_status` | enum | 是 | `not_won` / `won` / `pending_draw` / `no_program` / `manual_only` / `error` |
| `result_summary` | string | 是 | 用户看到的简短结果 |
| `period` | string | 否 | 命中的期次，未开奖时为 null |
| `saved` | bool | 是 | 用户是否主动收藏 |
| `deleted` | bool | 是 | 软删除标记 |
| `subscribe_draw_notice` | bool | 是 | 是否订阅开奖提醒 |
| `created_at` | datetime | 是 | |
| `updated_at` | datetime | 是 | |

### 6.2 关键约束

- `(openid, invoice_code_hash, invoice_number_hash, invoice_date)` 复合唯一（同一张发票同一查询只存一条）
- 明文发票号码永不保存
- 用户主动删除时 `deleted=true`，后台物理清理任务会清理 30 天前的 `deleted=true` 记录
- 用户拉取历史时必须过滤 `deleted=false`

## 7. 跨集合关系

```
regions (1) ──< (1) lottery_rules       一对一
regions (1) ──< (N) lottery_periods     一对多（按期次）
regions (1) ──< (N) lottery_results     一对多（按期次）
regions (1) ──< (N) invoice_histories   一对多
lottery_periods (1) ──< (N) lottery_results  一对多
lottery_results (1) ──< (N) invoice_histories 命中关联
```

## 8. 容量估算（单地区一年）

| 集合 | 单地区 | 36 地区 |
|---|---|---|
| lottery_periods | 12 条（月开） / 4 条（季开） / 1 条（年开） | 约 200~400 条 |
| lottery_results | 每期 100~5000 条 | 数千~数万 |
| invoice_histories | 每用户数十条 | 与用户量线性增长 |

> lottery_results 是体量最大的集合，必须有 hash 索引 + 复合索引。

## 9. 与其他板块的接口

- **第一板块（产品 PRD）**：用户查询流程依赖 `lottery_rules.program_status` 与 `lottery_results` 的命中
- **第三板块（前端）**：`regions` 与 `lottery_rules` 的字段直读；查询结果来自 `lottery_results` ∩ `invoice_histories`
- **第四板块（云函数）**：本设计的字段即云函数读写契约
- **第五板块（自动化）**：`official_sources` / `auto_import_batches` 等集合的写入最终汇入 `lottery_periods` 与 `lottery_results`

---

*本设计为 §二 板块内闭环。第五板块会扩展 4 个辅助集合（official_sources / source_snapshots / auto_import_batches / auto_parsed_results），由第五板块 worker 维护。*