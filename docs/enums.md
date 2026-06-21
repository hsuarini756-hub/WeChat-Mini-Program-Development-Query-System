# 状态枚举 — 第二板块

> 来源：有奖发票小程序开发指南.txt 第 209-215 行（ProgramStatus）、第 309-318 行（PeriodStatus）
> 应用范围：地区活动状态、开奖期次状态、中奖结果审核状态、用户查询结果状态

## 1. RegionLevel — 地区层级

```typescript
type RegionLevel = "province" | "planned_city";
```

| 值 | 含义 | 数量 |
|---|---|---|
| `province` | 省级行政区（含自治区、直辖市） | 31 |
| `planned_city` | 计划单列市 | 5 |

## 2. ProgramStatus — 地区活动状态

```typescript
type ProgramStatus =
  | "active"        // 已确认有活动，可以查询
  | "paused"        // 曾经有活动，目前暂停
  | "inactive"      // 官方暂无活动
  | "monitoring"    // 已纳入监测，待复核
  | "manual_only";  // 有活动，但主要依赖人工导入或人工审核
```

### 2.1 含义与业务行为

| 状态 | 用户视角展示 | 进入中奖匹配 | 数据来源 |
|---|---|---|---|
| `active` | "该地区有有奖发票活动" | ✅ 自动 | 自动 + 人工 |
| `manual_only` | "该地区有活动，结果以人工发布为准" | ✅ 仅人工审核后 | 人工 |
| `paused` | "该地区活动暂停" | ❌ | 历史保留 |
| `inactive` | "该地区暂无官方活动" | ❌ | — |
| `monitoring` | "该地区正在监测中，尚未复核" | ❌ | 待复核 |

### 2.2 状态迁移图

```
                ┌──────────────┐
                │  monitoring  │ ← 默认（新地区）
                └──────┬───────┘
                       │ 人工复核
        ┌──────────────┼──────────────┬─────────────┐
        ▼              ▼              ▼             ▼
    ┌──────┐      ┌────────┐    ┌──────────┐   ┌──────────┐
    │active│ ◄──► │manual_ │    │ inactive │   │  paused  │
    └───┬──┘      │ only   │    └──────────┘   └──────────┘
        │         └────────┘
        ▼
    (允许 program_status 任意切换，但所有切换必须写入 admin 变更日志)
```

### 2.3 验收约束

- ✅ 只有 `active` 与 `manual_only` 允许进入中奖数据查询
- ✅ 不确定地区默认 `monitoring`
- ✅ 所有地区都必须落到这 5 种状态之一，禁止 null

## 3. PeriodStatus — 开奖期次状态

```typescript
type PeriodStatus =
  | "pending"       // 未开奖
  | "detected"      // 自动发现疑似公告
  | "parsing"       // 正在解析
  | "parsed"        // 已解析，待审核
  | "published"     // 官方已发布
  | "imported"      // 已导入
  | "verified"      // 已复核
  | "failed"        // 解析失败
  | "archived";     // 已归档
```

### 3.1 含义

| 状态 | 含义 | 下一状态 |
|---|---|---|
| `pending` | 期次已创建，未到开奖或暂无公告 | detected / published |
| `detected` | 自动任务找到疑似公告链接，未下载 | parsing |
| `parsing` | 已下载公告，正在解析 | parsed / failed |
| `parsed` | 已解析出期次信息/中奖名单，待人工审核 | imported / failed |
| `published` | 官方已发布（公告原文或外部 URL 已确认） | imported |
| `imported` | 数据已写入 lottery_results | verified / archived |
| `verified` | 人工或自动高置信度确认 | archived |
| `failed` | 解析失败，需人工介入 | parsed（重试）或 archived（放弃） |
| `archived` | 期次结束、兑奖截止，归档 | 终态 |

### 3.2 状态机

```
pending ──► detected ──► parsing ──► parsed ──► imported ──► verified ──► archived
   │            │            │          │           │
   │            │            ▼          ▼           ▼
   │            │         failed ◄─── failed ◄── failed
   │            ▼            │
   │         (skip)          │
   ▼                         │
published ──► imported ──────┘
```

### 3.3 验收约束

- ✅ 状态字段必填，不允许 null
- ✅ `status=published` 时必须填 `draw_date` 与 `source_url`
- ✅ `status=archived` 时 `result_count` 允许为 0，但必须有 `verified` 状态前置
- ✅ 不允许跨级跳转（必须沿状态机迁移）

## 4. ReviewStatus — 中奖结果审核状态

```typescript
type ReviewStatus = "pending" | "approved" | "rejected" | "needs_recheck";
```

| 状态 | 含义 | 用户匹配 |
|---|---|---|
| `pending` | 待人工审核 | ❌ |
| `approved` | 已通过 | ✅ |
| `rejected` | 已驳回 | ❌ |
| `needs_recheck` | 重新核查 | ❌ |

### 4.1 唯一性约束

- `approved` 状态下，`(region_code, period, invoice_code_hash, invoice_number_hash)` 唯一
- 审核工作台默认查 `pending` + `needs_recheck`

## 5. QueryStatus — 用户查询结果状态（invoice_histories.query_status）

```typescript
type QueryStatus =
  | "not_won"           // 未中奖
  | "won"               // 中奖
  | "pending_draw"      // 等待开奖
  | "no_program"        // 地区无活动
  | "manual_only"       // 地区有人工活动但本条未命中
  | "error";            // 查询错误（数据缺失/异常）
```

| 状态 | 含义 | 用户展示 |
|---|---|---|
| `not_won` | 已开奖，但未在 results 中命中 | "本期未中奖" |
| `won` | 在 approved results 中命中 | "疑似命中 X 等奖" |
| `pending_draw` | 已符合规则但尚未开奖 | "等待开奖，开奖日期 YYYY-MM-DD" |
| `no_program` | 地区为 inactive / paused | "该地区暂无官方有奖发票活动" |
| `manual_only` | 地区为 manual_only 但 results 未命中 | "该地区活动以人工发布结果为准，未命中本次查询" |
| `error` | 查询异常（数据缺失/解析失败） | "查询失败，请稍后重试" |

## 6. DataSourceType — 数据来源类型

```typescript
type DataSourceType = "manual" | "auto" | "mixed";
```

| 值 | 含义 |
|---|---|
| `manual` | 完全人工导入 |
| `auto` | 自动采集 + 自动入库（高置信度） |
| `mixed` | 自动采集 + 人工审核 |

## 7. DrawCycle — 开奖周期

```typescript
type DrawCycle =
  | "monthly"      // 月开
  | "bimonthly"    // 双月
  | "quarterly"    // 季度
  | "half_year"    // 半年
  | "yearly"       // 年度
  | "irregular";   // 不定期
```

## 8. 枚举使用建议

- **TypeScript 项目**：在 `utils/constants.js` 中以 `Object.freeze` 对象导出，避免散落字符串
- **云函数**：入口处做白名单校验，非法值直接返回 `INVALID_PARAM`
- **数据库**：使用 enum check（MongoDB 用 `$jsonSchema` validator 在 collection 级强制）
- **小程序前端**：用对象 `STATUS_LABEL` 渲染展示文案，避免散落在 wxml
- **日志与监控**：所有 enum 字段写入日志时同时记录枚举含义，方便排错