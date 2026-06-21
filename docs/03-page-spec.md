# 有奖发票查询助手 — 22 页面挂载位规格

> 任务 ID：t_751ba563（重做-第一板块）
> 来源：mini3 03-frontend-design.md + 开发指南 §一.2
> 配套：01-PRD.md / 02-user-flow.md
> 编写人：mini1
> 编写时间：2026-06-18
> 版本：v2.0（重做版）

---

## 0. 文档说明

### 0.1 适用范围

本文档规定 22 个页面的 **挂载位约束** —— 包括字段、状态、组件、广告位、免责声明挂载点、底部链接、Tab 归属。供 mini3（前端实现）使用。

### 0.2 22 页面分类

| 类型 | 数量 | 入口 | 认证 |
|---|---|---|---|
| 用户主流程页 | 12 | TabBar / 首页按钮 | 普通用户 |
| 管理员页 | 10 | admin-login | 管理员 |
| **合计** | **22** | — | — |

### 0.3 与其他文档的关系

- 页面跳转 / 流程图 → 02-user-flow.md
- 字段 / 状态 / 路由 → 本文档
- 实际 WXML / 组件实现 → mini3（03-frontend-design.md）
- 云函数 / 字段校验 → mini4
- 数据库 collection / 索引 → mini2

### 0.4 通用挂载位规则

| 项 | 规则 | 例外 |
|---|---|---|
| TabBar | index / history / regions | 管理员用独立入口 |
| 标题栏 | 显示当前页名 + 返回 | 首页无返回 |
| 免责声明 | 用户页必挂 | admin 页不挂 |
| 广告位 | 用户页 6 个固定位置 | 详情页不挂 |
| 底部协议链接 | 用户页 footer | 管理员页无 |
| 反馈入口 | 用户页 footer | — |

---

## 1. 用户页（12 个）

### 1.1 pages/index/index（首页）

| 维度 | 内容 |
|---|---|
| TabBar | ✅ 第 0 个 |
| 路由参数 | 无 |
| 数据来源 | getHomeBanners 云函数 |
| 主要组件 | `<scan-button>` / `<manual-entry-button>` / `<history-entry>` / `<regions-entry>` / `<feedback-entry>` / `<agreement-footer>` / `<privacy-footer>` |
| 核心字段 | 4 个主入口按钮（扫码 / 手动 / 历史 / 地区）+ footer 链接 |
| 状态机 | 无（静态页） |
| 广告位 | 1. **home_banner**（顶部下方，距扫码按钮 ≥ 16px） |
| 免责声明 | 顶部 subtitle: "本工具根据公开信息整理，查询结果仅供参考" |
| 底部链接 | 用户协议 / 隐私政策 / 反馈 |
| 文案 | 标题: "有奖发票查询助手" / 副标: "覆盖全国税务辖区有奖发票活动监测" |

---

### 1.2 pages/scan/scan（扫码页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 微信原生 wx.scanCode |
| 主要组件 | `<scan-overlay>` / `<manual-entry-fallback-button>` |
| 核心字段 | 调起 wx.scanCode API，scanType: ['qrCode'] |
| 状态机 | init → scanning → parsed → success / failed |
| 广告位 | ❌ **不挂**（核心查询入口，避免误触） |
| 免责声明 | 底部: "扫码识别仅作辅助，复杂请改用手动录入" |
| 底部链接 | "改用手动录入" |
| 异常降级 | 解析失败 → toast "识别失败，请改用手动录入" + 跳 manual-entry |
| 方案 | 方案 A：wx.scanCode 弹窗，无独立页（pages/scan 仅作占位） |

---

