# 有奖发票查询助手 — 核心用户流程（User Flow）

> 任务 ID：t_751ba563（重做-第一板块）
> 来源：有奖发票小程序开发指南.txt §一.2 第 52-103 行
> 配套：01-PRD.md / 03-page-spec.md
> 编写人：mini1
> 编写时间：2026-06-18
> 版本：v2.0（重做版）

---

## 0. 文档说明

### 0.1 流程总览

本文档覆盖 **6 大核心用户流程** + 4 大异常流程 + 3 大管理员流程，每条流程都配 Mermaid 流程图 + 关键文案 / 字段 / 跳转目标 + 状态映射。

| 编号 | 流程 | 入口 | 出口 | 涉及页面 |
|---|---|---|---|---|
| F1 | 扫码查询（happy path） | 首页 | result | index → scan → result |
| F2 | 手动录入查询 | 首页 | result | index → manual-entry → result |
| F3 | 中奖命中 | F1/F2 | claim-guide | result(won) → claim-guide |
| F4 | 未开奖订阅提醒 | F1/F2 | result | result(not_drawn) → 订阅成功 toast |
| F5 | 地区无活动 | F1/F2 | feedback | result(region_inactive) → feedback |
| F6 | 兑奖准备 | F3 | 官方链接 | claim-guide → 跳外部 |
| E1 | 扫码解析失败 | scan | manual-entry | scan → manual-entry |
| E2 | 地区无法识别 | manual-entry | 地区选择 | manual-entry → picker |
| E3 | 网络异常 | 任意 | 重试 toast | result → 重试 |
| E4 | 期次数据未收录 | F1/F2 | feedback | result(data_missing) → feedback |
| A1 | 管理员审核自动批次 | admin-auto-batches | status=approved | mini5 |
| A2 | 管理员维护地区状态 | admin-regions | status 变更 | mini2 |
| A3 | 管理员处理用户反馈 | admin-feedback | 已回复 | mini4 |

### 0.2 设计基线

- **三步完成查询**（验收硬指标）：首页 → 扫码/录入 → 看到结果，不超过 3 步
- **结果状态清晰**：11 种 QueryResultStatus 各自独立 UI + 文案
- **敏感信息全部脱敏**：发票号 / 校验码 / openid 任何展示前必过 `mask` 工具
- **异常可降级**：扫码失败可降级到手动，地区无活动可降级到反馈入口
- **不绕过验证码**：自动化采集只基于公开公告、RSS、sitemap、HTML、PDF、人工上传

---

## 1. F1 — 扫码查询（Happy Path）

### 1.1 故事

> 深圳张先生拿到 1 张杭州出差发票，希望快速查询是否能参与杭州有奖发票活动。

### 1.2 流程图

```mermaid
flowchart TD
    A[小程序启动] --> B[用户未授权]
    B --> C[首页 index]
    C --> D[点击'扫码查发票']
    D --> E[调起 wx.scanCode]
    E --> F{用户授权相机?}
    F -->|拒绝| G[提示: 需要相机权限]
    G --> H[跳 wx.openSetting]
    H --> I{用户重新授权?}
    I -->|否| J[留在首页]
    I -->|是| E
    F -->|允许| K[扫描二维码]
    K --> L{解析成功?}
    L -->|失败| M[toast: 识别失败, 请改用手动录入]
    M --> N[跳 manual-entry]
    L -->|成功| O[得到 invoice 字段]
    O --> P[调 parseInvoiceQR 云函数]
    P --> Q{地区可识别?}
    Q -->|否| R[提示: 请选择地区]
    R --> S[跳 manual-entry 预填地区]
    Q -->|是| T[识别 region_code]
    T --> U[跳 result 传 invoice + regionCode]
    U --> V[结果页 11 种状态]
    V --> W[挂 disclaimer]
    V --> X[挂 ad-slot: result_native]
    
    style W fill:#FFE4B5
    style X fill:#E0FFE0
```

### 1.3 关键交互细节

