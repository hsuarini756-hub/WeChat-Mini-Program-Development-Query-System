# 表设计 2/4 — source_snapshots（来源快照表）

> 来源：开发指南 §五.3
> 用途：保留每次抓取的「原始证据」快照；通过 `source_hash` 防止重复处理同一公告；是人工审核与回滚的唯一证据来源。

## 1. 字段定义

```json
{
  "_id": "string",                     // 24 字符 ObjectId
  "source_id": "src_sz_default",       // 关联 official_sources._id
  "region_code": "440300",
  "source_url": "",                    // 公告原文 URL
  "title": "",                         // 公告标题
  "published_at": "",                  // 公告声明的发布时间（页面提取）
  "fetched_at": "",                    // 本系统抓取时间
  "content_hash": "",                  // SHA-256(raw_text) — 内容指纹
  "source_hash": "",                   // SHA-256(source_id + url + content_hash) — 全局去重键
  "raw_text": "",                      // 抓取的正文（去除 HTML）
  "raw_html": "",                      // 抓取的原始 HTML（可选，仅 web_page 类型存）
  "raw_storage_path": "",              // PDF/Word/Excel/图片等附件上传到云存储后的 fileID
  "raw_size_bytes": 0,                 // 原始文件字节数
  "raw_mime_type": "",                 // text/html | application/pdf | image/png ...
  "attachment_urls": [],               // 公告内嵌的附件链接列表
  "matched_keywords": ["有奖发票", "开奖"],
  "detected_notice_type": "lottery_result", // detectNoticeType 产物
  "detect_confidence": 0.93,           // 公告识别置信度（0-1）
  "status": "parsed",                  // 见下方枚举
  "parse_error": "",                   // 解析失败时的错误信息
  "linked_batch_id": "",               // 解析成功后指向 auto_import_batches._id
  "fetch_duration_ms": 0,              // 抓取耗时
  "http_status": 200,                  // 最近一次抓取的 HTTP 状态码
  "created_at": "date"
}
```

## 2. 枚举

### status
| 取值 | 含义 |
|---|---|
| `raw` | 已抓取原文，等待识别 |
| `identified` | detectNoticeType 已识别 notice_type |
| `parsing` | parseNoticeContent 解析中 |
| `parsed` | 解析成功，等待审核 |
| `failed` | 解析失败，保留原文供人工 |
| `skipped_duplicate` | 与已存在 source_hash 重复，主动跳过 |
| `skipped_irrelevant` | 关键词未命中，被识别为无关公告 |

### detected_notice_type
| 取值 | 含义 |
|---|---|
| `lottery_result` | 开奖结果公告 |
| `program_rule` | 活动规则公告 |
| `program_pause` | 暂停公告 |
| `claim_notice` | 兑奖公告 |
| `unknown` | 未知公告 |

## 3. 索引

| 索引名 | 字段 | 用途 |
|---|---|---|
| `uniq_source_hash` | `source_hash` UNIQUE | 全局去重主键 |
| `idx_source_id` | `source_id, fetched_at` | 按来源倒序追溯 |
| `idx_status_notice_type` | `status, detected_notice_type` | 审核页查询 |
| `idx_linked_batch` | `linked_batch_id` | 反查批次 |
| `idx_region_fetched` | `region_code, fetched_at` | 日志页按地区筛选 |

## 4. 数据生命周期

- `status=raw|identified|parsing` 超过 24h 仍无后续 → 清理任务自动改为 `failed` 并记日志。
- `status=parsed|failed` 保留 ≥ 365 天。
- `raw_html` / `raw_storage_path` 在人工审核通过且 `auto_import_batches.status=imported` 30 天后，可迁移到冷存储或删除以节省成本。

## 5. 关键不变量

- `source_hash` 在写入前由 fetchOfficialSource 计算并预检：若已存在则不写新文档、改为 `skipped_duplicate` 计数。
- `raw_text` 不允许包含任何用户 PII；若有 `invoice_number` 等敏感字段，应在写入前调用 §common/redact.js 脱敏。