### 1.3 pages/manual-entry/manual-entry（手动录入页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `region`（可选，从 regions 预填） |
| 数据来源 | 静态表单 + 调 parseManualInvoice |
| 主要组件 | `<form-invoice>` / `<region-picker>` / `<submit-button>` |
| 核心字段 | 6 字段：code / number / date / amount / checkCode / region |
| 字段校验 | code: 10/12 位数字（可选） / number: 8-20 位数字字母（必填） / date: YYYY-MM-DD 不晚于今天（必填） / amount: 数字 > 0 最多 2 位小数（必填） / checkCode: 6 位数字字母（可选） / region: 36 地区 picker（必填） |
| 状态机 | empty → filling → submitting → success / failed |
| 广告位 | 2. **manual_entry_bottom**（表单底部，按钮上方 16px） |
| 免责声明 | 表单顶部: "请如实填写，本工具不做真伪验证" |
| 底部链接 | 隐私政策 |
| 降权规则 | 缺 code 降 0.2 / 缺 checkCode 降 0.1 / 都缺时置信度 < 0.5 |
| 提交后 | 跳 result，传 invoice + regionCode |

---

### 1.4 pages/result/result（结果页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `invoice`（必传，object） + `regionCode`（必传，string） |
| 数据来源 | 调 queryInvoice 云函数 + 11 种 status 切换 |
| 主要组件 | `<result-card status="{{...}}">` / `<ad-slot position="result_native">` / `<disclaimer>` |
| 核心字段 | result: {status, invoice, region, period, prize, sourceUrl, updatedAt} |
| 11 种状态 | won / not_won / not_drawn / region_inactive / region_monitoring / region_paused / rule_not_match / data_missing / invalid_invoice / need_manual_confirm / source_pending_review |
| 状态机 | loading → loaded(status) → interacted |
| 广告位 | 3. **result_native**（result-card 下方，disclaimer 上方 16px） |
| 免责声明 | **强挂**: "本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准" |
| 底部链接 | 用户协议 / 隐私政策 |
| 操作按钮 | 按 11 种状态切换：保存历史 / 订阅提醒 / 查看兑奖 / 反馈错误（详见 02-user-flow.md §9.2 矩阵） |
| 关键约束 | ❌ 任何状态下都不省略 disclaimer 组件 |

---

### 1.5 pages/history/history（历史记录 Tab）

| 维度 | 内容 |
|---|---|
| TabBar | ✅ 第 1 个 |
| 路由参数 | `filter`（可选，default='all'） |
| 数据来源 | 调 listHistory 云函数 + 7 种 filter |
| 主要组件 | `<filter-tabs>` / `<history-list>` / `<history-item>` / `<empty-state>` / `<loading-state>` / `<bottom-bar>` / `<ad-slot position="history_list">` |
| 核心字段 | 7 筛选：all / won / not_won / not_drawn / inactive / monitoring / pending |
| 状态机 | loading → loaded → empty |
| 广告位 | 4. **history_list**（列表底部，与列表项间距 ≥ 24px） |
| 免责声明 | 顶部: "历史记录仅保存在本设备，最多 50 条" |
| 底部链接 | "清空历史" 按钮（带二次确认） |
| 异常 | 空状态显示 "暂无查询记录" / 加载失败显示 "加载失败，点击重试" |
| 单条操作 | 点击 → history-detail / 长按 → 删除确认弹窗 |
| 敏感字段 | 全部 invoice 走 `<mask>` 组件，后 4 位脱敏 |

---

### 1.6 pages/history-detail/history-detail（历史详情页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `id`（必传，string） |
| 数据来源 | 调 getHistoryItem 云函数（数据来自 invoice_histories） |
| 主要组件 | `<result-card readonly="{{true}}">` / `<disclaimer>` |
| 核心字段 | item: {id, status, invoice, region, period, prize, sourceUrl, updatedAt, createdAt} |
| 状态机 | loading → loaded → deleted |
| 广告位 | ❌ **不挂**（辅助页，避免重复曝光） |
| 免责声明 | 同 result 页 |
| 底部链接 | 删除按钮（带二次确认） |
| 关键差异 | 与 result 页差异：无"保存历史" / 无"订阅提醒" / 无广告 / 标题显示"查询详情 - YYYY-MM-DD HH:mm" / readonly=true |
| 敏感字段 | 全部 invoice 走 `<mask>` 组件 |

---

### 1.7 pages/regions/regions（全国地区 Tab）