| 步骤 | UI | 文案 | 数据 |
|---|---|---|---|
| 启动 | 首页 | 扫码或录入发票，查询是否参与当地有奖发票活动 | — |
| 扫码 | 微信原生相机 | — | wx.scanCode 返回 {result, scanType} |
| 解析 | loading toast | 正在解析发票 | invoice 临时变量（不持久化） |
| 地区识别 | loading | 正在识别地区 | region_code（4 位） |
| 结果 | 11 种 result-card | 见 mini3 §4.4 | result + invoice + region + period + prize |
| 免责 | `<disclaimer>` | 本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准 | static |
| 广告 | `<ad-slot position="result_native">` | 广告 | ad_id |

### 1.4 涉及云函数

| 云函数 | 入参 | 出参 | 异常 |
|---|---|---|---|
| `parseInvoiceQR` | {qrContent: string} | {invoice, regionCode, regionStatus, period, result, status} | QR_INVALID / REGION_NOT_FOUND |
| `queryInvoice` | {invoice, regionCode} | 同上但更详细 | QUERY_TIMEOUT / NO_PERIOD |

### 1.5 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 用户拒绝相机权限 | wx.scanCode 抛错或用户拒绝 | toast "需要相机权限" + 跳 wx.openSetting |
| QR 内容非发票格式 | invoice-parser.js 解析失败 | toast "识别失败，请改用手动录入" + 跳 manual-entry |
| 地区码无法识别 | 发票代码不在 36 地区表中 | toast "请选择地区" + 跳 manual-entry 预填 |
| 网络异常 | 云函数超时 | toast "网络异常，请稍后重试" + 留在首页 |

### 1.6 状态映射

| result.status | 触发条件 | 后续操作 |
|---|---|---|
| `won` | 命中 lottery_results.approved | 跳 claim-guide |
| `not_won` | 期次 imported 但未命中 | 可保存历史 / 反馈 |
| `not_drawn` | 期次 pending | 可订阅提醒 |
| `region_inactive` | regions.status=inactive | 跳 feedback |
| `region_monitoring` | regions.status=monitoring | 提示 "待复核" |
| `region_paused` | regions.status=paused | 提示 "已暂停" |
| `rule_not_match` | 地区 active 但发票不符 | 提示"可能不符合" |
| `data_missing` | 地区 active 但期次无结果 | 跳 feedback |
| `invalid_invoice` | 解析失败 | 返回 manual-entry |
| `need_manual_confirm` | 哈希置信度 < 0.7 | 跳官方链接 |
| `source_pending_review` | auto_import_batches.status=pending_review | 提示"审核中" |

---

## 2. F2 — 手动录入查询

### 2.1 故事

> 杭州李女士收到顾客拿来的发票，但发票二维码模糊无法扫描，于是改用手动录入。

### 2.2 流程图

```mermaid
flowchart TD
    A[首页] --> B[点击'手动录入']
    B --> C[manual-entry 6 字段表单]
    C --> D[用户填写]
    D --> E{必填项都填?}
    E -->|否| F[按钮置灰, 提示: 请补全必填项]
    F --> D
    E -->|是| G[点击'查询']
    G --> H[调 parseManualInvoice 云函数]
    H --> I{地区可识别?}
    I -->|是| J[识别 region_code]
    I -->|否| K[用 picker 选的地区]
    J --> L[跳 result 传 invoice + regionCode]
    K --> L
    L --> V[结果页 11 种状态]
    V --> W[挂 disclaimer]
    V --> X[挂 ad-slot: result_native]
    
    style L fill:#E0FFE0
    style W fill:#FFE4B5
```

### 2.3 6 字段表单（来自 mini3 §4.3）

| 字段 | 必填 | 校验 | 降权规则 |
|---|---|---|---|
| 发票代码 `code` | ❌ | 10 或 12 位数字 | 缺失仅降权不阻断 |
| 发票号码 `number` | ✅ | 8-20 位数字/字母 | 缺失阻断 |
| 开票日期 `date` | ✅ | YYYY-MM-DD，不晚于今天 | 缺失阻断 |
| 发票金额 `amount` | ✅ | 数字 > 0，最多 2 位小数 | 缺失阻断 |
| 校验码后六位 `checkCode` | ❌ | 6 位数字/字母 | 缺失降权 |
| 地区 `region` | ✅ | 31 省 + 5 计划单列市 | 缺失阻断 |

