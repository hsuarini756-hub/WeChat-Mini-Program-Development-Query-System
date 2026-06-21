# 表设计 3/4 — auto_import_batches（自动导入批次表）

> 来源：开发指南 §五.4、§五.9、§五.10
> 用途：跟踪「一次公告 → 一次解析」的全生命周期；审核、回滚、统计的单位。

## 1. 字段定义

```json
{
  "_id": "string",                          // batch_ + 14 位时间戳 + 6 位随机
  "region_code": "440300",
  "source_snapshot_id": "",                 // 关联 source_snapshots._id
  "source_url": "",                         // 冗余展示
  "notice_title": "",
  "detected_period": "2026-01",             // 解析出的期次
  "detected_period_name": "2026年第1期",
  "detected_draw_date": "2026-02-10",
  "detected_claim_deadline": "2026-04-10",
  "result_count": 120,                      // 解析出的中奖条数
  "prize_level_summary": {                  // 各奖项条数
    "一等奖": 1,
    "二等奖": 5,
    "三等奖": 20,
    "参与奖": 94
  },
  "parser_type": "generic_pdf",
  "parser_version": "v1.0.3",               // 解析器版本，便于复现
  "confidence": 0.92,                       // 批次整体置信度（取所有 auto_parsed_results.confidence 平均再按行数加权）
  "low_confidence_row_count": 0,            // 置信度 < 0.60 的行数
  "row_count_match": true,                  // 解析条数是否与公告中公布的统计一致
  "status": "pending_review",               // 见下方枚举
  "error_message": "",
  "rollback_reason": "",                    // 回滚原因
  "rolled_back_from_period": "",            // 回滚时填入被回滚的 lottery_periods._id
  "reviewed_by": "",                        // 审核人 openid
  "reviewer_note": "",                      // 审核意见
  "reviewed_at": null,
  "approved_at": null,
  "imported_at": null,
  "auto_approved": false,                   // 是否为全自动入库（true 时 reviewed_by 为 system）
  "result_count_after_dedup": 118,          // 解析结果去除 hash 重复后的条数
  "linked_period_id": "",                   // 审核通过/导入后填入 lottery_periods._id
  "created_at": "date",
  "updated_at": "date"
}
```

## 2. 枚举 status

| 取值 | 含义 | 触发后置 |
|---|---|---|
| `detected` | 已发现（detectNoticeType 命中） | 触发 parseNoticeContent |
| `parsing` | 解析中 | — |
| `parsed` | 解析完成 | 等待管理员进入 pending_review |
| `pending_review` | 等待人工审核 | 管理员审核 |
| `approved` | 审核通过 | 触发写入 lottery_results |
| `rejected` | 已驳回 | 终止流程 |
| `imported` | 已写入正式数据 | 触发 autoMatchPendingInvoices |
| `failed` | 解析失败 | 管理员介入 |
| `rolled_back` | 已回滚 | 恢复 lottery_periods 状态 |

## 3. 状态机（state machine）

```
detected
  │
  ▼
parsing ──── 失败 ──► failed
  │
  ▼
parsed ── 自动分流 ──► pending_review  (中/低置信度 或 强制人工)
  │                       │
  │                       ▼
  │                    approved ──► imported ──► rolled_back (异常时)
  │                       │
  │                       ▼
  │                    rejected
  │
  └─ 高置信度 + auto_import_enabled ──► approved (auto) ──► imported
```

## 4. 索引

| 索引名 | 字段 | 用途 |
|---|---|---|
| `idx_status_created` | `status, created_at` | 审核页按状态倒序 |
| `idx_region_period` | `region_code, detected_period` | 同地区同期次查重 |
| `idx_snapshot` | `source_snapshot_id` | 反查快照 |
| `idx_reviewed_by` | `reviewed_by, reviewed_at` | 审核人绩效 |
| `idx_confidence` | `confidence` | 自动分流判定 |

## 5. 自动分流规则

`parseNoticeContent` 完成后计算 `confidence`：

| 条件 | 目标 status | 备注 |
|---|---|---|
| `confidence >= 0.95` && `is_official_verified` && `low_confidence_row_count == 0` && `row_count_match == true` && `auto_import_enabled` | `approved` (auto) | 直接走全自动入库 |
| `0.85 <= confidence < 0.95` 或需要修改字段 | `pending_review` | 默认路径 |
| `confidence < 0.60` | `failed` | 直接失败，保留 snapshot 供人工 |
| 解析异常 | `failed` | — |

> ⚠️ 即使走 `approved (auto)`，批次 `status` 仍先 `parsed → approved → imported`，保留完整审计链；`auto_approved=true` 标记由系统而非人。

## 6. 与其他表的关系

```
source_snapshots._id ──► auto_import_batches.source_snapshot_id
auto_import_batches._id ──► auto_parsed_results.batch_id  (1:N)
auto_import_batches._id ──► lottery_results.import_batch_id  (审核通过后 1:N)
auto_import_batches._id ──► lottery_periods.import_batch_id  (1:1)
```