| 维度 | 内容 |
|---|---|
| TabBar | ✅ 第 2 个 |
| 路由参数 | 无 |
| 数据来源 | 调 listRegions 云函数 + 5 种 status 切换 |
| 主要组件 | `<legend>` / `<region-status-tag>` / `<province-group>` / `<region-grid>` / `<ad-slot position="regions_banner">` |
| 核心字段 | provinces[].regions[]: {code, name, status, updatedAt} |
| 5 种状态 | active / manual_only / monitoring / inactive / paused |
| 状态机 | loading → loaded |
| 广告位 | 5. **regions_banner**（列表上方，与图例间距 ≥ 16px） |
| 免责声明 | 顶部 subtitle: "各地区有奖发票活动以当地税务机关最新公告为准。本页面仅展示已收录或监测到的公开信息" |
| 底部链接 | 用户协议 / 隐私政策 |
| 图例 | 5 个 region-status-tag 全部展示 |
| 分组 | 按省级 + 计划单列市 |

---

### 1.8 pages/region-detail/region-detail（地区详情页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `code`（必传，地区码） |
| 数据来源 | 调 getRegionDetail 云函数 |
| 主要组件 | `<region-name>` / `<region-status-tag>` / `<info-card>` / `<rule-summary>` / `<ad-slot position="region_detail_inline">` / `<disclaimer>` |
| 核心字段 | region: {code, name, level, status, taxAuthority, ruleSummary, drawCycle, officialSourceUrl, updatedAt} |
| 状态机 | loading → loaded |
| 广告位 | 6. **region_detail_inline**（info-card 下方，与"查看规则"按钮间距 ≥ 16px） |
| 免责声明 | **强挂**: "本工具根据公开信息整理，地区活动以当地税务机关最新公告为准" |
| 底部链接 | "尝试查一张发票" 按钮 / "反馈地区信息" 按钮 |
| 关键操作 | 跳 result（带预填 regionCode）/ 跳 feedback（预填 region_code） |

---

### 1.9 pages/claim-guide/claim-guide（兑奖指南页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `regionCode`（必传）+ `periodCode`（必传） |
| 数据来源 | 调 getClaimGuide 云函数 |
| 主要组件 | `<prize-header>` / `<step-list>` / `<material-list>` / `<countdown>` / `<ad-slot position="claim_unlock">` / `<disclaimer>` |
| 核心字段 | guide: {prize, period, region, steps[], materials[], deadline, officialClaimUrl, contactInfo} |
| 状态机 | loading → loaded → expired |
| 广告位 | 7. **claim_unlock**（"解锁详细地址" 按钮位置，**激励视频类型**） |
| 免责声明 | **强挂**: "本工具根据公开信息整理兑奖流程，请以当地税务机关官方公告为准" |
| 底部链接 | "立即兑奖" 按钮（跳外部浏览器 wx.openLink） |
| 倒计时 | 距 deadline 还有 X 天，过期显示红条 |
| 5 步骤 + 6 材料 | 见 02-user-flow.md §6.4 |

---

### 1.10 pages/feedback/feedback（反馈页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `type`（可选，5 种：region_missing / result_wrong / parse_failed / suggest / other）+ `prefill`（object） |
| 数据来源 | 调 submitFeedback 云函数 |
| 主要组件 | `<type-picker>` / `<content-textarea>` / `<image-uploader>` / `<contact-input>` / `<submit-button>` / `<ad-slot position="feedback_after">` |
| 核心字段 | feedback: {type, content, imageUrls[], contactOptional, invoiceHashOptional, regionCode, prefill} |
| 状态机 | empty → filling → submitting → success / failed |
| 广告位 | 8. **feedback_after**（提交成功 toast 后 5 秒弹出，**插屏类型**） |
| 免责声明 | 提交后: "我们会尽快核实，最终以官方公告为准" |
| 底部链接 | 隐私政策 |
| 5 种类型 | 地区缺失 / 结果错误 / 解析失败 / 建议改进 / 其他 |
| 联系方式 | 可选，**仅邮箱或微信号**，绝不收集手机号 |
| 上传图片 | ≤ 3 张，每张 ≤ 5MB |

---