**降权机制**（重要）：
- 缺 `code` → hash 匹配只用 `number` + `date` + `amount` + `region`，置信度 -0.2
- 缺 `checkCode` → hash 匹配只用前 4 字段，置信度 -0.1
- 任何缺失都不直接阻断，但置信度 < 0.5 时 result.status=need_manual_confirm

### 2.4 关键交互细节

| 步骤 | UI | 文案 | 数据 |
|---|---|---|---|
| 入口 | manual-entry 顶部 | 请如实填写发票信息 | — |
| 表单提示 | form-tips | 6 条校验规则 | static |
| 提交 | 按钮 | 查询 | invoice（local） |
| 解析 | loading | 正在解析发票 | 调云函数 |
| 地区缺失 | picker | 请选择地区 | regions 列表 |
| 结果 | result | 同 F1 | 同 F1 |

### 2.5 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 必填项缺失 | 提交时校验 | 按钮置灰 + 提示"请补全必填项" |
| 日期晚于今天 | picker 限制 | 不可选 |
| 金额 ≤ 0 | input type=digit 限制 | 不可输入 |
| 发票号格式错误 | regex 校验 | toast + 保持 |
| 地区未选 | picker 未触发 | 按钮置灰 |

---

## 3. F3 — 中奖命中

### 3.1 故事

> 李女士的发票命中了杭州某期二等奖 5000 元，她需要看兑奖指南。

### 3.2 流程图

```mermaid
flowchart TD
    A[result 状态 = won] --> B[result-card 顶部红条]
    B --> C[🎉 恭喜, 疑似命中奖项]
    C --> D[展示奖项信息: X 等奖 / 金额 Y 元]
    D --> E[展示期次: 第 N 期 / 开奖日期]
    E --> F[展示官方来源链接]
    F --> G[操作按钮区]
    G --> G1[保存历史]
    G --> G2[查看兑奖指南]
    G --> G3[反馈错误]
    G1 --> H1[调 saveInvoiceHistory]
    H1 --> I1[toast: 已保存到历史]
    G2 --> H2[跳 claim-guide]
    H2 --> J[claim-guide 顶部绿色高亮]
    J --> K[兑奖步骤 1-5]
    K --> L[材料清单 6 项]
    L --> M[截止日期 + 倒计时]
    M --> N[官方兑奖点链接]
    N --> O[激励视频 ad-slot 可选]
    O --> P[跳外部浏览器]
    
    style C fill:#FFE4E1
    style J fill:#90EE90
    style O fill:#E0FFE0
```

### 3.3 关键文案（注意免责措辞）

| 位置 | 文案 | 来源 |
|---|---|---|
| result-card 顶部 | 🎉 **疑似命中** X 等奖，**请以官方公告为准** | mini3 §4.4 |
| claim-guide 顶部 | **本工具根据公开信息整理兑奖流程，请以当地税务机关官方公告为准** | 本文档 |
| 兑奖步骤 | 步骤 1-5，每步带官方链接 | mini4 getClaimGuide |
| 截止日期 | "请在 {{YYYY-MM-DD}} 前完成兑奖，逾期作废" | 官方公告 |
| 倒计时 | "距兑奖截止还有 {{X}} 天" | 计算 |

### 3.4 11 种状态中 won 的特殊处理

| 维度 | won | 其他 10 种 |
|---|---|---|
| 顶部色条 | #F56C6C 红 | 按状态定 |
| 顶图标 | 🎉 | 按状态定 |
| 奖项字段 | ✅ 显示 | ❌ 不显示 |
| 兑奖指南按钮 | ✅ 显示 | ❌ 不显示 |
| 反馈按钮 | ✅ 显示 | ✅ 显示 |
| 保存历史 | ✅ 显示 | ✅ 显示 |
| 广告 | result_native | result_native |
| disclaimer | ✅ 必显示 | ✅ 必显示 |

