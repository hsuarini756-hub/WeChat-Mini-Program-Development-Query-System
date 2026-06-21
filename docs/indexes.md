# 数据库索引设计 — 第二板块

> 来源：依据 collections.md 中的 5 个核心集合
> 索引策略：高频读 + 高频过滤字段建索引；复合索引按"等值在前、范围在后"原则
> 唯一性约束：所有 `region_code` 类字段加唯一索引；所有 hash 复合查询加唯一索引

## 索引清单

### 1. regions

| 索引名 | 字段 | 类型 | 用途 |
|---|---|---|---|
| `uniq_region_code` | `{ region_code: 1 }` | unique | 防止重复地区 |
| `level_enabled` | `{ level: 1, enabled: 1, sort_order: 1 }` | 普通 | 用户列表查询 |
| `parent_code` | `{ parent_code: 1 }` | 普通（稀疏） | 查某个省下所有计划单列市 |

### 2. lottery_rules

| 索引名 | 字段 | 类型 | 用途 |
|---|---|---|---|
| `uniq_region_code` | `{ region_code: 1 }` | unique | 一地区一规则 |
| `status_enabled` | `{ program_status: 1, enabled: 1 }` | 普通 | 后台筛选 |
| `auto_update_enabled` | `{ auto_update_enabled: 1 }` | 部分索引 | 调度任务取待检查规则 |
| `last_checked_at` | `{ last_checked_at: 1 }` | 部分索引 | 找出最久没检查的地区 |

### 3. lottery_periods

| 索引名 | 字段 | 类型 | 用途 |
|---|---|---|---|
| `uniq_region_period` | `{ region_code: 1, period: 1 }` | unique | 一地区一期次一文档 |
| `status_draw_date` | `{ status: 1, draw_date: 1 }` | 普通 | 后台按状态筛选 |
| `region_status` | `{ region_code: 1, status: 1 }` | 普通 | 用户按地区查活跃期次 |
| `source_hash` | `{ source_hash: 1 }` | 普通（稀疏） | 自动去重 |

### 4. lottery_results（体量最大，索引重点）

| 索引名 | 字段 | 类型 | 用途 |
|---|---|---|---|
| `uniq_match_key` | `{ region_code: 1, period: 1, invoice_code_hash: 1, invoice_number_hash: 1 }` | unique partial: `{ review_status: 'approved' }` | 同一命中不重复入库 |
| `region_period` | `{ region_code: 1, period: 1 }` | 普通 | 按期次拉中奖名单 |
| `prize_level` | `{ region_code: 1, period: 1, prize_level: 1 }` | 普通 | 按奖项聚合统计 |
| `import_batch_id` | `{ import_batch_id: 1 }` | 普通 | 反查批次 |
| `review_status` | `{ review_status: 1 }` | 普通 | 审核工作台 |

### 5. invoice_histories

| 索引名 | 字段 | 类型 | 用途 |
|---|---|---|---|
| `uniq_user_invoice` | `{ openid_hash: 1, invoice_code_hash: 1, invoice_number_hash: 1, invoice_date: 1 }` | unique | 同一查询不重复保存 |
| `user_recent` | `{ openid_hash: 1, deleted: 1, created_at: -1 }` | 普通 | 用户历史页（最近 30 条） |
| `subscribe_active` | `{ subscribe_draw_notice: 1, deleted: 1, period: 1 }` | 部分索引 | 开奖提醒调度 |
| `region_user` | `{ region_code: 1, openid_hash: 1 }` | 普通 | 后台按地区看活跃用户 |

## 索引创建脚本（MongoDB）

```javascript
// regions
db.regions.createIndex({ region_code: 1 }, { unique: true, name: 'uniq_region_code' });
db.regions.createIndex({ level: 1, enabled: 1, sort_order: 1 }, { name: 'level_enabled' });
db.regions.createIndex({ parent_code: 1 }, { sparse: true, name: 'parent_code' });

// lottery_rules
db.lottery_rules.createIndex({ region_code: 1 }, { unique: true, name: 'uniq_region_code' });
db.lottery_rules.createIndex({ program_status: 1, enabled: 1 }, { name: 'status_enabled' });
db.lottery_rules.createIndex({ auto_update_enabled: 1 }, { name: 'auto_update_enabled' });
db.lottery_rules.createIndex({ last_checked_at: 1 }, { sparse: true, name: 'last_checked_at' });

// lottery_periods
db.lottery_periods.createIndex(
  { region_code: 1, period: 1 },
  { unique: true, name: 'uniq_region_period' }
);
db.lottery_periods.createIndex({ status: 1, draw_date: 1 }, { name: 'status_draw_date' });
db.lottery_periods.createIndex({ region_code: 1, status: 1 }, { name: 'region_status' });
db.lottery_periods.createIndex({ source_hash: 1 }, { sparse: true, name: 'source_hash' });

// lottery_results
db.lottery_results.createIndex(
  { region_code: 1, period: 1, invoice_code_hash: 1, invoice_number_hash: 1 },
  {
    unique: true,
    name: 'uniq_match_key',
    partialFilterExpression: { review_status: 'approved' },
  }
);
db.lottery_results.createIndex({ region_code: 1, period: 1 }, { name: 'region_period' });
db.lottery_results.createIndex(
  { region_code: 1, period: 1, prize_level: 1 },
  { name: 'prize_level' }
);
db.lottery_results.createIndex({ import_batch_id: 1 }, { name: 'import_batch_id' });
db.lottery_results.createIndex({ review_status: 1 }, { name: 'review_status' });

// invoice_histories
db.invoice_histories.createIndex(
  { openid_hash: 1, invoice_code_hash: 1, invoice_number_hash: 1, invoice_date: 1 },
  { unique: true, name: 'uniq_user_invoice' }
);
db.invoice_histories.createIndex(
  { openid_hash: 1, deleted: 1, created_at: -1 },
  { name: 'user_recent' }
);
db.invoice_histories.createIndex(
  { subscribe_draw_notice: 1, deleted: 1, period: 1 },
  {
    name: 'subscribe_active',
    partialFilterExpression: { subscribe_draw_notice: true, deleted: false },
  }
);
db.invoice_histories.createIndex({ region_code: 1, openid_hash: 1 }, { name: 'region_user' });
```

## 索引设计要点

1. **唯一索引承担数据完整性约束**——地区编码、地区-期次、用户-发票三层唯一
2. **复合唯一索引配 partialFilterExpression**——只对 `approved` 状态去重，避免同号发票在审核期内重复入库
3. **稀疏索引**——只有当字段存在时才进入索引，节省空间（适用于 `parent_code` 仅 city 有值、`last_checked_at` 仅已检查地区有值）
4. **部分索引**——`subscribe_active` 只索引真正订阅的用户，避免历史记录污染调度扫描
5. **排序索引**——`user_recent` 的 `created_at: -1` 让"最近 N 条"查询无需再排序

## 索引维护

- **首次部署**：执行上面的脚本
- **种子导入**：regions / lottery_rules 导入时若 `_id` 重复会自动失败；导入前 `db.regions.deleteMany({})` 清空旧种子
- **上线后**：禁止直接 `dropIndex`；新增索引走后台管理界面
- **容量监控**：lottery_results 是写放大敏感集合，每月 review 索引体积，超过 2 GB 考虑冷热分离