### 1.11 pages/privacy/privacy（隐私政策页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 静态文案（来自 04-compliance.md） |
| 主要组件 | `<static-content>` |
| 核心字段 | 完整隐私政策（≥ 7 个章节） |
| 状态机 | 静态 |
| 广告位 | ❌ **不挂**（合规页） |
| 免责声明 | 顶部: "本页内容是产品合规的一部分，最终解释权归开发者所有" |
| 底部链接 | 跳用户协议 |
| 章节 | 1. 概述 / 2. 我们收集哪些信息 / 3. 我们如何使用 / 4. 第三方共享 / 5. 您的权利 / 6. 数据存储与安全 / 7. 联系我们 |

---

### 1.12 pages/agreement/agreement（用户协议页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 静态文案（来自 04-compliance.md） |
| 主要组件 | `<static-content>` |
| 核心字段 | 完整用户协议（≥ 11 条核心条款） |
| 状态机 | 静态 |
| 广告位 | ❌ **不挂**（合规页） |
| 免责声明 | 顶部: "使用本产品即表示您同意以下条款" |
| 底部链接 | 跳隐私政策 |
| 条款 | 1. 接受条款 / 2. 服务范围 / 3. 数据来源 / 4. 免责声明 / 5. 用户行为 / 6. 知识产权 / 7. 隐私 / 8. 服务变更 / 9. 责任限制 / 10. 法律适用 / 11. 联系方式 |

---

## 2. 管理员页（10 个）

### 2.1 pages/admin-login/admin-login（管理员登录页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `redirect`（可选，登录后跳转） |
| 数据来源 | 调 adminLogin 云函数 |
| 主要组件 | `<admin-code-input>` / `<admin-password-input>` / `<captcha>` / `<login-button>` |
| 核心字段 | 登录态: {adminId, role, token, expiresAt} |
| 状态机 | empty → filling → submitting → success / failed |
| 广告位 | ❌ **不挂**（管理员） |
| 免责声明 | 顶部: "此页面仅供授权管理员使用，所有操作均留痕" |
| 二次验证 | 短信验证码或硬件 token（取决于管理员角色） |
| 失败保护 | 5 次失败锁定 30 分钟 |

---

### 2.2 pages/admin-dashboard/admin-dashboard（管理员首页）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 调 adminStats 云函数 |
| 主要组件 | 5 个统计卡片 / 7 个快捷入口 |
| 核心字段 | stats: {users, queries, wonCount, feedbackPending, autoBatchesPending, regionsActive, regionsTotal} |
| 状态机 | loading → loaded |
| 广告位 | ❌ |
| 免责声明 | ❌（管理员内部页） |
| 5 卡片 | 1. 用户数 / 2. 今日查询数 / 3. 中奖命中数 / 4. 待处理反馈 / 5. 待审核批次 |
| 7 入口 | 地区 / 规则 / 期次 / 来源 / 导入 / 批次审核 / 反馈 |

---

### 2.3 pages/admin-regions/admin-regions（地区管理）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 调 adminListRegions |
| 主要组件 | `<region-table>` / `<status-filter>` / `<add-region-button>` |
| 核心字段 | regions[]: {code, name, level, status, taxAuthority, updatedAt} |
| 状态机 | loading → loaded → editing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 操作 | 编辑 / 状态变更（5 种）/ 新增 / 删除（仅 inactive 状态可删） |
| 状态迁移约束 | monitoring → active 必须经过 manual_only / paused → active 必须有 source_url 佐证 |
| 审计 | 所有变更写 admin_audit_logs |

---

### 2.4 pages/admin-rules/admin-rules（规则管理）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `regionCode`（可选，预筛选） |
| 数据来源 | 调 adminListRules |
| 主要组件 | `<rule-table>` / `<rule-form>` / `<version-history>` |
| 核心字段 | rules[]: {_id, regionCode, version, amountMin, amountMax, industryType, invoiceType, validFrom, validTo, sourceUrl, status} |
| 状态机 | loading → loaded → editing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 操作 | 新建版本 / 启用 / 停用 / 查看历史 |
| 版本控制 | 每次修改生成新版本，旧版本只读不删 |
| 审计 | 状态变更必写 admin_audit_logs |

---