### 3.5 关键交互

| 步骤 | UI 行为 | 数据 | 服务端 |
|---|---|---|---|
| 命中 | result.status=won | 命中 lottery_results.approved | queryInvoice 返回 |
| 保存历史 | 调 saveInvoiceHistory | openid + invoice + status | 写 invoice_histories |
| 兑奖指南 | 跳 claim-guide | regionCode + periodCode | getClaimGuide |
| 跳官方 | wx.openLink | source_url | — |

### 3.6 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 用户没保存历史就退出 | 任意时刻退出 | 历史可重新查询（基于 hash） |
| 兑奖截止日期已过 | 截止日期 < 今天 | claim-guide 顶部红条"已过期，仅供参考" |
| 官方来源链接失效 | 404 / 超时 | toast "官方链接失效，请直接访问当地税务局" |
| 用户重复中奖 | 同 (region, period, invoice_hash) 已存在 | 去重 + 提示"已保存过" |

---

## 4. F4 — 未开奖订阅提醒

### 4.1 故事

> 张先生查深圳发票发现是未开奖状态，希望开奖后能收到提醒。

### 4.2 流程图

```mermaid
flowchart TD
    A[result 状态 = not_drawn] --> B[result-card 顶部橙色]
    B --> C[⏳ 该期尚未开奖, 可订阅提醒]
    C --> D[展示预计开奖日期]
    D --> E[操作按钮区]
    E --> E1[订阅开奖提醒]
    E --> E2[保存历史]
    E --> E3[反馈错误]
    E1 --> F[弹确认: 订阅后将通过微信服务通知推送]
    F --> G{用户确认?}
    G -->|否| H[留在 result]
    G -->|是| I[调 subscribeDrawNotice]
    I --> J{已订阅?}
    J -->|是| K[toast: 您已订阅过此期]
    J -->|否| L[写入 draw_notice_subscriptions]
    L --> M[toast: 订阅成功, 开奖后将通过微信通知]
    M --> N[按钮变为已订阅灰色]
    
    style C fill:#FFE4B5
    style M fill:#90EE90
```

### 4.3 订阅数据结构（mini4 字段）

```
draw_notice_subscriptions:
  - _id: auto
  - openid_hash: sha256(openid)
  - region_code: "3303"
  - period_code: "2026-Q3"
  - invoice_number_hash: sha256(invoice_number)
  - created_at: 2026-09-15T10:00:00Z
  - status: pending | sent | expired
  - unique_key: (openid_hash, region_code, period_code)  # 唯一索引
```

### 4.4 关键交互细节

| 步骤 | UI | 文案 | 数据 |
|---|---|---|---|
| 顶部 | result-card | ⏳ 该期尚未开奖，可订阅提醒 | period.draw_date |
| 按钮 | 按钮 | 订阅开奖提醒 | — |
| 弹窗 | 确认 | 订阅后将通过微信服务通知推送，开奖后您会收到提醒 | — |
| 成功 | toast | 订阅成功，开奖后将通过微信通知 | draw_notice_subscriptions |
| 失败 | toast | 您已订阅过此期 | — |
| 按钮态 | 灰色 | 已订阅 | status=sent |

### 4.5 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 重复订阅 | 唯一索引冲突 | toast "您已订阅过此期" |
| 微信订阅消息授权失败 | 用户拒绝 | toast "需要您的授权才能发送提醒" |
| 期次已开奖 | 管理员手动改 status | 自动取消订阅 + 通知用户 |
| openid 失效 | 用户换微信号 | 静默失败，不影响数据 |

---

## 5. F5 — 地区无活动

### 5.1 故事

> 张先生查一张某省某市的发票，发现该地区暂无官方有奖发票活动。

### 5.2 流程图

