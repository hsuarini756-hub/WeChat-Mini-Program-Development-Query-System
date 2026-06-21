# 地区与规则维护说明 — 第二板块

> 来源：依据 collections.md / indexes.md / enums.md 的设计
> 适用对象：运营人员 / 后台管理员 / 自动化任务
> 目标：让任何变更都可追溯、可回滚、有依据

## 1. 维护原则

1. **先观察后下手**——所有变更前先 `db.collection.find({...})` 看现状
2. **先备份后改动**——关键变更前 `db.collection.find({...}).toArray()` 保存快照到 OSS
3. **变更即日志**——任何写操作必须留下 `change_reason` 与操作人 openid
4. **批量不等闲**——批量更新前先在 1 条记录上验证，再扩到全表
5. **动线留痕**——所有 admin 操作记录到第五板块 `admin_action_logs`

## 2. regions 维护

### 2.1 何时需要改 regions

| 场景 | 动作 | 是否常用 |
|---|---|---|
| 新增直辖市/省份 | 不允许（行政区划变更需走国家审批） | ❌ |
| 修正省名/简称 | 改 `region_name` / `short_name` | 极少见 |
| 临时下架某地区 | 改 `enabled=false` + 改 `search_keywords` 为 `[]` | ✅ |
| 重新启用 | 改 `enabled=true` + 恢复 keywords | ✅ |
| 调整排序 | 改 `sort_order`（新增地区时插入中间） | 偶尔 |

### 2.2 操作示例

#### 临时下架某地区

```javascript
db.regions.updateOne(
  { region_code: "210200" },
  {
    $set: {
      enabled: false,
      search_keywords: [],
      updated_at: new Date(),
    },
  }
);
```

#### 重新启用

```javascript
db.regions.updateOne(
  { region_code: "210200" },
  {
    $set: {
      enabled: true,
      search_keywords: ["有奖发票", "发票摇奖", "发票开奖", "中奖发票"],
      updated_at: new Date(),
    },
  }
);
```

### 2.3 严禁操作

- ❌ 删除 `regions` 中已有记录
- ❌ 修改 `region_code`
- ❌ 修改 `_id`
- ❌ 添加 71/81/82 开头的地区（HK/MO/TW）

## 3. lottery_rules 维护

### 3.1 何时需要改 rules

| 场景 | 动作 | 频率 |
|---|---|---|
| 首次复核，从 `monitoring` 切到 `active` | 大量字段填值 | 上线初期 |
| 每年活动规则变化 | 改 `min_amount`、`period_rule`、`prize_amount` | 年初 |
| 活动暂停 | `program_status` 切到 `paused` | 偶尔 |
| 活动结束 | `program_status` 切到 `inactive` | 偶尔 |
| 数据源切换（人工→自动） | `data_source_type`、`auto_update_enabled` | 罕见 |

### 3.2 关键状态切换流程

```
monitoring → active / manual_only
   需人工完成：
   1. 官方公告 URL 已采集
   2. 至少 1 个完整期次已导入
   3. 字段填充完整（program_name、invoice_types、draw_cycle 等）
   4. 自动 source 配置（如需）已在 sources.yaml
   5. 在 admin_action_logs 记录 change_reason

active → paused
   需人工完成：
   1. 官方公告宣布活动暂停
   2. snapshot_url 已保存
   3. change_reason 记录暂停日期与公告链接

paused → active
   需人工完成：
   1. 官方公告宣布恢复
   2. 验证历史期次数据完整性
   3. 更新 last_verified_at
```

### 3.3 字段级维护指南

#### 3.3.1 数值字段

| 字段 | 单位 | 校验 |
|---|---|---|
| `min_amount` | 元 | ≥ 0；典型 50 ~ 100 |
| `max_amount` | 元 | ≥ min_amount；典型无上限或 10000 |
| `claim_deadline_days` | 天 | 1 ~ 365 |

#### 3.3.2 数组字段

| 字段 | 元素约束 |
|---|---|
| `invoice_types` | 来自预定义列表：增值税电子普通发票 / 增值税电子专用发票 / 全电发票 / 增值税普通发票 / 卷式发票 |
| `eligible_industries` | 国民经济行业分类（GB/T 4754）或常用别名 |
| `excluded_industries` | 同上 |
| `claim_materials` | 自由文本 |

#### 3.3.3 字符串字段

| 字段 | 长度限制 | 备注 |
|---|---|---|
| `program_name` | ≤ 100 | 与官方一致 |
| `rule_summary` | ≤ 200 | 用户可见，简洁 |
| `admin_note` | ≤ 500 | 仅内部 |
| `tax_withholding_note` | ≤ 200 | 用户可见 |

### 3.4 批量更新示例

#### 把所有当前 active 地区都改为 manual_only（紧急下架自动逻辑）

```javascript
db.lottery_rules.updateMany(
  { program_status: "active" },
  {
    $set: {
      program_status: "manual_only",
      data_source_type: "manual",
      auto_update_enabled: false,
      updated_at: new Date(),
    },
  }
);
```

> 批量操作必须配合 admin_action_logs 写入：
> - `action`: `bulk_update_lottery_rules`
> - `filter`: `{ program_status: "active" }`
> - `change_reason`: "2026-06-18 紧急下架自动逻辑"
> - `operator`: "admin:ovWx1aBcDeFgHiJk"

### 3.5 严禁操作

