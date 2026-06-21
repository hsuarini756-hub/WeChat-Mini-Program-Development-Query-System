# 有奖发票小程序 — 错误码文档

> 来源：开发指南第 868-882 行
> 实现：`utils/errorCodes.js`
> 统一响应 envelope：`{ errcode, errmsg, data }`

## 错误码分类速查

| 范围 | 类别 |
|---|---|
| `E0001-E0099` | 通用错误（参数/认证/限流） |
| `E0100-E0199` | 发票字段相关 |
| `E0200-E0299` | 地区相关 |
| `E0300-E0399` | 期次相关 |
| `E0400-E0499` | 抽奖规则相关 |
| `E0500-E0599` | 解析/OCR/PDF 相关 |
| `E0600-E0699` | 数据源爬虫相关 |
| `E0700-E0799` | 后台鉴权 |
| `E0800-E0899` | 导入/审核 |
| `E0900-E0999` | 通知/订阅消息 |
| `E1000-E1999` | 保留：业务自定义 |

## 通用错误（E00xx）

| 错误码 | 含义 | HTTP 等价 | 触发条件 |
|---|---|---|---|
| `OK` | 成功 | 200 | 默认成功 |
| `E0001` | `INVALID_PARAM` 参数缺失或类型错 | 400 | 必填字段为空、类型不符 |
| `E0002` | `AUTH_REQUIRED` 未登录 | 401 | 没有 openid / admin_token 缺失 |
| `E0003` | `RATE_LIMIT` 触发限流 | 429 | 命中窗口计数 |
| `E0004` | `FORBIDDEN` 越权访问 | 403 | openid 不匹配 |
| `E0005` | `NOT_FOUND` 资源不存在 | 404 | 集合/记录未找到 |
| `E0006` | `CONFLICT` 状态冲突 | 409 | 重复创建、状态不允许操作 |
| `E0007` | `INTERNAL` 服务器内部错误 | 500 | 未捕获异常 |
| `E0008` | `UPSTREAM_DOWN` 上游依赖不可用 | 502 | 第三方服务异常 |
| `E0009` | `PARAM_INVALID` 参数格式错 | 400 | 类型/格式/长度校验失败 |

## 发票字段（E01xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0101` | `INVALID_INVOICE_FIELDS` | invoice_code / invoice_number / invoice_date / invoice_amount 不全 |
| `E0102` | `INVALID_QR` | QR 文本格式无法解析 |
| `E0103` | `INVOICE_AMOUNT_NEGATIVE` | 金额为负或 0 |
| `E0104` | `INVOICE_DATE_FUTURE` | 开票日期在未来 |
| `E0105` | `INVOICE_TOO_OLD` | 超过 6 个月 |
| `E0106` | `INVOICE_DUPLICATE` | 同号同金额已存在记录 |

## 地区（E02xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0201` | `REGION_NOT_FOUND` | region_code 不在 regions 集合 |
| `E0202` | `REGION_DISABLED` | region.enabled=false |
| `E0203` | `REGION_PROGRAM_PAUSED` | program_status ∈ {paused, manual_only} |
| `E0204` | `REGION_PROGRAM_MONITORING` | 监控态（仍可查但不参与抽奖） |
| `E0205` | `REGION_RULE_CONFLICT` | 同一 region+period 规则已存在 |

## 期次（E03xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0301` | `PERIOD_NOT_FOUND` | lottery_periods 中无该期次 |
| `E0302` | `PERIOD_NOT_YET` | 还未到开奖时间 |
| `E0303` | `PERIOD_DRAW_DATE_PASSED` | 错过当期次，需走历史查询 |
| `E0304` | `PERIOD_DATA_MISSING` | 该期次数据缺失 |
| `E0305` | `NOT_IN_REGION_PERIOD` | 发票不在当期次地区范围内 |

## 规则（E04xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0401` | `NO_RULE` | 地区未配置 lottery_rules |
| `E0402` | `EXCEED_AMOUNT` | 金额超上限 |
| `E0403` | `BELOW_MIN_AMOUNT` | 金额低于下限 |
| `E0404` | `EXCLUDED_CATEGORY` | 命中黑名单品类 |
| `E0405` | `CATEGORY_NOT_ALLOWED` | 不在允许品类内 |

## 解析（E05xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0501` | `PARSE_FAILED` | 解析异常（OCR/PDF） |
| `E0502` | `PARSE_EMPTY` | 解析结果为空 |
| `E0503` | `PARSE_LOW_CONFIDENCE` | 置信度低于阈值 |
| `E0504` | `PDF_TOO_LARGE` | PDF 超 5MB |
| `E0505` | `PDF_CORRUPT` | PDF 文件损坏 |

## 数据源（E06xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0601` | `SOURCE_FETCH_FAILED` | HTTP 拉取失败 |
| `E0602` | `SOURCE_NOTICE_UNCHANGED` | 与上次相比无变化（未产生新快照） |
| `E0603` | `SOURCE_HEALTH_DOWN` | 数据源健康度 down |
| `E0604` | `SOURCE_PARSER_MISSING` | parser_module 不存在 |
| `E0605` | `SOURCE_BOT_BLOCKED` | 触发了反爬 |

## 后台鉴权（E07xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0701` | `ADMIN_AUTH_FAILED` | 用户名/密码错或 token 失效 |
| `E0702` | `ADMIN_DISABLED` | 账号被禁用 |
| `E0703` | `ADMIN_PERMISSION_DENIED` | 角色权限不足 |
| `E0704` | `ADMIN_TOKEN_EXPIRED` | 24h token 过期 |

## 导入审核（E08xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0801` | `IMPORT_FAILED` | 导入失败（全部失败） |
| `E0802` | `IMPORT_PARTIAL` | 部分成功（success > 0 && failed > 0） |
| `E0803` | `IMPORT_BATCH_NOT_FOUND` | 批次不存在 |
| `E0804` | `IMPORT_BATCH_ALREADY_REVIEWED` | 已审核过 |
| `E0805` | `IMPORT_FORMAT_INVALID` | 导入格式错 |

## 通知（E09xx）

| 错误码 | 含义 | 触发条件 |
|---|---|---|
| `E0901` | `SUBSCRIBE_SEND_FAILED` | 订阅消息发送失败 |
| `E0902` | `SUBSCRIBE_NO_AUTH` | 用户未授权订阅 |
| `E0903` | `SUBSCRIBE_TEMPLATE_NOT_FOUND` | 模板 ID 未配置 |
| `E0904` | `SUBSCRIBE_QUOTA_EXCEEDED` | 单用户配额耗尽 |

## 前端展示建议

- 客户端根据 `errcode` 前缀决定是否 toast：
  - `E0003/E0902` → 静默或友好文案"操作太频繁，请稍后"
  - `E0203/E0204` → 提示"该地区当前暂停/监控"
  - `E0302/E0303` → 提示期次时间
  - `E0402/E0403/E0404` → 展示原因
  - 其它 → "服务暂时不可用，请稍后重试"
- 文案统一在 `i18n/zh-CN.json` 中按 errcode 维护
