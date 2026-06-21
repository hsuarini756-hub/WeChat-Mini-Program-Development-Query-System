# 第二板块 — 地区与规则

> 来源：有奖发票小程序开发指南.txt 第 193-437 行 §二
> 状态：**已完成** ✅
> 验证：`python self_check.py` 与 `python validate_templates.py` 均通过

## 一、产出清单

```
t_a649ffc6/
├── README.md                                  # 本文件（板块总览）
├── self_check.py                              # 自检脚本
├── validate_templates.py                      # 模板校验脚本
├── seeds/                                     # 数据种子
│   ├── regions.seed.json                      # 36 个地区（31 省 + 5 计划单列市）
│   └── lottery_rules.seed.json                # 36 条规则（默认 monitoring）
├── docs/                                      # 设计文档
│   ├── collections.md                         # 5 集合设计
│   ├── indexes.md                             # 索引设计（含 MongoDB 创建脚本）
│   ├── enums.md                               # 状态/层级/类型枚举
│   └── maintenance.md                         # 维护指南（含角色权限）
├── templates/                                 # 导入模板
│   ├── import_guide.md                        # 导入指南（含校验流程）
│   ├── lottery_results.template.csv           # 单期次 CSV（2 条示例）
│   ├── lottery_results.template.json          # 单期次 JSON（1 期 + 2 命中）
│   ├── lottery_results.batch.template.json    # 批量 JSON（2 期 + 3 命中）
│   ├── lottery_periods.template.csv           # 期次 CSV（1 条示例）
│   ├── lottery_periods.template.json          # 期次 JSON（1 条示例）
│   └── lottery_rule_update.template.json      # 规则增量更新模板
└── config/                                    # 配置表
    ├── sources.yaml                           # 10 个示例地区抓取配置
    └── sources_guide.md                       # 配置字段说明
```

## 二、核心数据

| 项 | 数值 |
|---|---|
| 地区总数 | 36（31 省 + 5 计划单列市） |
| 排除地区 | 港澳台（HK 71/MO 81/TW 82 全部不入种子） |
| 计划单列市 | 大连 210200 / 宁波 330200 / 厦门 350200 / 青岛 370200 / 深圳 440300 |
| lottery_rules 默认状态 | `monitoring`（全部 36 条） |
| 自动抓取来源示例 | 10 个（北京、上海、江苏、浙江、广东、深圳、大连、宁波、厦门、青岛） |
| 全部来源默认 enabled | false（等待人工复核后开启） |

## 三、5 集合速览

| 集合 | 主键 | 写入方 | 读取方 |
|---|---|---|---|
| `regions` | `region_code` | 初始化/admin | 全部 |
| `lottery_rules` | `region_code` | admin/auto | 查询/活动页 |
| `lottery_periods` | `(region_code, period)` | admin/auto | 用户查询、订阅 |
| `lottery_results` | hash 复合 | admin/auto | 用户匹配（approved） |
| `invoice_histories` | `(openid, hash)` | 用户 | 用户历史页 |

详见 [`docs/collections.md`](docs/collections.md) 与 [`docs/indexes.md`](docs/indexes.md)。

## 四、核心枚举

| 枚举 | 值 |
|---|---|
| RegionLevel | `province` / `planned_city` |
| ProgramStatus | `active` / `paused` / `inactive` / `monitoring` / `manual_only` |
| PeriodStatus | `pending` / `detected` / `parsing` / `parsed` / `published` / `imported` / `verified` / `failed` / `archived` |
| ReviewStatus | `pending` / `approved` / `rejected` / `needs_recheck` |
| QueryStatus | `not_won` / `won` / `pending_draw` / `no_program` / `manual_only` / `error` |
| DrawCycle | `monthly` / `bimonthly` / `quarterly` / `half_year` / `yearly` / `irregular` |

详见 [`docs/enums.md`](docs/enums.md)。

## 五、状态推进逻辑（关键）

### 5.1 地区规则状态机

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
   允许任意切换，但切换必须写入 admin_action_logs
```

### 5.2 期次状态机

```
pending → detected → parsing → parsed → imported → verified → archived
   │         │           │          │           │
   │         │           ▼          ▼           ▼
   │         │        failed ◄── failed ◄── failed
   │         ▼
   │      (skip)
   ▼
published → imported
```

## 六、合规要点

- ⚠️ **绝不保存明文发票号码**——`lottery_results` 与 `invoice_histories` 中所有发票标识都存 hash（SHA-256）
- ⚠️ **导入前确认 `source_url` 可访问**——避免引用死链
- ⚠️ **批量超过 1 万行必须分批**——单批间隔 ≥ 10 秒
- ⚠️ **删除操作禁止**——下架用 `review_status=rejected`
- ⚠️ **港澳台不入库**——`region_code` 不允许 71/81/82 前缀

## 七、与上下游板块的接口

| 板块 | 接口 |
|---|---|
| 第一板块（产品 PRD） | 用户查询流程依赖 `lottery_rules.program_status` 与 `lottery_results` 命中 |
| 第三板块（前端） | `regions` 与 `lottery_rules` 字段直读 |
| 第四板块（云函数） | 本设计的字段即云函数读写契约 |
| 第五板块（自动化） | `sources.yaml` → `official_sources` 集合初始化 |

## 八、自检

### 8.1 运行验证

```bash
cd "C:/Users/21402/AppData/Local/hermes/kanban/workspaces/t_a649ffc6"
python self_check.py
python validate_templates.py
```

### 8.2 自检结果（最近一次）

```
=== VALIDATION REPORT ===
regions: 36 (provinces=31, cities=5)
rules: 36
sources: 10
issues: 0
=== END ===
```

模板校验：

```
lottery_results.template.json: ok (2423 bytes)
lottery_results.batch.template.json: ok (4293 bytes)
lottery_periods.template.json: ok (739 bytes)
lottery_rule_update.template.json: ok (1096 bytes)
lottery_results.template.csv: 2 rows
lottery_periods.template.csv: 1 rows
issues: 0
```

### 8.3 验收清单

- [x] 36 个地区，含 31 省 + 5 计划单列市
- [x] 排除港澳台
- [x] lottery_rules 全部 monitoring 默认
- [x] 5 集合设计文档完整
- [x] 索引设计覆盖唯一性 + 复合索引 + 稀疏/部分索引
- [x] 枚举文档覆盖所有 enum 字段
- [x] 导入模板 CSV/JSON 双轨
- [x] 来源配置 10 个示例地区，默认 enabled=false
- [x] 维护指南覆盖角色权限与故障排查
- [x] 自检脚本通过

## 九、未完待办（移交第五板块）

- ⚪ 剩余 26 个地区的 `sources.yaml` 配置——由运营人员补全
- ⚪ `official_sources` / `source_snapshots` / `auto_import_batches` / `auto_parsed_results` 4 个辅助集合——由第五板块 worker 设计
- ⚪ 自动调度器（cron）——由第五板块 worker 部署
- ⚪ admin_action_logs 集合——由第五板块 worker 设计

## 十、变更记录

- 2026-06-18 v1.0 — 第二板块全部产出完成，自检通过