### 2.5 pages/admin-periods/admin-periods（期次管理）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `regionCode`（可选） |
| 数据来源 | 调 adminListPeriods |
| 主要组件 | `<period-table>` / `<status-filter>` / `<add-period-button>` |
| 核心字段 | periods[]: {_id, regionCode, periodCode, drawDate, status, drawCycle, sourceUrl, updatedAt} |
| 状态机 | loading → loaded → editing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 9 种状态 | pending / detected / parsing / parsed / published / imported / verified / failed / archived |
| 状态迁移 | 见 mini2 §3.2 状态机 |
| 审计 | 状态变更必写 admin_audit_logs |

---

### 2.6 pages/admin-sources/admin-sources（数据来源管理）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 调 adminListSources |
| 主要组件 | `<source-table>` / `<source-form>` / `<health-status>` |
| 核心字段 | sources[]: {_id, regionCode, sourceUrl, sourceType, status, lastCheckedAt, lastSuccessAt, failCount} |
| 状态机 | loading → loaded → editing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| sourceType | rss / sitemap / html / pdf / manual_upload（仅这 5 种） |
| 操作 | 新增 / 编辑 / 启用 / 停用 / 立即采集 / 查看历史 |
| 健康状态 | 正常 / 失败 1-3 次 / 失败 ≥ 3 次（自动转半自动） |

---

### 2.7 pages/admin-import/admin-import（手动导入）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `regionCode`（可选） |
| 数据来源 | 手动上传 + 调 adminImport |
| 主要组件 | `<region-picker>` / `<period-picker>` / `<file-uploader>` / `<paste-text>` / `<preview-table>` / `<submit-button>` |
| 核心字段 | import: {regionCode, periodCode, sourceType='manual_upload', sourceUrl, items[{invoiceNumberHash, prizeName, prizeAmount}]} |
| 状态机 | empty → filling → previewing → submitting → success / failed |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 必填项 | regionCode / periodCode / items（≥ 1 条） |
| 校验 | items 中 invoiceNumberHash 必须 sha256 格式 |
| 审计 | 写入 admin_audit_logs + 自动生成 admin_import_batches 记录 |

---

### 2.8 pages/admin-auto-batches/admin-auto-batches（自动批次审核）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 调 adminListBatches |
| 主要组件 | `<batch-table>` / `<batch-detail>` / `<approve-button>` / `<reject-button>` / `<reparse-button>` |
| 核心字段 | batches[]: {_id, regionCode, periodCode, sourceUrl, parseResult, status, reviewerId, reviewedAt, reviewNote} |
| 状态机 | loading → loaded → reviewing → approved / rejected / reparsing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 4 状态 | pending_review / approved / rejected / reparsing |
| 审核要点 | 数据来源 URL 公开 / 解析结果与公告一致 / 数量级合理 |
| 通过后 | 数据写入 lottery_results + 用户可查询 |

---

### 2.9 pages/admin-feedback/admin-feedback（反馈处理）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | `type`（可选，5 种过滤） |
| 数据来源 | 调 adminListFeedbacks |
| 主要组件 | `<feedback-table>` / `<feedback-detail>` / `<reply-form>` / `<ignore-button>` |
| 核心字段 | feedbacks[]: {_id, openidHash, type, content, imageUrls[], invoiceHash, status, adminReply, repliedAt, repliedBy} |
| 状态机 | loading → loaded → replying |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 3 状态 | pending / replied / ignored |
| 处理动作 | 回复（带 admin_reply）/ 忽略 |
| 敏感字段 | openid 显示为 hash 后 8 位，invoice 显示 hash + 后 4 位 |

---

### 2.10 pages/admin-ads/admin-ads（广告位配置）

| 维度 | 内容 |
|---|---|
| TabBar | ❌ |
| 路由参数 | 无 |
| 数据来源 | 调 adminListAds |
| 主要组件 | `<ad-slot-table>` / `<position-picker>` / `<enable-toggle>` / `<unit-id-input>` |
| 核心字段 | ads[]: {position, enabled, unitId, updatedAt, updatedBy} |
| 状态机 | loading → loaded → editing |
| 广告位 | ❌ |
| 免责声明 | ❌ |
| 8 个位置 | home_banner / manual_entry_bottom / result_native / history_list / regions_banner / region_detail_inline / claim_unlock / feedback_after |
| 操作 | 启用 / 停用 / 修改 unitId / 查看 CTR / 查看 eCPM |
| 审计 | 启用 / 停用 / 修改必写 admin_audit_logs |

