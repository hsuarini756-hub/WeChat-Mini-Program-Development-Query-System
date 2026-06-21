# 有奖发票小程序 — 云函数 API 文档

> 版本：1.0.0
> 基础 URL：`https://cloudbase.net/{env}/{functionName}`
> 鉴权：用户侧 cloudbase 自动注入 OPENID；后台侧 `admin_token` 字段
> 通用响应：`{ errcode: 'OK' | 'E0xxx' | ..., errmsg: string, data: any }`

---

## 0. 调用约定

所有云函数都返回统一 envelope：

```json
{ "errcode": "OK", "errmsg": "success", "data": { /* payload */ } }
```

错误码见 `docs/errorCodes.md`。

调用方约定：
- 用户侧：必须使用 CloudBase 微信小程序 SDK 调用，OPENID 只取云环境上下文，不接收客户端传入的 `openid`
- 后台侧：POST 请求 body 中 `admin_token` 必须为当前有效的 24h token
- 自动化侧：仅供定时器或后台触发，必须带 `task_token` 或 `admin_token`
- 上传前客户端加固见 `docs/security-hardening.md`

---

## 一、用户侧云函数（13 个）

### 1.1 login
- **目的**：用户登录换取 openid 与 user_id
- **输入**：`{}`（无显式参数；依赖 wx.login）
- **输出**：
  ```json
  { "openid": "oXXXX...", "user_id": "uXXXX", "is_new_user": false }
  ```
- **错误**：`AUTH_REQUIRED`、`INTERNAL`

### 1.2 parseInvoice
- **目的**：解析发票二维码文本（增值税电子发票/纸质票）
- **输入**：`{ raw_qr_text: string }`
- **合规**：只接收二维码文本，不上传、不保存完整发票图片或原件照片。
- **输出**：
  ```json
  {
    "invoice_code": "011002000000",
    "invoice_number": "12345678",
    "invoice_date": "2024-05-20",
    "invoice_amount": 1234.56,
    "check_code_last6": "ABC123",
    "is_full_digital": true,
    "format": "01_digital"
  }
  ```
- **错误**：`INVALID_QR`、`INVALID_INVOICE_FIELDS`

### 1.3 detectRegion
- **目的**：识别发票地区
- **输入**：`{ invoice_code, invoice_number?, manual_region_code? }`
- **输出**：
  ```json
  { "region_code": "110000", "region_name": "北京", "confidence": 0.95, "need_manual_select": false }
  ```

### 1.4 queryLottery ★核心
- **目的**：执行完整的"中奖查询"17 步流程
- **输入**：
  ```json
  {
    "invoice_code": "011002000000",
    "invoice_number": "12345678",
    "invoice_date": "2024-05-20",
    "invoice_amount": 1234.56,
    "check_code_last6": "ABC123",
    "region_code": "110000"
  }
  ```
- **输出**：
  ```json
  {
    "is_winning": true,
    "prize_level": "一等奖",
    "prize_amount": 5000,
    "period": "2024-05",
    "region_code": "110000",
    "match_fields": ["invoice_number_hash", "invoice_amount"],
    "query_log_id": "ql_xxxx",
    "audit": { "rule_version": "r2025Q1" }
  }
  ```
- **错误**：`RATE_LIMIT`、`NOT_IN_REGION_PERIOD`、`EXCEED_AMOUNT`、`NO_RULE`

### 1.5 saveInvoiceHistory
- **目的**：保存一条发票到历史
- **输入**：
  ```json
  {
    "invoice_code": "...",
    "invoice_number": "12345678",
    "invoice_date": "2024-05-20",
    "invoice_amount": 1234.56,
    "region_code": "110000",
    "region_name": "北京",
    "last_query_errcode": "OK",
    "last_won": false,
    "note": "出差打车"
  }
  ```
- **安全**：明文号码不落库，只存 hash + 脱敏
- **输出**：`{ id, created_at }`

### 1.6 getInvoiceHistory
- **目的**：分页查询当前用户的发票历史
- **输入**：`{ page=1, pageSize=20 }`
- **输出**：`{ list: [...], page, pageSize, has_more }`

