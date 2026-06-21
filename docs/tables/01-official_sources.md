# 表设计 1/4 — official_sources（官方来源配置表）

> 来源：开发指南 §五.2（925-1293 行）
> 用途：登记系统需要监测的所有官方公开信息源；为 `scheduledCheckSources` 调度提供依据。

## 1. 字段定义（Wechat Cloud DB JSON Schema）

```json
{
  "_id": "string",                    // 24 字符 ObjectId 字符串
  "region_code": "440300",            // 行政区划代码（与 lottery_periods.region_code 对齐）
  "region_name": "深圳市",            // 冗余展示字段，避免每次联表
  "source_name": "国家税务总局深圳市税务局公告栏目",
  "source_type": "web_page",          // 见下方枚举
  "source_url": "",                   // 公告栏目首页
  "list_url": "",                     // 列表页/翻页入口
  "rss_url": "",                      // RSS 订阅地址（source_type=rss 时使用）
  "sitemap_url": "",                  // sitemap 地址（source_type=sitemap 时使用）
  "keywords": ["有奖发票", "开奖", "中奖", "摇奖", "兑奖"],
  "exclude_keywords": ["政策解读", "废止", "转载"],
  "check_frequency": "daily",         // 见下方枚举
  "parser_type": "generic_html",      // 见下方枚举
  "requires_manual_review": true,     // 是否强制人工审核（false 时可尝试 auto_approve）
  "is_official_verified": false,      // 来源是否已被运营复核为可用来源
  "auto_import_enabled": false,       // 是否允许全自动入库（满足 §五.10 全部前置条件后才能开启）
  "user_agent": "LotteryHelper/1.0 (+contact-email)",  // 抓取 UA
  "request_timeout_ms": 15000,
  "max_retry": 2,
  "enabled": true,
  "last_checked_at": null,            // 上次开始检查时间（包含失败）
  "last_success_at": null,            // 上次成功抓取时间
  "last_error": "",                   // 最近一次失败原因
  "consecutive_failures": 0,          // 连续失败次数，>5 触发管理员告警并自动 disabled
  "consecutive_success": 0,          // 连续成功次数，>10 且 confidence≥0.95 提示「可考虑自动入库」
  "created_at": "date",
  "updated_at": "date",
  "created_by": "admin_openid"
}
```

## 2. 枚举

### source_type
| 取值 | 含义 |
|---|---|
| `web_page` | 公告列表网页 |
| `rss` | RSS 订阅 |
| `sitemap` | 站点地图 |
| `attachment_index` | 附件列表页 |
| `manual_upload` | 人工上传 |
| `search_page` | 站内搜索结果页 |

### parser_type
| 取值 | 含义 |
|---|---|
| `generic_html` | 通用 HTML 列表/详情 |
| `generic_pdf` | 通用 PDF |
| `generic_excel` | 通用 Excel |
| `generic_word` | 通用 Word |
| `generic_csv` | 通用 CSV |
| `custom_region_parser` | 地区定制解析器（在 `parsers/<region_code>.js` 注册） |
| `manual_only` | 不解析，只入快照供人工处理 |

### check_frequency
| 取值 | cron 表达式建议 |
|---|---|
| `daily` | `0 0 9 * * * *`（每天 9:00） |
| `weekly_3` | `0 0 9 * * * 1,3,5`（每周一三五） |
| `weekly_1` | `0 0 9 * * * 1`（每周一） |
| `monthly_1` | `0 0 9 1 * *`（每月 1 号） |
| `quarterly_1` | `0 0 9 1 */3 *`（每季度） |

## 3. 索引（云数据库控制台创建）

| 索引名 | 字段 | 用途 |
|---|---|---|
| `idx_region_enabled` | `region_code, enabled` | 调度器按地区取数 |
| `idx_enabled_freq` | `enabled, check_frequency` | 调度器全局扫描 |
| `idx_last_checked` | `last_checked_at` | 监控久未巡检的源 |

## 4. 安全 / 合规约束

- `request_timeout_ms` ≤ 30000，且同一 source 两次请求间隔 ≥ 60s（`scheduledCheckSources` 强制 sleep）。
- 不得保存需要登录后才能访问的 URL。
- 不得保存任何验证码 / 反爬绕过参数。
- 抓取失败 5 次连续 → `enabled=false` + 通过 `admin_notifications` 通知管理员。

## 5. 初始化数据样例

```json
[
  {
    "_id": "src_sz_default",
    "region_code": "440300",
    "region_name": "深圳市",
    "source_name": "国家税务总局深圳市税务局 通知公告",
    "source_type": "web_page",
    "source_url": "https://shenzhen.chinatax.gov.cn/",
    "list_url": "https://shenzhen.chinatax.gov.cn/xxgk/tzgg/",
    "rss_url": "",
    "sitemap_url": "",
    "keywords": ["有奖发票", "开奖", "中奖", "摇奖", "兑奖"],
    "exclude_keywords": ["政策解读", "废止", "转载"],
    "check_frequency": "daily",
    "parser_type": "custom_region_parser",
    "requires_manual_review": true,
    "is_official_verified": true,
    "auto_import_enabled": false,
    "user_agent": "LotteryHelper/1.0 (+contact-email)",
    "request_timeout_ms": 15000,
    "max_retry": 2,
    "enabled": true,
    "last_checked_at": null,
    "last_success_at": null,
    "last_error": "",
    "consecutive_failures": 0,
    "consecutive_success": 0,
    "created_at": "2026-06-18T00:00:00.000Z",
    "updated_at": "2026-06-18T00:00:00.000Z",
    "created_by": "system"
  }
]
```