---

## 3. 挂载位速查表

### 3.1 广告位（用户页 8 个，管理员页 0 个）

| # | 位置 | 类型 | 距主功能距离 | 兜底文案 | 页面 |
|---|---|---|---|---|---|
| 1 | home_banner | banner | 距扫码按钮 ≥ 16px | "广告"角标 | pages/index |
| 2 | manual_entry_bottom | banner | 表单按钮上方 16px | "广告"角标 | pages/manual-entry |
| 3 | result_native | 原生 | result-card 下方 16px | "广告"角标 | pages/result |
| 4 | history_list | 插屏 | 列表底部 24px | "广告"角标 | pages/history |
| 5 | regions_banner | banner | 图例下方 16px | "广告"角标 | pages/regions |
| 6 | region_detail_inline | banner | info-card 下方 16px | "广告"角标 | pages/region-detail |
| 7 | claim_unlock | 激励视频 | "解锁详细地址"按钮 | "观看广告解锁" | pages/claim-guide |
| 8 | feedback_after | 插屏 | 提交成功 5 秒后 | "广告"角标 | pages/feedback |

**反伪装硬约束**（页面级）：
- ❌ 不靠近扫码按钮 16px 内
- ❌ 不用"立即查询"/"马上查"伪装成查询按钮
- ❌ 不用中奖相关图标（🎉 / 💰 / 🏆）作视觉引导
- ✅ 必带"广告"角标
- ✅ 最大占屏 25%
- ✅ 颜色对比度 ≥ 3:1

### 3.2 免责声明挂载点（用户页必挂，管理员页不挂）

| 页面 | 是否挂 | 文案 |
|---|---|---|
| index | ✅ 副标 | 本工具根据公开信息整理，查询结果仅供参考 |
| scan | ✅ 底部 | 扫码识别仅作辅助，复杂请改用手动录入 |
| manual-entry | ✅ 表单顶 | 请如实填写，本工具不做真伪验证 |
| result | ✅ **强挂** | 本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准 |
| history | ✅ 顶部 | 历史记录仅保存在本设备，最多 50 条 |
| history-detail | ✅ **强挂** | 同 result |
| regions | ✅ 副标 | 各地区有奖发票活动以当地税务机关最新公告为准。本页面仅展示已收录或监测到的公开信息 |
| region-detail | ✅ **强挂** | 本工具根据公开信息整理，地区活动以当地税务机关最新公告为准 |
| claim-guide | ✅ **强挂** | 本工具根据公开信息整理兑奖流程，请以当地税务机关最新公告为准 |
| feedback | ✅ 提交后 | 我们会尽快核实，最终以官方公告为准 |
| privacy | ✅ 顶部 | 本页内容是产品合规的一部分 |
| agreement | ✅ 顶部 | 使用本产品即表示您同意以下条款 |

### 3.3 底部链接（用户页 footer，管理员页无）

| 页面 | footer 链接 |
|---|---|
| index | 用户协议 / 隐私政策 / 反馈 |
| scan | 改用手动录入 |
| manual-entry | 隐私政策 |
| result | 用户协议 / 隐私政策 |
| history | 清空历史（带二次确认） |
| history-detail | 删除（带二次确认） |
| regions | 用户协议 / 隐私政策 |
| region-detail | 尝试查一张发票 / 反馈地区信息 |
| claim-guide | 立即兑奖（跳外部） |
| feedback | 隐私政策 |
| privacy | 跳用户协议 |
| agreement | 跳隐私政策 |

### 3.4 状态机汇总

| 页面 | 状态 |
|---|---|
| scan | init → scanning → parsed → success / failed |
| manual-entry | empty → filling → submitting → success / failed |
| result | loading → loaded(status) → interacted（11 种 status） |
| history | loading → loaded → empty |
| history-detail | loading → loaded → deleted |
| regions | loading → loaded |
| region-detail | loading → loaded |
| claim-guide | loading → loaded → expired |
| feedback | empty → filling → submitting → success / failed |
| admin-* | loading → loaded → editing（统一） |

---

## 4. 字段命名对齐