### 1.7 deleteInvoiceHistory
- **目的**：软删除一条历史（用户可控删除）
- **输入**：`{ id }`
- **输出**：`{ id }`

### 1.8 getRegions
- **目的**：获取地区列表（小程序首屏）
- **输入**：`{}`
- **输出**：`{ list: [{ region_code, region_name, region_short, program_status }] }`

### 1.9 getRegionDetail
- **目的**：查看地区详情与规则摘要
- **输入**：`{ region_code }`
- **输出**：
  ```json
  {
    "region_code": "110000", "region_name": "北京",
    "program_status": "active", "official_url": "...",
    "rule": {
      "period_type": "monthly",
      "require_invoice_amount_min": 50,
      "require_invoice_amount_max": 0,
      "require_categories": [],
      "exclude_categories": ["金融保险"],
      "draw_offset_days": 10
    }
  }
  ```

### 1.10 getClaimGuide
- **目的**：领奖指引（步骤、所需材料、截止天数）
- **输入**：`{ region_code }`
- **输出**：`{ steps, materials, deadline_days, url }`

### 1.11 submitFeedback
- **目的**：用户反馈
- **输入**：`{ type: 'bug'|'suggestion'|'complaint'|'other', content, contact? }`
- **输出**：`{ id }`

### 1.12 subscribeDrawNotice
- **目的**：订阅开奖通知
- **输入**：`{ region_code, enabled=true }`
- **输出**：`{ id, enabled }`

### 1.13 trackAdEvent
- **目的**：广告埋点
- **输入**：`{ position: 'banner'|'interstitial'|'reward_video'|'native'|'splash', event: 'impression'|'click'|'reward'|'skip'|'close', ad_unit_id, reward_granted? }`
- **输出**：`{ recorded: true }`

---

## 二、后台侧云函数（11 个）

> 所有后台函数都需 `admin_token`（adminLogin 签发的 24h token）

### 2.1 adminLogin
- **输入**：`{ username, password }`
- **输出**：`{ username, role, token, expires_at }`

### 2.2 adminUpdateRegionRule
- **输入**：`{ admin_token, region_code, period_type?, require_invoice_amount_min?, require_invoice_amount_max?, require_categories?, exclude_categories?, draw_offset_days?, program_status?, notes? }`
- **输出**：`{ id, result: 'updated'|'created' }`

### 2.3 adminCreatePeriod
- **输入**：`{ admin_token, region_code, period: '2024-05', period_name?, draw_date, invoice_date_from?, invoice_date_to?, status? }`
- **日期规则**：`draw_date`、`invoice_date_from`、`invoice_date_to` 可填 `未知`；官方未明确时不要自行推断。
- **输出**：`{ id, period }`

### 2.4 adminImportResults
- **输入**：`{ admin_token, region_code, period, winning_items: [{ invoice_code?, invoice_number, invoice_date, invoice_amount, prize_level?, prize_amount?, check_code_last6?, is_full_match?, match_fields? }], published_source? }`
- **输出**：`{ success, failed, failed_details }`
- **安全**：winning_items 明文不落库，全部 hash

### 2.5 adminGetDashboard
- **输入**：`{ admin_token }`
- **输出**：
  ```json
  {
    "generated_at": 1700000000000,
    "regions": { "total": 36, "by_program_status": { "active": 30, "monitoring": 6 } },
    "rules_count": 36,
    "pending_batches": [{ "id": "...", "region_code": "...", "candidate_count": 1000, "auto_score": 0.82 }],
    "source_health": { "ok": 40, "degraded": 5, "down": 1 },
    "queries_last_24h": 12345
  }
  ```

### 2.6 adminReviewAutoBatch
- **输入**：`{ admin_token, batch_id }`
- **行为**：把 auto_import_batches 标记 approved，把 items 写入 lottery_results，更新 lottery_periods.status='drawn'
- **输出**：`{ imported, failed }`

