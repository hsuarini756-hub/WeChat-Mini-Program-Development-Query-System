# 有奖发票小程序 — 后端实现

> 来源依据：`有奖发票小程序开发指南.txt` 第 691-923 行（第四板块）
> 实现者：mini4 看板任务 t_4042c00d
> 产出日期：2026-06-18

## 目录结构

```
t_4042c00d/
├── README.md                 # 本文件
├── docs/
│   ├── API.md                # 云函数 API 文档（用户/后台/自动化 共 31 个）
│   ├── errorCodes.md         # 错误码体系
│   └── dataSecurity.md       # 数据安全与脱敏规范
├── utils/
│   ├── errorCodes.js         # 统一错误码 + buildResponse
│   ├── hash.js               # SHA-256 单向哈希（敏感字段）
│   ├── mask.js               # 脱敏函数（发票号/openid 等）
│   ├── normalize.js          # 日期/期次/金额/地区规范化
│   ├── invoiceParser.js      # 增值税发票 QR 文本解析
│   ├── regionResolver.js     # 发票代码前 4 位推省/直辖市
│   ├── regionRuleLookup.js   # 期次类型归属判断
│   ├── logger.js             # 云函数日志封装
│   ├── cloudbase.js          # CloudBase 公共初始化 + 限流
│   ├── adminAuth.js          # 后台 PBKDF2 + 24h token 鉴权
│   └── httpClient.js         # 官方数据源 HTTP 抓取 + HTML 清理
├── db/
│   ├── init.js               # 集合与索引初始化（13 个集合）
│   ├── initDB.js             # 一次性部署入口
│   └── package.json
└── cloudfunctions/
    ├── login/                (1) 用户登录
    ├── parseInvoice/         (2) QR 解析
    ├── detectRegion/         (3) 地区识别
    ├── queryLottery/         (4) ★中奖查询核心 17 步
    ├── saveInvoiceHistory/   (5) 保存发票历史
    ├── getInvoiceHistory/    (6) 查询历史
    ├── deleteInvoiceHistory/ (7) 删除历史
    ├── getRegions/           (8) 地区列表
    ├── getRegionDetail/      (9) 地区详情
    ├── getClaimGuide/        (10) 领奖指引
    ├── submitFeedback/       (11) 反馈
    ├── subscribeDrawNotice/  (12) 订阅开奖通知
    ├── trackAdEvent/         (13) 广告埋点
    ├── adminLogin/           (14) 后台登录
    ├── adminUpdateRegionRule/(15) 更新规则
    ├── adminCreatePeriod/    (16) 创建期次
    ├── adminImportResults/   (17) 手工导入结果
    ├── adminGetDashboard/    (18) 仪表盘
    ├── adminReviewAutoBatch/ (19) 审核通过
    ├── adminRejectAutoBatch/ (20) 驳回
    ├── adminRetryParseSource/(21) 重试解析
    ├── adminUpdateSource/    (22) 更新数据源
    ├── scheduledCheckSources/(23) 定时检查源
    ├── fetchOfficialSource/  (24) 抓取官方公告
    ├── detectNoticeType/     (25) 识别公告类型
    ├── parseNoticeContent/   (26) 解析正文
    ├── parseAttachment/      (27) 解析 PDF
    ├── createAutoImportBatch/(28) 创建批次
    ├── autoMatchPendingInvoices/(29) 匹配未查询
    ├── sendDrawNotifications/(30) 发送通知
    └── sourceHealthCheck/    (31) 健康巡检
```

## 数据库集合（13 个）

| 集合 | 用途 |
|---|---|
| `regions` | 地区基础信息 + 状态 |
| `lottery_rules` | 地区抽奖规则 |
| `lottery_periods` | 期次主数据 |
| `lottery_results` | 中奖结果（仅 hash） |
| `invoice_histories` | 用户发票历史（脱敏） |
| `subscriptions` | 订阅开奖 |
| `user_hit_notifications` | 命中通知队列 |
| `ad_events` | 广告埋点 |
| `feedbacks` | 用户反馈 |
| `query_logs` | 查询日志（仅 hash） |
| `auto_import_batches` | 自动批次 |
| `source_snapshots` | 官方源快照 |
| `official_sources` | 数据源配置 |
| `admins` / `admin_audit_logs` | 后台鉴权与审计 |

## 安全要点

- 全部敏感字段（发票号/发票代码/校验码/openid）走 `utils/hash.js` SHA-256 + 盐
- 盐从 `INVOICE_HASH_SALT` 环境变量注入；缺省仅用于开发
- 所有用户侧函数有速率限制（详见 API 文档第五章）
- 后台鉴权：PBKDF2(100k iterations) + HMAC-SHA256 token + 24h TTL
- 详见 `docs/dataSecurity.md`

## 部署顺序

1. `db/initDB` 一次性部署并触发 → 创建所有集合与索引
2. 用户侧 13 个云函数部署
3. 后台侧 9 个云函数部署（先建 admins 集合的第一条记录）
4. 自动化侧 9 个云函数部署；配置定时触发器
5. 配置环境变量：`INVOICE_HASH_SALT` / `ADMIN_TOKEN_SECRET`
6. 小程序前端联调

## 待办（生产化）

- [ ] `parseAttachment` 接 `pdf-parse` 或云端 OCR（当前仅占位）
- [ ] `login` 接入官方 wx.login 获取真实 openid（当前演示为空）
- [ ] `sendDrawNotifications` 接入微信订阅消息真实 channel
- [ ] 加 CI 检查项（见 `docs/dataSecurity.md` 第八章）