### 4.1 与 mini2（数据库）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `region_code` | 地区码（4 位） | string | mini2 |
| `region_name` | 地区名 | string | mini2 |
| `region_status` | 地区 5 状态 | enum | mini2 |
| `program_status` | 地区活动状态 | enum | mini2 |
| `period_code` | 期次编码 | string | mini2 |
| `period_status` | 期次 9 状态 | enum | mini2 |
| `draw_date` | 开奖日期 | date | mini2 |
| `result_count` | 中奖数量 | int | mini2 |

### 4.2 与 mini3（前端）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `status` | result 11 状态 | enum | mini3 result-card |
| `invoice` | 发票完整字段 | object | mini3 manual-entry |
| `period` | 期次信息 | object | mini3 result |
| `prize` | 奖项信息（仅 won） | object | mini3 result |
| `sourceUrl` | 官方来源链接 | string | mini3 result |
| `updatedAt` | 更新时间 | date | mini3 result |
| `ads` | 广告位配置 | object | mini3 |
| `position` | 广告位标识 | string | mini3 ad-slot |

### 4.3 与 mini4（云函数）对齐

| 字段 | 含义 | 类型 | 来源 |
|---|---|---|---|
| `openid` | 微信用户标识 | string | mini4 |
| `openid_hash` | openid hash 后 8 位 | string | mini4 |
| `invoice_code_hash` | 发票代码 sha256 | string | mini4 |
| `invoice_number_hash` | 发票号码 sha256 | string | mini4 |
| `check_code_hash` | 校验码 sha256 | string | mini4 |
| `region_code` | 地区码 | string | mini4 |
| `period_code` | 期次编码 | string | mini4 |
| `query_status` | 查询 6 状态（后端存储用） | enum | mini4 |
| `display_status` | result 11 状态（前端展示用） | enum | mini3 |

### 4.4 状态映射

后端 `query_status`（6 种） → 前端 `display_status`（11 种）：

| 后端 query_status | 前端 display_status | 触发条件 |
|---|---|---|
| `won` | `won` | 命中 approved |
| `not_won` | `not_won` | imported 但未命中 |
| `pending_draw` | `not_drawn` | 期次 pending |
| `no_program` | `region_inactive` / `region_paused` | inactive / paused |
| `manual_only` | `not_won`（manual_only 状态特有文案） | 地区 manual_only |
| `error` | `data_missing` / `invalid_invoice` / `source_pending_review` | 异常细分 |

---

## 5. 验收清单

| # | 检查项 | 页面 | 通过条件 |
|---|---|---|---|
| V1 | 22 页面全部存在 | — | 路径可访问 |
| V2 | 11 个 result 状态可重现 | result | QA 走查 |
| V3 | 8 个广告位全部配置 | 用户页 | admin-ads 可启用 / 停用 |
| V4 | 12 个免责声明挂载点全部存在 | 用户页 | 关键词扫描 |
| V5 | TabBar 正确 | index / history / regions | 第 0/1/2 个 |
| V6 | 字段命名与 mini2/mini3/mini4 对齐 | — | 命名一致 |
| V7 | 敏感字段全部脱敏 | history / result / admin | hash + 后 4 位 |
| V8 | 异常降级路径全部可走 | scan / manual-entry / result | 失败有 toast + 跳转 |
| V9 | 路由参数必传校验 | result / region-detail / claim-guide / history-detail | 缺参时跳首页 |
| V10 | 跨角色权限正确 | admin-* | 普通用户不可访问 |
| V11 | 审计日志完整 | admin-* | 所有变更可追溯 |
| V12 | 性能指标 | 所有页 | 首屏 < 2 秒 / 切换 < 1 秒 |

---

## 6. 关联文档

- 上游：01-PRD.md / 02-user-flow.md
- 配套：mini3 03-frontend-design.md（具体 WXML/组件实现）
- 下游：
  - mini2 地区库（status / period_code / 5 状态）
  - mini4 云函数（字段 / 校验 / 错误码）
  - mini5 自动化（auto_import_batches 字段对齐）
- 合规：04-compliance.md（免责文案、用户协议、隐私政策）
- 数据：05-data-security.md（hash 字段、敏感字段脱敏）