```mermaid
flowchart TD
    A[result 状态 = region_inactive] --> B[result-card 顶部灰色]
    B --> C[ℹ️ 该地区暂未发现官方有奖发票活动]
    C --> D[展示地区名 + 地区码]
    D --> E[展示税务机关信息]
    E --> F[操作按钮区]
    F --> F1[反馈该地区有活动]
    F --> F2[查看其他地区]
    F --> F3[反馈错误]
    F1 --> G[跳 feedback 预填类型='region_missing']
    F2 --> H[跳 regions Tab]
    F3 --> I[跳 feedback 预填类型='result_wrong']
    
    style C fill:#E8E8E8
```

### 5.3 关键文案

| 位置 | 文案 |
|---|---|
| result-card 顶部 | ℹ️ 该地区暂未发现官方有奖发票活动 |
| 副标题 | 各地区有奖发票活动以当地税务机关最新公告为准。本工具仅展示已收录或监测到的公开信息。 |
| 反馈按钮 | 反馈该地区有活动 |

### 5.4 监控 + paused + inactive 三种"无活动"状态的区分

| 状态 | 触发 | 顶部文案 | 颜色 | 反馈入口 |
|---|---|---|---|---|
| `inactive` | regions.status=inactive | 该地区暂未发现官方有奖发票活动 | 灰 #909399 | 反馈"该地区有活动" |
| `monitoring` | regions.status=monitoring | 该地区已纳入监测，规则待复核 | 橙 #E6A23C | 反馈"我知道规则" |
| `paused` | regions.status=paused | 该地区活动目前暂停 | 灰 #909399 | 反馈"什么时候恢复" |
| `data_missing` | 地区 active 但期次无结果 | 该地区活动存在，但暂未收录对应期开奖数据 | 橙 #E6A23C | 反馈"补充开奖数据" |

### 5.5 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 用户在 inactive 地区想订阅 | 任意点击 | 提示"该地区暂无活动，开通后将自动通知您" |
| 用户在 inactive 地区想"查其他" | 任意点击 | 跳 regions Tab 看其他地区 |
| 反馈时 region_code 为空 | 数据异常 | 反馈接口自动从 invoice 推 |

---

## 6. F6 — 兑奖准备

### 6.1 故事

> 李女士中了 5000 元后，看完 claim-guide 准备去税务局兑奖。

### 6.2 流程图

```mermaid
flowchart TD
    A[claim-guide] --> B[顶部绿色高亮]
    B --> C[🎉 恭喜您疑似命中 X 等奖 Y 元]
    C --> D[地区 + 期次 + 开奖日期]
    D --> E[兑奖步骤 1-5]
    E --> E1[步骤1: 准备材料]
    E --> E2[步骤2: 前往税务局]
    E --> E3[步骤3: 现场复核]
    E --> E4[步骤4: 填写兑奖表]
    E --> E5[步骤5: 领取奖金]
    E5 --> F[材料清单 6 项]
    F --> G[📄 发票原件]
    F --> H[📄 身份证]
    F --> I[📄 银行卡]
    F --> J[📄 中奖公告截图]
    F --> K[📄 兑奖申请表]
    F --> L[📄 其他材料]
    L --> M[截止日期 + 倒计时]
    M --> N{已过期?}
    N -->|是| O[顶部红条: 已过期, 仅供参考]
    N -->|否| P[正常展示]
    M --> Q[官方兑奖点链接]
    Q --> R[激励视频 ad-slot 可选]
    R --> S{用户观看广告?}
    S -->|是| T[解锁详细地址 + 电话]
    S -->|否| U[仅看部分信息]
    T --> V[跳外部浏览器打开官方链接]
    U --> V
    
    style C fill:#90EE90
    style O fill:#FFE4E1
    style R fill:#E0FFE0
```

### 6.3 关键文案（强免责）

| 位置 | 文案 |
|---|---|
| claim-guide 顶部 | **本工具根据公开信息整理兑奖流程，请以当地税务机关官方公告为准** |
| 步骤标题 | 步骤 1-X（仅作参考） |
| 材料 | 材料 1-6（仅供参考，请以官方要求为准） |
| 截止日期 | 请在 {{YYYY-MM-DD}} 前完成兑奖，逾期作废 |
| 倒计时 | 距兑奖截止还有 {{X}} 天 |
| 已过期 | **兑奖期已过，本信息仅供参考。请关注当地税务局后续公告。** |
| 激励视频 | 观看广告解锁详细兑奖点地址和电话 |
| 跳外部 | 即将打开 {{官方域名}}，请确认 |