- ❌ 直接删除 `lottery_rules` 文档
- ❌ 修改 `_id` 与 `region_code`
- ❌ 绕过 admin_action_logs 直接修改状态
- ❌ 把 `data_source_type` 设为 `auto` 但 `auto_update_enabled=false`（矛盾态）

## 4. lottery_periods 维护

### 4.1 创建期次

推荐使用后台管理界面或 `auto_create_period` 云函数，避免手写。

手动创建示例：

```javascript
db.lottery_periods.insertOne({
  _id: "period_440300_2026-02",
  region_code: "440300",
  period: "2026-02",
  period_name: "2026 年第 2 期",
  start_date: "2026-02-01",
  end_date: "2026-02-28",
  draw_date: "2026-03-15",
  claim_deadline: "2026-05-15",
  status: "pending",
  result_count: 0,
  created_by: "admin:ovWx1aBcDeFgHiJk",
  created_at: new Date(),
  updated_at: new Date(),
});
```

### 4.2 状态推进

严格按 enums.md 第 3 节的状态机迁移。

```javascript
db.lottery_periods.updateOne(
  { _id: "period_440300_2026-02" },
  { $set: { status: "published", draw_date: "2026-03-15", source_url: "...", updated_at: new Date() } }
);
```

### 4.3 严禁操作

- ❌ 跨级跳状态（如 pending 直接 archived）
- ❌ 修改 `created_at`
- ❌ 修改已 archived 期次的 `result_count`

## 5. lottery_results 维护

### 5.1 审核工作台

- 默认查 `review_status in (pending, needs_recheck)`
- 审核通过：`review_status=approved`，触发用户侧命中
- 审核驳回：`review_status=rejected`，记录 `admin_note`
- 复核：`review_status=needs_recheck`，自动任务 24h 后重审

### 5.2 误删补救

**禁止删除**——只能 `review_status=rejected`。如发现错误，重新走审核流程。

### 5.3 期次终态归档

```
approved 全部导入完成 → period.status = verified
兑奖截止日过后 7 天 → period.status = archived
```

## 6. invoice_histories 维护

### 6.1 软删除

```javascript
db.invoice_histories.updateOne(
  { _id: "hist_xxx" },
  { $set: { deleted: true, updated_at: new Date() } }
);
```

### 6.2 物理清理任务（第五板块调度）

```
每天 03:00 清理 30 天前 deleted=true 的记录
每周日 03:00 清理 365 天前、查询结果为 not_won 的记录（保留 won 与 pending_draw）
```

### 6.3 严禁操作

- ❌ 物理删除 `won` / `pending_draw` 记录（用户合法权益）
- ❌ 修改 `query_status` 为 `won` 而不经过审核

## 7. 数据一致性检查

### 7.1 周度巡检脚本

```javascript
// 1. rules 与 regions 一致性
db.lottery_rules.aggregate([
  {
    $lookup: {
      from: "regions",
      localField: "region_code",
      foreignField: "region_code",
      as: "r",
    },
  },
  { $match: { r: { $size: 0 } } },
  { $project: { _id: 1, region_code: 1 } },
]);

// 2. 期次与地区一致性
db.lottery_periods.aggregate([
  {
    $lookup: {
      from: "regions",
      localField: "region_code",
      foreignField: "region_code",
      as: "r",
    },
  },
  { $match: { r: { $size: 0 } } },
  { $project: { _id: 1, region_code: 1, period: 1 } },
]);

// 3. 中奖结果孤儿（无对应 period）
db.lottery_results.aggregate([
  {
    $lookup: {
      from: "lottery_periods",
      let: { rc: "$region_code", p: "$period" },
      pipeline: [
        { $match: { $expr: { $and: [ { $eq: ["$region_code", "$$rc"] }, { $eq: ["$period", "$$p"] } ] } } },
      ],
      as: "p",
    },
  },
  { $match: { p: { $size: 0 } } },
  { $project: { _id: 1, region_code: 1, period: 1 } },
]);
```

### 7.2 月度巡检

- 地区数 = 36（不允许增减）
- active 地区数（合理预期 5-15 个）
- approved 中奖记录总数（应与各 period.result_count 之和一致）
- 索引体积（lottery_results > 2GB 时报警）

## 8. 角色与权限

| 角色 | 权限 |
|---|---|
| `super_admin` | 全部 |
| `region_admin` | 仅 lottery_rules 与 lottery_periods（指定地区） |
| `data_admin` | lottery_results 审核 |
| `viewer` | 只读 |
| `auto_system` | 仅 lottery_periods 与 lottery_results 写入（带 `created_by=system` 标记） |

## 9. 常见问题排查

| 现象 | 排查路径 |
|---|---|
| 用户查询返回 `no_program` | 1. regions.enabled 是否 true → 2. lottery_rules.program_status 是否 active/manual_only → 3. invoice_amount 是否在 min/max 之间 |
| 用户查询返回 `error` | 1. regions 中 region_code 是否存在 → 2. hash 格式是否正确 |
| 某地区一直显示 "监测中" | 1. lottery_rules.program_status 是否仍为 monitoring → 2. 是否有运营人员接手复核 |
| 自动任务未运行 | 1. sources.yaml 中 enabled 是否 true → 2. lottery_rules.auto_update_enabled 是否 true → 3. 第五板块调度器日志 |
| approved 中奖用户查不到 | 1. invoice_histories 的 query_status 是否 won → 2. 期次是否已 verified → 3. region_code 是否匹配 |

## 10. 版本与变更日志

- 2026-06-18 v1.0 — 初始化（§二 板块启动）
- 后续每次重大变更追加日期与摘要