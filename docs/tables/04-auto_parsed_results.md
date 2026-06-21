# 表设计 4/4 — auto_parsed_results（自动解析临时结果表）

> 来源：开发指南 §五.5
> 用途：临时存放解析出的中奖行；**不直接参与用户查询**；只有审核通过并迁移到 `lottery_results` 后才生效。

## 1. 字段定义

```json
{
  "_id": "string",
  "batch_id": "",                          // 关联 auto_import_batches._id
  "region_code": "440300",
  "period": "2026-01",
  "row_index": 1,                         // 原始公告中的行号，便于人工对照
  "raw_invoice_code": "044002023111",     // 原始发票代码（仅解析阶段保留，导入后丢弃）
  "raw_invoice_number": "12345678",       // 原始发票号码（仅解析阶段保留）
  "invoice_code_hash": "",                // SHA-256(code + salt)  用于匹配
  "invoice_number_hash": "",              // SHA-256(number + salt)
  "invoice_number_masked": "****5678",    // 脱敏展示
  "invoice_date": "2026-01-15",
  "invoice_amount": 88.5,
  "prize_level": "一等奖",                // 自由文本，写入 lottery_results 前标准化
  "prize_level_code": "T1",               // 解析器归一化：T1/T2/T3/.../OTH
  "prize_amount": 1000,
  "claim_deadline": "2026-04-10",
  "confidence": 0.95,                     // 单行置信度
  "parse_warnings": [],                   // ["金额格式异常", "缺少发票代码"]
  "needs_manual_fix": false,              // 是否需要管理员手工修正
  "editor_overrides": {},                 // 管理员在审核页修改后存此处（diff）
  "source_url": "",                       // 冗余
  "source_snapshot_id": "",               // 冗余
  "created_at": "date"
}
```

## 2. 关键约束

- **不参与查询**：`mini-program` / `queryLottery` 等用户侧云函数**严禁**读 `auto_parsed_results`。
- **审核通过迁移**：`adminReviewAutoBatch`（approve 分支）批量读 `auto_parsed_results` → 写 `lottery_results`，完成后**事务删除**本表对应行（保留 audit log 在 `admin_audit_logs`）。
- **回滚**：`adminRollbackBatch` 走 `auto_import_batches.status=rolled_back` → 删除 `lottery_results`（带 `import_batch_id` 过滤）→ 恢复 `lottery_periods.status`。
- **去重键**：`invoice_code_hash + invoice_number_hash + period + region_code` 在批次内唯一；跨批次去重交给 `lottery_results` 的复合唯一索引兜底。

## 3. 索引

| 索引名 | 字段 | 用途 |
|---|---|---|
| `idx_batch` | `batch_id, row_index` | 按批次行号排序 |
| `uniq_invoice_in_batch` | `batch_id, invoice_code_hash, invoice_number_hash` UNIQUE | 批次内去重 |
| `idx_region_period` | `region_code, period, invoice_number_hash` | 自动迁移时按地区取数 |
| `idx_needs_fix` | `needs_manual_fix, confidence` | 审核页优先展示低置信度行 |

## 4. 数据生命周期

| 状态 | 处置 |
|---|---|
| `auto_parsed_results` 关联的 batch 处于 `pending_review` | 保留，等待审核 |
| batch `approved` 并成功迁移 | 立即删除本表对应行（保留 audit log） |
| batch `rejected` | 删除本表对应行（保留 audit log） |
| batch `failed` | 保留 30 天后清理（snapshot 仍存于 `source_snapshots`） |

## 5. 字段标准化规则

- `prize_level_code` 由解析器在写入前归一化：
  | 原始文本示例 | code |
  |---|---|
  | 一等奖 / 特等奖 / 头奖 | `T1` |
  | 二等奖 | `T2` |
  | 三等奖 | `T3` |
  | 四等奖 / 参与奖 | `OTH` |
  | 其它无法识别 | `OTH`，`parse_warnings` 加 `"prize_level_unknown"` |
- `invoice_amount` 必须是数字（单位：元，保留 2 位小数）。
- `claim_deadline` 缺省时从 `auto_import_batches.detected_claim_deadline` 继承。

## 6. 解析器输出口径

```js
// parsers/generic_pdf.js
return {
  rows: [
    {
      row_index: 1,
      raw_invoice_code: "044002023111",
      raw_invoice_number: "12345678",
      invoice_date: "2026-01-15",
      invoice_amount: 88.5,
      prize_level: "一等奖",
      prize_amount: 1000,
      confidence: 0.96,
      parse_warnings: []
    }
  ],
  detected_period: "2026-01",
  detected_period_name: "2026年第1期",
  detected_draw_date: "2026-02-10",
  detected_claim_deadline: "2026-04-10",
  prize_level_summary: { "一等奖": 1, "二等奖": 5 },
  confidence: 0.92,         // 批次整体
  low_confidence_row_count: 0,
  row_count_match: true
};
```