### 6.4 兑奖步骤模板（5 步）

```
步骤 1: 准备材料
  - 发票原件（核对真伪）
  - 身份证原件及复印件
  - 银行卡或存折
  - 中奖公告截图
  - 兑奖申请表（现场领取）
  - 其他（按当地要求）

步骤 2: 前往当地税务局
  - 工作时间: 周一至周五 {{X}}-{{Y}}
  - 建议错峰: 月初 / 月中

步骤 3: 现场复核
  - 出示身份证
  - 出示发票原件
  - 工作人员核对中奖信息

步骤 4: 填写兑奖申请表
  - 个人信息
  - 中奖信息
  - 银行账户
  - 签字确认

步骤 5: 领取奖金
  - 现金 / 转账（按当地规则）
  - 缴税（按当地规则）
  - 签字
```

### 6.5 异常分支

| 异常 | 触发条件 | 降级策略 |
|---|---|---|
| 官方链接失效 | 404 / 超时 | toast "官方链接失效，请直接访问当地税务局" |
| 截止日期已过 | 截止 < 今天 | 顶部红条"已过期" + 保留信息 |
| 缺少电话信息 | 地区未维护 | 激励视频"观看广告解锁"（来源：mini3 §10） |
| 用户在外地 | 地区跨省 | 提示"请前往发票开具地税务局兑奖" |

---

## 7. 异常流程（E1-E4）

### 7.1 E1 — 扫码解析失败

```mermaid
flowchart TD
    A[scan 调 wx.scanCode] --> B[得到 qrContent]
    B --> C[invoice-parser.js 解析]
    C --> D{解析成功?}
    D -->|是| E[正常流程 F1]
    D -->|否| F[toast: 识别失败]
    F --> G[toast: 请改用手动录入]
    G --> H[跳 manual-entry]
    H --> I[6 字段为空, 等用户填写]
```

**触发**：
- QR 不是发票格式（如名片、其他二维码）
- QR 是新版本发票（解析器未覆盖）
- QR 内容截断

**降级**：直接跳 manual-entry，预填已知字段（如地区码）。

### 7.2 E2 — 地区无法识别

```mermaid
flowchart TD
    A[发票代码] --> B[region-map.js 查询]
    B --> C{找到?}
    C -->|是| D[正常流程]
    C -->|否| E[toast: 无法识别地区]
    E --> F[请从列表选择]
    F --> G[跳 manual-entry 预填地区 picker]
```

**触发**：
- 发票代码首 4 位不在 36 地区表中
- 发票代码是全电发票（20 位）无地区信息
- 数据缺失

**降级**：manual-entry 的地区 picker 让用户手动选。

### 7.3 E3 — 网络异常

```mermaid
flowchart TD
    A[云函数调用] --> B{5 秒超时?}
    B -->|是| C[toast: 查询人数较多, 请稍后重试]
    B -->|否| D{返回 errcode?}
    D -->|是| E[toast 对应错误]
    D -->|否| F[正常返回]
    C --> G[保留表单输入, 不跳转]
    E --> G
```

**触发**：
- 5 秒无响应
- 云函数 errcode ∈ {NETWORK_ERROR, TIMEOUT, INTERNAL}

**降级**：保留用户输入，2 秒后允许重试，最多 3 次。

### 7.4 E4 — 期次数据未收录

```mermaid
flowchart TD
    A[result.status = data_missing] --> B[顶部橙色: 活动存在, 暂未收录数据]
    B --> C[展示地区活动状态 + 规则摘要]
    C --> D[操作: 反馈补充开奖数据]
    D --> E[跳 feedback 预填类型='data_missing']
    E --> F[反馈: 地区 + 期次 + 公告链接（可选）]
    F --> G[调 submitFeedback]
    G --> H[toast: 已收到, 我们会尽快核实]
```