### 2.7 adminRejectAutoBatch
- **输入**：`{ admin_token, batch_id, reason }`
- **行为**：标记 rejected，不下发 lottery_results
- **输出**：`{ id, status: 'rejected' }`

### 2.8 adminRetryParseSource
- **输入**：`{ admin_token, snapshot_id }`
- **行为**：重新触发 parseNoticeContent 解析；返回解析结果
- **输出**：`{ ...parseNoticeContent.data }`

### 2.9 adminUpdateSource
- **输入**：`{ admin_token, source_id?, region_code, source_name?, source_type?, url?, parser_module?, verify_status?, enabled? }`
- **规则**：新建来源默认 `verify_status=pending` 且停用；只有 `verify_status=verified` 才允许启用；URL 必须为 HTTPS。
- **输出**：`{ id, result: 'created'|'updated' }`

### 2.10 adminListSources
- **输入**：`{ admin_token, region_code?, limit? }`
- **输出**：`[{ id, source_name, region_code, url, parser_module, verify_status, enabled, health_status }]`

### 2.11 adminDeleteSource
- **输入**：`{ admin_token, source_id }`
- **行为**：软删除公开来源并停用，保留审计日志。
- **输出**：`{ id }`

---

## 三、自动化侧云函数（9 个）

> 触发器：CloudBase 定时器（cron）
> 不直接对外暴露；手动触发通过 `cloudbase.callFunction({ name, data })`

### 3.1 scheduledCheckSources
- **触发器**：cron `*/30 * * * *`（每 30 分钟）
- **行为**：遍历 enabled sources，调 fetchOfficialSource
- **入参**：`{ task_token, dry_run?: bool }`；后台手动触发可用 `{ admin_token, dry_run?: bool }`
- **输出**：`{ total, triggered, skipped, failed }`

### 3.2 fetchOfficialSource
- **入参**：`{ source_id, task_token? }` 或 `{ source_id, admin_token? }`
- **行为**：HTTP 拉取 URL → 写 source_snapshots → 调 detectNoticeType
- **输出**：`{ snapshot_id, fetched, duration_ms }`

### 3.3 detectNoticeType
- **入参**：`{ snapshot_id, task_token? }` 或 `{ snapshot_id, admin_token? }`
- **行为**：基于关键词打分 → 写 detected_type / detected_confidence
- **输出**：`{ detected_type, confidence, score }`

### 3.4 parseNoticeContent
- **入参**：`{ snapshot_id, task_token? }` 或 `{ snapshot_id, admin_token? }`
- **行为**：抽取号码/日期 → 调 createAutoImportBatch
- **输出**：`{ items_count, period, batch_id }`

### 3.5 parseAttachment
- **入参**：`{ snapshot_id, url?, task_token? }` 或 `{ snapshot_id, url?, admin_token? }`
- **行为**：解析 PDF 附件；生产建议接 pdf-parse
- **输出**：`{ items_count, amounts_count, dates_count }`

### 3.6 createAutoImportBatch
- **入参**：`{ region_code, period, items: [...], snapshot_id, task_token? }` 或后台 `{ admin_token, ... }`
- **行为**：写 auto_import_batches（pending_review）。未审核批次不参与查询、不触发用户匹配。
- **输出**：`{ batch_id, candidate_count, auto_score }`

### 3.7 autoMatchPendingInvoices
- **入参**：`{ region_code, period, task_token? }` 或 `{ region_code, period, admin_token? }`
- **行为**：仅使用正式 `lottery_results.review_status=approved` 的数据匹配用户历史，写 user_hit_notifications 和 user_prize_records；触发 sendDrawNotifications
- **输出**：`{ matched }`

### 3.8 sendDrawNotifications
- **入参**：`{ region_code, period, task_token?, dry_run? }` 或 `{ region_code, period, admin_token?, dry_run? }`
- **行为**：给未发送的 user_hit_notifications 发送轻提示订阅消息；不在消息中展示中奖金额或完整发票信息；标记 sent=true
- **输出**：`{ sent, failed, dryRun }`

