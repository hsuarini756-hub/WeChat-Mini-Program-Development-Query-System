# 来源配置说明 — 第二板块

> 来源：依据 `config/sources.yaml` 的字段定义
> 用途：解释 sources.yaml 中各字段的含义与维护流程

## 1. 配置字段说明

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `region_code` | string(6) | 是 | 关联 regions.region_code |
| `source_name` | string | 是 | 来源名称（官方门户/专题页） |
| `source_type` | enum | 是 | 见下表 |
| `source_url` | string(url) | 是 | 入口 URL |
| `parser_strategy` | enum | 是 | 解析策略，决定使用哪个抓取器 |
| `fetch_cron` | string | 否 | cron 表达式，空则不自动 |
| `fetch_interval_hours` | int | 否 | 间隔小时数（与 cron 二选一） |
| `keyword_filter` | string[] | 是 | 关键字命中即视为相关公告 |
| `exclude_keywords` | string[] | 否 | 反向过滤 |
| `min_content_length` | int | 否 | 内容长度阈值，过短视为无效 |
| `priority` | int | 是 | 1..10，调度优先级 |
| `expected_period_format` | enum | 否 | 期望的期次格式 |
| `notes` | string | 否 | 内部备注 |
| `enabled` | bool | 是 | 是否启用自动抓取 |

## 2. 枚举定义

### 2.1 source_type

| 值 | 含义 |
|---|---|
| `tax_portal_homepage` | 税务局门户首页（通用列表） |
| `tax_notice_list` | 公告列表页（带分页） |
| `tax_notice_topic` | 专题/活动页（单页或长列表） |
| `official_wechat_mp` | 官方微信公众号文章（爬虫受限） |
| `rss` | RSS 订阅 |
| `manual_only` | 暂时不支持自动抓取 |

### 2.2 parser_strategy

| 值 | 解析器 | 适用场景 |
|---|---|---|
| `html_list_v1` | 通用 HTML 列表解析器 | 公告列表页 |
| `html_table_v1` | HTML 表格解析器 | 中奖名单表格 |
| `json_api_v1` | JSON API 解析器 | 开放数据接口 |
| `pdf_v1` | PDF 解析器 | PDF 公告 |
| `screenshot_ocr_v1` | 截图 OCR 解析器 | 微信公众号文章 |
| `none` | 不解析，仅缓存原文 | 临时监测 |

### 2.3 expected_period_format

| 值 | 格式示例 |
|---|---|
| `YYYY-MM` | 2026-01 |
| `YYYY-MM-NN` | 2026-01-01 |
| `YYYY-Qn` | 2026-Q1 |
| `YYYY-Hn` | 2026-H1 |
| `YYYY` | 2026 |
| `irregular` | 字符串期次 |

## 3. 当前覆盖说明

sources.yaml 中已经为 10 个高优先级地区预填了示例配置（北京、上海、江苏、浙江、广东、深圳、大连、宁波、厦门、青岛）：

- 所有 URL 仅作为占位示例，运营人员需手工校验可达性
- 其余 25 个地区暂无明确活动入口或属于人工维护，由运营人员在后台手动添加
- 所有来源默认 `enabled=false`，需要人工开启自动抓取

## 4. 调度策略

### 4.1 频率档位

| 优先级 | 推荐间隔 | 适用 |
|---|---|---|
| 1-3 | 72h | 长期 inactive 地区 |
| 4-6 | 24h | 一般监测 |
| 7-8 | 12h | 活跃活动地区 |
| 9-10 | 6h | 抽奖日临近重点监测 |

### 4.2 调度时间窗口

- 抓取任务集中在 **工作日 08:00 - 22:00**（UTC+8），避开 23:00-07:00 减少对官方站点压力
- 开奖日前 7 天升级优先级（如 priority 5 → 8）
- 开奖日当天 priority +2，且每次 fetch 必须触发解析

### 4.3 失败重试

- 网络错误：指数退避（5min / 30min / 2h / 12h）共 4 次
- 解析失败：标记 `last_parse_failed=true`，24h 后重试
- 连续 7 天失败：降 priority 一档并写入 `admin_note`

## 5. 启用流程

1. 运营人员确认 URL 可访问 + 关键词命中正确
2. 在后台管理将 `enabled` 设为 `true`
3. 第五板块 worker 监听 `official_sources` 集合中 enabled=true 的记录，将其纳入调度
4. 自动任务首次抓取 → `source_snapshots` 落库 → 触发解析 → 进入第五板块流程

## 6. 与第五板块的接口

| 第二板块（此文件） | 第五板块（集合） |
|---|---|
| `region_code` | `official_sources.region_code` |
| `source_name` | `official_sources.name` |
| `source_type` | `official_sources.type` |
| `source_url` | `official_sources.url` |
| `parser_strategy` | `official_sources.parser` |
| `fetch_cron` / `fetch_interval_hours` | `official_sources.schedule` |
| `enabled` | `official_sources.enabled` |
| （自动产生） | `source_snapshots` / `auto_import_batches` / `auto_parsed_results` |

## 7. 验收清单

- [ ] 所有 `region_code` 在 regions 集合存在
- [ ] 所有 `source_url` 可正常访问（手工 curl 验证）
- [ ] `keyword_filter` 至少有 2 个关键词
- [ ] `fetch_cron` 与 `fetch_interval_hours` 不同时为空
- [ ] `priority` 在 1..10 范围
- [ ] `expected_period_format` 与 lottery_rules.period_rule 一致（若 lottery_rules 中已填）
- [ ] `enabled=false` 默认值（等待人工复核）
- [ ] YAML 格式可被后端加载器解析