**触发**：
- 地区 active 但期次没有 lottery_results
- 自动采集失败未及时人工补录

**降级**：跳反馈入口，让用户提交公告链接或截图。

---

## 8. 管理员流程（A1-A3）

### 8.1 A1 — 管理员审核自动批次

```mermaid
flowchart TD
    A[admin-auto-batches] --> B[展示批次列表]
    B --> C[状态: pending_review / approved / rejected]
    C --> D[点击批次]
    D --> E[展开: 期次信息 + 解析出的中奖名单]
    E --> F{审核员决策}
    F -->|通过| G[status = approved]
    F -->|驳回| H[status = rejected + 原因]
    F -->|重新解析| I[调 autoReParse]
    G --> J[数据写入 lottery_results]
    J --> K[用户可查到了]
    H --> L[批次标记驳回, 通知开发者]
    I --> M[回到 parsing 状态]
```

**关键字段**（mini5）：
- `_id`, `region_code`, `period_code`, `source_url`
- `parse_result` (含 winning_items 数组, 每项含 invoice_number_hash)
- `status` ∈ {pending_review, approved, rejected, reparsing}
- `reviewer_id`, `reviewed_at`, `review_note`

**审核要点**：
- 数据来源 URL 必须是公开链接
- 解析出的中奖号码 hash 必须与公告原文一致
- 单批次的 invoice_number_hash 数量级合理（一般 100-10000 个）

### 8.2 A2 — 管理员维护地区状态

```mermaid
flowchart TD
    A[admin-regions] --> B[展示 36 地区]
    B --> C[状态: monitoring / active / manual_only / inactive / paused]
    C --> D[点击地区]
    D --> E[编辑: status / 规则 / 周期 / 来源]
    E --> F{确认变更?}
    F -->|否| G[取消]
    F -->|是| H[写入 regions]
    H --> I[写 admin_audit_logs]
    I --> J[发布: 用户可立即看到新状态]
```

**状态迁移约束**（mini2 §2.2）：
- 不允许 `monitoring` → `active`，必须经过 `manual_only` 试运行
- 不允许 `paused` → `active`，必须有新公告佐证
- 所有变更写 `admin_audit_logs`

### 8.3 A3 — 管理员处理用户反馈

```mermaid
flowchart TD
    A[admin-feedback] --> B[展示反馈列表]
    B --> C[按 type 分组]
    C --> C1[地区缺失]
    C --> C2[结果错误]
    C --> C3[解析失败]
    C --> C4[建议改进]
    C --> C5[其他]
    C1 --> D[点击反馈]
    D --> E[查看: 反馈内容 + 截图 + 发票 hash]
    E --> F{处理?}
    F -->|是| G[填写回复 + 内部备注]
    F -->|否| H[标记"已忽略"]
    G --> I[status = replied + 通知用户]
    H --> J[status = ignored]
```

**关键字段**（mini4）：
- `_id`, `openid_hash`, `type`, `content`, `image_urls[]`
- `invoice_hash` (可选)
- `status` ∈ {pending, replied, ignored}
- `admin_reply`, `replied_at`, `replied_by`

---

## 9. 跨流程的通用规则

### 9.1 跳转关系

```
[index] → [scan] → [result]
        → [manual-entry] → [result]
        → [history] (Tab)
        → [regions] (Tab)
        → [feedback]
        → [privacy / agreement]

[result] → [claim-guide] (仅 won)
        → [feedback] (任意状态)
        → [history] (保存后)

[regions] → [region-detail]
[region-detail] → [result] (尝试查询)
              → [feedback] (反馈地区信息)

[admin-login] → [admin-dashboard] → [admin-* 9 个页]
```

### 9.2 11 种 result 状态的处理矩阵