### 3.9 sourceHealthCheck
- **触发器**：cron `0 */6 * * *`（每 6 小时）
- **行为**：根据 last_success_at 时间窗判定 ok/degraded/down
- **入参**：`{ task_token }` 或 `{ admin_token }`
- **输出**：`{ total, ok, degraded, down, unknown }`

---

## 四、CloudBase 触发器配置

| 函数 | 触发器 | Cron |
|---|---|---|
| scheduledCheckSources | 定时器 | `*/30 * * * *` |
| sourceHealthCheck | 定时器 | `0 */6 * * *` |
| sendDrawNotifications | 定时器 | `0 11 * * *` |
| parseNoticeContent | 由 detectNoticeType 调用 | - |
| autoMatchPendingInvoices | 由 adminImportResults / adminReviewAutoBatch 审核导入后调用 | - |
| sendDrawNotifications | 由 autoMatchPendingInvoices 调用 | - |

---

## 五、限流策略

- queryLottery：每 openid 每分钟 30 次
- saveInvoiceHistory：每 openid 每分钟 30 次
- submitFeedback：每 openid 每分钟 5 次
- trackAdEvent：每 openid 每分钟 60 次
- adminLogin：每 username 每分钟 5 次
- 超出返回 `E0003 RATE_LIMIT`

---

## 六、新增：中奖金额统计与利润台账

### 6.1 savePrizeRecord
- **目的**：用户手动保存一条中奖金额记录；queryLottery 命中中奖时只有显式传 `save_prize_record=true` 才写入。
- **输入**：`{ region_code, region_name?, period?, invoice_number?, invoice_number_hash?, invoice_number_masked?, prize_level?, prize_amount, prize_date?, source_type?, source_result_id?, note? }`
- **隐私**：不保存完整发票号码；如传入 invoice_number，仅服务端生成 HMAC 后保存 hash 和脱敏号。
- **输出**：`{ id, prize_amount, prize_date }`

### 6.2 getUserPrizeStats
- **目的**：用户后台展示当前中奖总金额、各地区分别中奖金额和中奖记录列表。
- **输入**：`{ page?, pageSize? }`
- **输出**：
```json
{
  "total_prize_amount": 500,
  "record_count": 2,
  "region_totals": [
    { "region_code": "440300", "region_name": "深圳市", "prize_amount": 500, "record_count": 2 }
  ],
  "records": []
}
```

### 6.3 deletePrizeRecord
- **目的**：用户删除某条中奖金额记录。
- **输入**：`{ id }`
- **行为**：软删除，仅删除用户侧记录，不影响正式开奖结果。

### 6.4 saveProfitLedger
- **目的**：利润计算器。记录某天获得发票的花销、中奖金额和利润。
- **输入**：`{ record_date, expense_amount, prize_amount, ticket_count?, region_code?, region_name?, note? }`
- **计算**：`profit_amount = prize_amount - expense_amount`
- **示例**：今日花销 300 元，中奖 500 元，利润为 200 元。
- **输出**：`{ id, profit_amount, record_date }`

### 6.5 getProfitLedger
- **目的**：读取利润台账和汇总，让用户直观看到总花销、总中奖、总利润。
- **输入**：`{ page?, pageSize? }`
- **输出**：`{ summary: { expense_amount, prize_amount, profit_amount, ticket_count, record_count }, records: [] }`

### 6.6 deleteProfitLedger
- **目的**：删除某条利润台账记录。
- **输入**：`{ id }`

---

## 七、开奖模式与期次字段

地区规则 `lottery_rules.draw_mode` 支持：
- `instant`：即时开奖
- `scheduled`：定期开奖
- `hybrid`：即时 + 定期开奖

查询结果会返回：
- `draw_mode`
- `period`
- `period_name`
- `invoice_date_from`
- `invoice_date_to`
- `draw_date`
- `candidate_results`

如果官方未明确本期起止日期或开奖日期，字段统一返回 `未知`，前端不要自行猜测。

中奖结果会额外返回：
- `prize_amount`
- `prize_amount_text`
- `display_emoji`
- `display_title`
- `display_message`