| 状态 | 保存历史 | 订阅提醒 | 查看兑奖 | 反馈 | 广告 | disclaimer |
|---|---|---|---|---|---|---|
| `won` | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ |
| `not_won` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `not_drawn` | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| `region_inactive` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `region_monitoring` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `region_paused` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `rule_not_match` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `data_missing` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `invalid_invoice` | ❌ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `need_manual_confirm` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |
| `source_pending_review` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ |

### 9.3 通用免责文案（必须挂出）

```
本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准。
```

| 位置 | 是否必挂 | 文案 |
|---|---|---|
| 首页 footer | ✅ | 用户协议 / 隐私政策 / 反馈（链接） |
| 11 种 result-card 下方 | ✅ | 本工具根据公开信息整理... |
| region-detail 下方 | ✅ | 各地区有奖发票活动以当地税务机关最新公告为准... |
| claim-guide 顶部 | ✅ | 本工具根据公开信息整理兑奖流程... |
| feedback 提交后 | ✅ | 我们会尽快核实，最终以官方公告为准 |
| 任何管理员导出的数据 | ✅ | 仅供内部使用，禁止外发 |

---

## 10. 验收清单

| # | 流程 | 验收点 | 通过条件 |
|---|---|---|---|
| F1-V1 | 扫码 happy path | 3 步完成 | 启动 → 扫码 → 看结果 ≤ 3 步 |
| F1-V2 | result 11 种状态 | 全部可重现 | 11 种状态都有可重现的测试用例 |
| F1-V3 | 扫码失败降级 | 跳手动 | toast + 跳 manual-entry |
| F1-V4 | 地区识别失败 | 提示选地区 | toast + 跳 manual-entry |
| F2-V1 | 6 字段表单 | 必填校验 | 缺一必填项按钮置灰 |
| F2-V2 | 缺 code 不阻断 | 降权匹配 | result 出现，置信度 -0.2 |
| F3-V1 | won 状态 | 显示奖项 + 兑奖 | 顶红条 + 奖项字段 + 兑奖按钮 |
| F3-V2 | claim-guide | 5 步骤 + 6 材料 | 完整显示 |
| F3-V3 | 截止日期 | 倒计时 | 实时计算 |
| F4-V1 | 订阅提醒 | 防重复 | 唯一索引 + toast 提示 |
| F4-V2 | 订阅后 | 按钮态 | 灰色"已订阅" |
| F5-V1 | inactive 状态 | 反馈入口 | "反馈该地区有活动"按钮 |
| F5-V2 | monitoring | 不误导 | 文案明确"待复核" |
| F6-V1 | 兑奖过期 | 顶部红条 | 截止 < 今天时显示 |
| F6-V2 | 官方链接 | 跳外部 | wx.openLink |
| E1-V1 | 扫码失败 | toast + 跳转 | 不停留在 scan 页 |
| E2-V1 | 地区无法识别 | picker 提示 | 跳 manual-entry |
| E3-V1 | 网络异常 | 不丢表单 | 保留输入 + 2 秒重试 |
| E4-V1 | data_missing | 反馈预填 | 跳 feedback type=data_missing |
| A1-V1 | 批次审核 | 3 种决策 | 通过/驳回/重新解析都可用 |
| A1-V2 | 审核写入 | lottery_results | approved 后用户可查 |
| A2-V1 | 地区状态变更 | 审计日志 | admin_audit_logs 有记录 |
| A2-V2 | 状态迁移 | 约束执行 | monitoring → active 被拒 |
| A3-V1 | 反馈处理 | 状态变更 | pending → replied / ignored |

---

## 11. 关联文档

- 上游：01-PRD.md（功能边界、KPI、用户画像）
- 配套：03-page-spec.md（22 页面挂载位）
- 下游：
  - mini2 地区库（status 字段、迁移约束）
  - mini3 前端（页面跳转、result-card 11 状态）
  - mini4 云函数（parseInvoiceQR / parseManualInvoice / queryInvoice / saveInvoiceHistory / subscribeDrawNotice / submitFeedback / admin*）
  - mini5 自动化（auto_import_batches 审核流程）
- 合规：04-compliance.md（免责文案、用户协议）
- 数据：05-data-security.md（hash 字段、敏感字段脱敏）
