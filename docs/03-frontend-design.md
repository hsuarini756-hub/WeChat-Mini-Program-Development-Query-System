# 有奖发票查询助手 — 微信小程序前端设计规范（第三板块）

> 任务 ID：t_3fb1639e
> 来源：有奖发票小程序开发指南.txt §三 第 438-690 行
> 目标：产出 22 页面 / 11 公共组件 / 6 工具模块 / 表单校验 / 状态枚举 / 广告位 / 验收清单 的完整设计规范
> 技术栈：微信小程序原生 + WeUI 风格 + 云函数（CloudBase）
> 编写人：mini3
> 编写时间：2026-06-18

---

## 0. 目录

1. 设计原则
2. 目录结构
3. 页面路由表（22 页面）
4. 用户侧 11 页面 UI 结构
5. 后台侧 11 页面 UI 结构
6. 公共组件 API（11 组件）
7. 工具模块（6 模块）
8. manual-entry 表单校验
9. QueryResultStatus 状态枚举（11 种）
10. 6 个广告位规范
11. 跳转关系与导航图
12. 数据脱敏规范
13. 错误码与异常处理
14. 性能与可访问性
15. 验收清单（8 条）

---

## 1. 设计原则

| # | 原则 | 来源 / 说明 |
|---|---|---|
| 1 | **3 步完成查询** | 验收硬指标：进入首页 → 扫码/录入 → 看结果 |
| 2 | **结果状态清晰** | 11 种 QueryResultStatus 各自独立 UI 与文案 |
| 3 | **敏感信息全部脱敏** | 发票号 / 校验码 / openid 任何展示前必过 mask 工具 |
| 4 | **广告位不伪装成按钮** | 广告位与功能按钮间距 ≥ 16px，且有"广告"角标 |
| 5 | **历史可删除** | history 页每条带删除按钮；首页入口可一键清空 |
| 6 | **地区状态不误导** | monitoring / paused / inactive 状态文案必须明确"暂未确认" |
| 7 | **管理员可审核** | admin-auto-batches 须给 admin 完整的"通过/驳回/重新解析"决策 |
| 8 | **云函数薄壳 + 工具复用** | 业务逻辑在 utils + 云函数，页面只做"展示 + 收参 + 调云函数" |

---

## 2. 目录结构

```
miniprogram/
├── app.js                    # 全局入口，注册云开发、错误上报
├── app.json                  # 22 个 page 路由 + 11 个组件全局注册
├── app.wxss                  # 全局样式变量（颜色/字号/间距/圆角）
├── sitemap.json
│
├── pages/
│   ├── index/                # 首页（4 入口 + 1 banner）
│   ├── scan/                 # 扫码（嵌在首页的 wx.scanCode，可省略独立页）
│   ├── manual-entry/         # 手动录入（6 字段）
│   ├── result/               # 结果页（11 种状态）
│   ├── history/              # 历史列表（7 筛选 + 删除）
│   ├── history-detail/       # 历史详情（与 result 同模板，只读）
│   ├── regions/              # 全国地区状态总览（5 状态）
│   ├── region-detail/        # 单个地区详情（7 字段 + 反馈入口）
│   ├── claim-guide/          # 兑奖指南（奖项/金额/截止/材料）
│   ├── feedback/             # 反馈页（5 类反馈）
│   ├── privacy/              # 隐私政策
│   ├── agreement/            # 用户协议
│   │
│   ├── admin-login/          # 后台登录（鉴权）
│   ├── admin-dashboard/      # 后台首页（5 卡片统计 + 快捷入口）
│   ├── admin-regions/        # 地区管理（编辑状态/规则）
│   ├── admin-rules/          # 规则管理（CRUD）
│   ├── admin-periods/        # 期次管理（导入开奖期次）
│   ├── admin-sources/        # 官方来源管理
│   ├── admin-import/         # 手工导入开奖数据
│   ├── admin-auto-batches/   # 自动采集批次审核
│   ├── admin-feedback/       # 用户反馈处理
│   └── admin-ads/            # 广告位配置
│
├── components/
│   ├── ad-slot/              # 广告位统一组件
│   ├── result-card/          # 结果卡片
│   ├── invoice-form/         # 发票表单（manual-entry 内部用）
│   ├── region-status-tag/    # 地区状态标签（5 色）
│   ├── disclaimer/           # 免责声明
│   ├── empty-state/          # 空状态
│   ├── loading-state/        # 加载状态
│   ├── history-item/         # 历史项
│   ├── prize-card/           # 奖项卡片
│   ├── source-badge/         # 官方来源徽章
│   └── update-status/        # 自动更新状态徽章
│
└── utils/
    ├── invoice-parser.js     # 解析扫码结果（旧版/全电/键值对）
    ├── region-map.js         # 发票代码 → 地区码 映射
    ├── request.js            # wx.cloud.callFunction 包装
    ├── format.js             # 金额/日期/脱敏格式化
    ├── constants.js          # 全局常量（状态码/广告位 ID/枚举）
    └── status-text.js        # QueryResultStatus → 文案/图标/颜色
```

---

## 3. 页面路由表（22 页面）

### 3.1 app.json 注册顺序

```json
{
  "pages": [
    "pages/index/index",
    "pages/scan/scan",
    "pages/manual-entry/manual-entry",
    "pages/result/result",
    "pages/history/history",
    "pages/history-detail/history-detail",
    "pages/regions/regions",
    "pages/region-detail/region-detail",
    "pages/claim-guide/claim-guide",
    "pages/feedback/feedback",
    "pages/privacy/privacy",
    "pages/agreement/agreement",
    "pages/admin-login/admin-login",
    "pages/admin-dashboard/admin-dashboard",
    "pages/admin-regions/admin-regions",
    "pages/admin-rules/admin-rules",
    "pages/admin-periods/admin-periods",
    "pages/admin-sources/admin-sources",
    "pages/admin-import/admin-import",
    "pages/admin-auto-batches/admin-auto-batches",
    "pages/admin-feedback/admin-feedback",
    "pages/admin-ads/admin-ads"
  ]
}
```

### 3.2 页面总览表

| # | 路径 | 名称 | TabBar | 来源用户 | 主要数据 | 调云函数 |
|---|---|---|---|---|---|---|
| 1 | `index` | 首页 | ✅ Tab 0 | 普通用户 | — | `getHomeBanners` |
| 2 | `scan` | 扫码 | ❌ | 普通用户 | scan result | `parseInvoiceQR` |
| 3 | `manual-entry` | 手动录入 | ❌ | 普通用户 | form input | `parseManualInvoice` |
| 4 | `result` | 查询结果 | ❌ | 普通用户 | invoice + result | `queryInvoice` |
| 5 | `history` | 历史列表 | ✅ Tab 1 | 普通用户 | history list | `listHistory` |
| 6 | `history-detail` | 历史详情 | ❌ | 普通用户 | history item | `getHistoryItem` |
| 7 | `regions` | 全国地区 | ✅ Tab 2 | 普通用户 | region list | `listRegions` |
| 8 | `region-detail` | 地区详情 | ❌ | 普通用户 | region + periods | `getRegionDetail` |
| 9 | `claim-guide` | 兑奖指南 | ❌ | 普通用户 | prize info | `getClaimGuide` |
| 10 | `feedback` | 反馈 | ❌ | 普通用户 | form | `submitFeedback` |
| 11 | `privacy` | 隐私政策 | ❌ | 普通用户 | static | — |
| 12 | `agreement` | 用户协议 | ❌ | 普通用户 | static | — |
| 13 | `admin-login` | 后台登录 | ❌ | 管理员 | form | `adminLogin` |
| 14 | `admin-dashboard` | 后台首页 | ❌ | 管理员 | 5 统计 | `adminStats` |
| 15 | `admin-regions` | 地区管理 | ❌ | 管理员 | regions | `adminListRegions` |
| 16 | `admin-rules` | 规则管理 | ❌ | 管理员 | rules | `adminListRules` |
| 17 | `admin-periods` | 期次管理 | ❌ | 管理员 | periods | `adminListPeriods` |
| 18 | `admin-sources` | 来源管理 | ❌ | 管理员 | sources | `adminListSources` |
| 19 | `admin-import` | 数据导入 | ❌ | 管理员 | import form | `adminImport` |
| 20 | `admin-auto-batches` | 自动批次审核 | ❌ | 管理员 | batches | `adminListBatches` |
| 21 | `admin-feedback` | 反馈处理 | ❌ | 管理员 | feedbacks | `adminListFeedbacks` |
| 22 | `admin-ads` | 广告位配置 | ❌ | 管理员 | ad config | `adminListAds` |

**TabBar 三个**：`index` / `history` / `regions`。
其他页面通过 `wx.navigateTo` 推入栈，超过 10 层用 `wx.redirectTo`。

---

## 4. 用户侧 11 页面 UI 结构

### 4.1 首页 `index`

**路由参数**：无
**TabBar 位置**：第 0 个

```
<view class="page-index">
  <!-- 顶部产品名 -->
  <view class="header">
    <text class="title">有奖发票查询助手</text>
    <text class="subtitle">扫码或录入发票，查询是否参与当地有奖发票活动</text>
  </view>

  <!-- 主按钮区 -->
  <view class="primary-actions">
    <button class="btn-primary" bindtap="onScanTap">
      <text>📷 扫码查发票</text>
    </button>
    <button class="btn-secondary" bindtap="onManualTap">
      <text>✏️ 手动录入</text>
    </button>
  </view>

  <!-- 次入口 -->
  <view class="entry-grid">
    <view class="entry" bindtap="onHistoryTap">
      <text>📋 查询历史</text>
    </view>
    <view class="entry" bindtap="onRegionsTap">
      <text>🗺️ 全国地区活动</text>
    </view>
  </view>

  <!-- 广告位（不靠近扫码按钮，间距 ≥ 16px） -->
  <ad-slot position="home_banner" enabled="{{ads.home_banner}}" />

  <!-- 底部协议入口 -->
  <view class="footer">
    <text bindtap="onAgreementTap">用户协议</text>
    <text>|</text>
    <text bindtap="onPrivacyTap">隐私政策</text>
    <text>|</text>
    <text bindtap="onFeedbackTap">反馈</text>
  </view>
</view>
```

**交互逻辑**：
- `onScanTap`：调用 `wx.scanCode`（scanType: ['qrCode']）→ 解析结果 → 跳转 result
- `onManualTap`：`wx.navigateTo` 推到 manual-entry
- `onHistoryTap`：`wx.switchTab` 切到 history
- `onRegionsTap`：`wx.switchTab` 切到 regions

**首页广告策略**（来自开发指南）：
- ✅ 可预留 banner 广告
- ❌ 不要放在扫码按钮附近，避免误触
- 位置：footer 上方，主按钮下方居中
- 高度：建议 80px，宽度撑满

---

### 4.2 扫码 `scan`

**说明**：开发指南未列独立页。**方案 A**：直接用 `wx.scanCode` API 弹窗扫码，无需独立页。**方案 B**：做独立页承载摄像头授权 + 自定义扫码 UI。**采用方案 A**（保留 pages/scan 目录作为占位实现，逻辑写在 index 主页的 onScanTap 内）。

**保留文件作用**：
- 占位 + 文档化"扫码 = wx.scanCode 弹窗"的决策
- 未来若需自定义扫码框时已留目录

---

### 4.3 手动录入 `manual-entry`

**路由参数**：可选 `region`（从 regions 进来预填地区）

```
<view class="page-manual-entry">
  <view class="form-header">
    <text>请如实填写发票信息</text>
  </view>

  <invoice-form
    invoice="{{invoice}}"
    bind:change="onFormChange"
    bind:submit="onSubmit"
    bind:scan-tap="onScanTap"
  />

  <view class="form-tips">
    <text>· 发票号码不能为空</text>
    <text>· 开票日期不能为空</text>
    <text>· 金额必须是数字</text>
    <text>· 地区不能为空</text>
    <text>· 发票代码可选，缺失时降低匹配可信度</text>
    <text>· 校验码可选，但建议填写</text>
  </view>
</view>
```

**invoice-form 组件内部字段**（详细见 §6.3）：

| 字段 | 必填 | 校验 |
|---|---|---|
| 发票代码 `code` | ❌ | 10 或 12 位数字；缺失仅降权不阻断 |
| 发票号码 `number` | ✅ | 8-20 位数字/字母 |
| 开票日期 `date` | ✅ | 格式 YYYY-MM-DD，不晚于今天 |
| 发票金额 `amount` | ✅ | 数字 > 0，最多 2 位小数 |
| 校验码后六位 `checkCode` | ❌ | 6 位数字/字母，缺失降权 |
| 地区 `region` | ✅ | 31 省 + 5 计划单列市，picker |

**提交时**：
1. 调 `request.call('parseManualInvoice', invoice)` 解析
2. 解析成功 → `wx.redirectTo` 跳 result（传 invoice + regionCode）
3. 解析失败 → toast 错误，保持在当前页

---

### 4.4 查询结果 `result`

**路由参数**（必传）：
- `invoice`：扫码/录入解析后的发票 JSON
- `regionCode`：识别出的地区码

```
<view class="page-result">
  <result-card
    status="{{result.status}}"
    invoice="{{result.invoice}}"
    region="{{result.region}}"
    period="{{result.period}}"
    prize="{{result.prize}}"
    sourceUrl="{{result.sourceUrl}}"
    updatedAt="{{result.updatedAt}}"
    bind:save-history="onSaveHistory"
    bind:subscribe-draw="onSubscribeDraw"
    bind:view-claim="onViewClaim"
  />

  <ad-slot position="result_native" enabled="{{ads.result_native}}" />

  <disclaimer text="本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准。" />
</view>
```

**result-card 内部结构**（详细见 §6.2）：
1. 顶部状态条（图标 + 文案 + 颜色，按 11 种状态切换）
2. 发票脱敏信息（号码后四位、金额、日期）
3. 地区名
4. 期次 + 开奖日期
5. 奖项信息（仅 won 状态）
6. 官方来源链接（按钮）
7. 数据更新时间
8. 操作按钮区：
   - 保存历史（除已存在外都显示）
   - 开奖提醒（not_drawn 状态显示）
   - 查看兑奖指南（won 状态显示）
   - 反馈错误（所有状态都显示）

**11 种状态显示规则**（按开发指南 §三.4 第 545-556 行原文）：

| status | 文案 | 图标 | 主色 | 显示字段 |
|---|---|---|---|---|
| `won` | 恭喜，疑似命中奖项，请以官方公告为准 | 🎉 | #F56C6C 红 | 全部 + 奖项 |
| `not_won` | 当前已导入开奖数据中未匹配中奖记录 | 😔 | #909399 灰 | 全部 -奖项 |
| `not_drawn` | 该期尚未开奖，可订阅提醒 | ⏳ | #E6A23C 橙 | 全部 + 预计开奖时间 |
| `region_inactive` | 该地区暂未发现官方有奖发票活动 | ℹ️ | #909399 灰 | 仅地区 + 反馈入口 |
| `region_monitoring` | 该地区已纳入监测，规则待复核 | 🔍 | #E6A23C 橙 | 地区 + 监测时间 |
| `region_paused` | 该地区活动目前暂停 | ⏸️ | #909399 灰 | 地区 + 暂停时间 |
| `rule_not_match` | 该发票可能不符合当地活动范围 | ⚠️ | #E6A23C 橙 | 地区 + 规则摘要 |
| `data_missing` | 该地区活动存在，但暂未收录对应期开奖数据 | 📭 | #E6A23C 橙 | 地区 + 反馈入口 |
| `invalid_invoice` | 发票信息不完整或格式异常 | ❌ | #F56C6C 红 | 错误详情 + 返回按钮 |
| `need_manual_confirm` | 信息匹配不足，需要人工核对官方公告 | ✋ | #E6A23C 橙 | 地区 + 官方链接 |
| `source_pending_review` | 系统发现疑似新开奖公告，正在审核数据 | 🔄 | #409EFF 蓝 | 地区 + 提示文案 |

---

### 4.5 历史记录 `history`

**TabBar 位置**：第 1 个

```
<view class="page-history">
  <!-- 顶部筛选 tabs -->
  <view class="filter-tabs">
    <view class="tab {{filter === 'all' ? 'active' : ''}}" bindtap="onFilterTap" data-k="all">全部</view>
    <view class="tab {{filter === 'won' ? 'active' : ''}}" bindtap="onFilterTap" data-k="won">已中奖</view>
    <view class="tab {{filter === 'not_won' ? 'active' : ''}}" bindtap="onFilterTap" data-k="not_won">未中奖</view>
    <view class="tab {{filter === 'not_drawn' ? 'active' : ''}}" bindtap="onFilterTap" data-k="not_drawn">未开奖</view>
    <view class="tab {{filter === 'inactive' ? 'active' : ''}}" bindtap="onFilterTap" data-k="inactive">暂无活动</view>
    <view class="tab {{filter === 'monitoring' ? 'active' : ''}}" bindtap="onFilterTap" data-k="monitoring">待复核</view>
    <view class="tab {{filter === 'pending' ? 'active' : ''}}" bindtap="onFilterTap" data-k="pending">数据待审核</view>
  </view>

  <!-- 列表 -->
  <view class="history-list">
    <history-item
      wx:for="{{list}}"
      wx:key="id"
      item="{{item}}"
      bind:tap="onItemTap"
      bind:delete="onItemDelete"
    />
  </view>

  <!-- 空状态 -->
  <empty-state wx:if="{{!loading && list.length === 0}}" text="暂无查询记录" />

  <!-- 加载状态 -->
  <loading-state wx:if="{{loading}}" />

  <!-- 底部操作 -->
  <view class="bottom-bar" wx:if="{{list.length > 0}}">
    <button bindtap="onClearAll">清空历史</button>
  </view>

  <!-- 广告位（不影响查询主操作） -->
  <ad-slot position="history_list" enabled="{{ads.history_list}}" />
</view>
```

**筛选项**（来自开发指南 §三.5 第 582-589 行）：
- 全部 / 已中奖 / 未中奖 / 未开奖 / 暂无活动 / 待复核 / 数据待审核

**交互**：
- 点击项：`wx.navigateTo` 推 `history-detail?id=...`
- 长按项 / 点删除图标：弹确认框 → 调 `deleteHistory` 云函数
- 清空历史：二次确认 → 调 `clearAllHistory` 云函数

---

### 4.6 历史详情 `history-detail`

**路由参数**：`id`
**说明**：与 result 页使用同一 result-card 组件，数据源从历史记录读（已脱敏），状态只读不可重查。

```
<view class="page-history-detail">
  <result-card
    status="{{item.status}}"
    invoice="{{item.invoice}}"
    region="{{item.region}}"
    period="{{item.period}}"
    prize="{{item.prize}}"
    sourceUrl="{{item.sourceUrl}}"
    updatedAt="{{item.updatedAt}}"
    readonly="{{true}}"
  />
  <disclaimer text="本工具根据公开信息整理，查询结果仅供参考，请以当地税务机关官方公告为准。" />
</view>
```

**与 result 的差异**：
- 没有"保存历史"按钮（已存在）
- 没有"开奖提醒"按钮
- 没有广告位（历史详情是辅助页，避免重复曝光）
- 标题栏显示"查询详情 - YYYY-MM-DD HH:mm"

---

### 4.7 全国地区 `regions`

**TabBar 位置**：第 2 个

```
<view class="page-regions">
  <view class="header">
    <text class="title">全国有奖发票活动</text>
    <text class="subtitle">各地区有奖发票活动以当地税务机关最新公告为准</text>
  </view>

  <!-- 状态图例 -->
  <view class="legend">
    <region-status-tag status="active" show-label />
    <region-status-tag status="manual_only" show-label />
    <region-status-tag status="monitoring" show-label />
    <region-status-tag status="inactive" show-label />
    <region-status-tag status="paused" show-label />
  </view>

  <!-- 地区列表（按省分组） -->
  <view class="region-list">
    <view class="province-group" wx:for="{{provinces}}" wx:key="code">
      <view class="province-name">{{item.name}}</view>
      <view class="region-grid">
        <view
          class="region-cell"
          wx:for="{{item.regions}}"
          wx:key="code"
          wx:for-item="region"
          bindtap="onRegionTap"
          data-code="{{region.code}}"
        >
          <text>{{region.name}}</text>
          <region-status-tag status="{{region.status}}" />
        </view>
      </view>
    </view>
  </view>
</view>
```

**5 种地区状态**（来自开发指南 §三.6 第 601-606 行）：

| status | 标签 | 颜色 | 文案 |
|---|---|---|---|
| `active` | 可查询 | #67C23A 绿 | 当前有活动，数据已维护 |
| `manual_only` | 人工维护 | #409EFF 蓝 | 可查询，数据人工维护 |
| `monitoring` | 待复核 | #E6A23C 橙 | 已纳入监测，规则待复核 |
| `inactive` | 暂无活动 | #909399 灰 | 暂未发现官方有奖发票活动 |
| `paused` | 暂停中 | #F56C6C 红 | 该地区活动目前暂停 |

---

### 4.8 地区详情 `region-detail`

**路由参数**：`code`（地区码）

```
<view class="page-region-detail">
  <view class="header">
    <text class="region-name">{{region.name}}</text>
    <region-status-tag status="{{region.status}}" show-label />
  </view>

  <view class="info-card">
    <view class="info-row">
      <text class="label">税务机关</text>
      <text class="value">{{region.taxAuthority}}</text>
    </view>
    <view class="info-row">
      <text class="label">活动状态</text>
      <region-status-tag status="{{region.status}}" />
    </view>
    <view class="info-row">
      <text class="label">官方来源</text>
      <text class="value" bindtap="onSourceTap">{{region.officialSourceTitle}}</text>
    </view>
    <view class="info-row">
      <text class="label">最近复核时间</text>
      <text class="value">{{region.lastVerifiedAt}}</text>
    </view>
    <view class="info-row">
      <text class="label">最近数据更新时间</text>
      <text class="value">{{region.lastDataUpdatedAt}}</text>
    </view>
    <view class="info-row">
      <text class="label">已收录期次数</text>
      <text class="value">{{region.periodCount}}</text>
    </view>
  </view>

  <view class="action-bar">
    <button bindtap="onFeedbackTap">用户反馈</button>
  </view>

  <ad-slot position="region_detail" enabled="{{ads.region_detail}}" />

  <disclaimer text="各地区有奖发票活动以当地税务机关最新公告为准。本页面仅展示已收录或监测到的公开信息。" />
</view>
```

---

### 4.9 兑奖指南 `claim-guide`

**路由参数**：`periodId`（可选，从 result 跳来）

```
<view class="page-claim-guide">
  <prize-card
    prize="{{prize}}"
    amount="{{prize.amount}}"
    deadline="{{prize.deadline}}"
    method="{{prize.method}}"
    materials="{{prize.materials}}"
  />

  <view class="official-link">
    <text>官方公告：</text>
    <text class="link" bindtap="onOpenLink">{{prize.sourceUrl}}</text>
  </view>

  <view class="notes">
    <text class="notes-title">注意事项</text>
    <text wx:for="{{prize.notes}}" wx:key="*this">· {{item}}</text>
  </view>

  <ad-slot position="claim_guide" enabled="{{ads.claim_guide}}" />

  <disclaimer text="兑奖方式、材料、期限等信息可能随官方规则调整，请在兑奖前核对当地税务机关官方公告。" />
</view>
```

**兑奖指南字段**（来自开发指南 §三.7 第 619-630 行）：
- 奖项
- 金额
- 兑奖截止日期
- 兑奖方式
- 所需材料
- 官方公告链接
- 注意事项
- 免责声明

---

### 4.10 反馈 `feedback`

**路由参数**：可选 `regionCode` / `invoiceId`（从 result/region-detail 跳来时预填）

```
<view class="page-feedback">
  <view class="form-header">
    <text>您的反馈会帮助我们改进</text>
  </view>

  <view class="form-group">
    <text class="label">反馈类型</text>
    <picker mode="selector" range="{{feedbackTypes}}" bindchange="onTypeChange">
      <view class="picker-value">{{feedbackTypeLabel}}</view>
    </picker>
  </view>

  <view class="form-group">
    <text class="label">地区（可选）</text>
    <picker mode="region" bindchange="onRegionChange">
      <view class="picker-value">{{regionLabel}}</view>
    </picker>
  </view>

  <view class="form-group">
    <text class="label">发票信息（可选）</text>
    <view class="invoice-snapshot" wx:if="{{invoiceSnapshot}}">
      <text>号码：{{invoiceSnapshot.maskedNumber}}</text>
      <text>日期：{{invoiceSnapshot.date}}</text>
      <text>金额：¥{{invoiceSnapshot.amount}}</text>
    </view>
  </view>

  <view class="form-group">
    <text class="label">详细描述</text>
    <textarea
      value="{{description}}"
      maxlength="500"
      placeholder="请详细说明问题（500 字以内）"
      bindinput="onDescriptionInput"
    />
  </view>

  <view class="form-group">
    <text class="label">联系方式（可选）</text>
    <input
      value="{{contact}}"
      maxlength="50"
      placeholder="邮箱或微信号，便于回复"
      bindinput="onContactInput"
    />
  </view>

  <button class="btn-primary" bindtap="onSubmit">提交反馈</button>
</view>
```

**5 类反馈类型**（来自开发指南 §一.3 普通用户）：
1. 错误结果反馈
2. 缺失地区反馈
3. 数据过时
4. 广告问题
5. 其他

**提交时**：
- 调 `request.call('submitFeedback', payload)`
- 成功 → toast + 返回上一页
- 失败 → toast 错误

---

### 4.11 隐私政策 `privacy`

**静态页**：内容由 `pages/privacy/privacy.js` 的 data.text 承载，每季度 review 时通过云函数 `getPrivacyText` 拉最新版本。

```
<view class="page-static">
  <view class="title">隐私政策</view>
  <view class="updated">最后更新：{{updatedAt}}</view>
  <rich-text nodes="{{content}}" />
</view>
```

**必须包含**（来自开发指南 §一.4 第 151-158 行 + 141-149 行）：
- 收集哪些数据
- 为什么收集
- 如何使用
- 如何删除
- 联系方式
- 不长期保存完整校验码说明
- 不明文长期保存完整发票号码说明
- 用户可删除历史记录说明
- 管理后台不展示完整发票敏感字段说明
- 自动采集系统不保存用户隐私数据说明

---

### 4.12 用户协议 `agreement`

**结构同 privacy 页**。

**必须包含**（来自开发指南 §一.4 第 141-149 行）：
- 服务范围
- 用户行为规范
- 免责声明（不绕过验证码、不调用非公开接口）
- 知识产权
- 协议变更
- 法律适用

---

## 5. 后台侧 11 页面 UI 结构

> 共同前提：所有 admin-* 页面必须在 `onLoad` 调 `adminAuthCheck()`，未登录跳 `admin-login`。
> 共同组件：`<admin-header title="..." back bind:back="onBack" />`（在每个页 json 复用，不计入 11 公共组件）

### 5.1 后台登录 `admin-login`

```
<view class="page-admin-login">
  <view class="form-group">
    <text class="label">账号</text>
    <input value="{{username}}" bindinput="onUsernameInput" />
  </view>
  <view class="form-group">
    <text class="label">密码</text>
    <input password value="{{password}}" bindinput="onPasswordInput" />
  </view>
  <view class="form-group">
    <text class="label">二步验证码</text>
    <input value="{{totp}}" bindinput="onTotpInput" maxlength="6" />
  </view>
  <button class="btn-primary" bindtap="onLogin">登录</button>
</view>
```

**调云函数**：`adminLogin` → 返回 admin token → 缓存到 `wx.setStorageSync('adminToken', ...)`。

---

### 5.2 后台首页 `admin-dashboard`

**5 统计卡片**：
1. 今日查询数
2. 累计发票记录
3. 自动采集批次（待审核 / 总数）
4. 用户反馈（待处理 / 总数）
5. 广告昨日收益（可选展示）

```
<view class="page-admin-dashboard">
  <view class="stat-grid">
    <view class="stat-card" wx:for="{{stats}}" wx:key="key">
      <text class="stat-label">{{item.label}}</text>
      <text class="stat-value">{{item.value}}</text>
      <text class="stat-sub" wx:if="{{item.sub}}">{{item.sub}}</text>
    </view>
  </view>

  <view class="quick-entries">
    <view class="entry" bindtap="onRegionsTap">📍 地区管理</view>
    <view class="entry" bindtap="onRulesTap">📐 规则管理</view>
    <view class="entry" bindtap="onPeriodsTap">📅 期次管理</view>
    <view class="entry" bindtap="onSourcesTap">🔗 来源管理</view>
    <view class="entry" bindtap="onImportTap">📥 手工导入</view>
    <view class="entry" bindtap="onAutoBatchesTap">🤖 自动批次审核</view>
    <view class="entry" bindtap="onFeedbackTap">💬 反馈处理</view>
    <view class="entry" bindtap="onAdsTap">📢 广告配置</view>
  </view>
</view>
```

---

### 5.3 地区管理 `admin-regions`

**列表 + 编辑弹窗模式**：
- 列表项：地区名 + 状态（region-status-tag）+ 收录期次 + 最后复核
- 操作：编辑状态、查看详情、查看历史

```
<view class="page-admin-regions">
  <view class="search-bar">
    <input placeholder="搜索地区" bindinput="onSearch" />
  </view>
  <view class="region-list">
    <view class="region-row" wx:for="{{list}}" wx:key="code" bindtap="onEdit" data-code="{{item.code}}">
      <text class="region-name">{{item.name}}</text>
      <region-status-tag status="{{item.status}}" />
      <text class="period-count">{{item.periodCount}} 期</text>
      <text class="verified">{{item.lastVerifiedAt}}</text>
    </view>
  </view>
  <loading-state wx:if="{{loading}}" />
  <empty-state wx:if="{{!loading && list.length === 0}}" />
</view>
```

**编辑弹窗**（`onEdit` 后弹出）：
- 地区名（只读）
- 状态（5 选 1 picker）
- 税务机关
- 官方来源链接
- 备注

---

### 5.4 规则管理 `admin-rules`

**列表 + 编辑弹窗模式**：
- 列表项：地区 + 周期（monthly/quarterly/...）+ 抽奖资格 + 备注
- 操作：编辑、删除（仅未引用）、查看引用

```
<view class="page-admin-rules">
  <view class="rule-list">
    <view class="rule-row" wx:for="{{list}}" wx:key="id" bindtap="onEdit" data-id="{{item.id}}">
      <text class="region">{{item.regionName}}</text>
      <text class="period">{{item.periodTypeLabel}}</text>
      <text class="eligibility">{{item.eligibilityLabel}}</text>
      <text class="note">{{item.note}}</text>
    </view>
  </view>
  <button class="btn-fab" bindtap="onAdd">+ 新建规则</button>
</view>
```

**编辑弹窗**：
- 地区
- 周期类型（monthly / bimonthly / quarterly / half_year / yearly）
- 抽奖资格（满额金额、最小区间等）
- 开始 / 结束日期
- 备注

---

### 5.5 期次管理 `admin-periods`

**列表 + 详情**：
- 列表项：地区 + 期次名 + 开奖日期 + 中奖条数 + 数据状态
- 详情：中奖名单（仅展示脱敏号码）

```
<view class="page-admin-periods">
  <view class="filter-bar">
    <picker mode="selector" range="{{regionList}}" bindchange="onRegionFilter">地区筛选</picker>
    <picker mode="date" bindchange="onDateFilter">日期筛选</picker>
  </view>
  <view class="period-list">
    <view class="period-row" wx:for="{{list}}" wx:key="id" bindtap="onDetail" data-id="{{item.id}}">
      <text class="region">{{item.regionName}}</text>
      <text class="name">{{item.name}}</text>
      <text class="draw-date">{{item.drawDate}}</text>
      <text class="winners">{{item.winnerCount}} 条</text>
    </view>
  </view>
</view>
```

---

### 5.6 来源管理 `admin-sources`

**列表 + CRUD**：
- 列表项：地区 + 来源类型 + 链接 + 状态（active / paused / broken）
- 操作：编辑、暂停、测试抓取

---

### 5.7 数据导入 `admin-import`

**手工导入开奖数据**：

```
<view class="page-admin-import">
  <view class="form-group">
    <text class="label">地区</text>
    <picker range="{{regionList}}" bindchange="onRegionChange">...</picker>
  </view>
  <view class="form-group">
    <text class="label">期次</text>
    <input value="{{periodName}}" />
  </view>
  <view class="form-group">
    <text class="label">开奖日期</text>
    <picker mode="date" />
  </view>
  <view class="form-group">
    <text class="label">中奖名单（每行一条：号码,奖项,金额）</text>
    <textarea
      value="{{winnersText}}"
      maxlength="10000"
      placeholder="例如：12345678,一等奖,10000"
    />
  </view>
  <view class="form-group">
    <text class="label">官方公告链接</text>
    <input value="{{sourceUrl}}" />
  </view>
  <button class="btn-primary" bindtap="onImport">导入</button>
  <view class="preview" wx:if="{{preview}}">
    <text class="preview-title">预览（{{preview.length}} 条）</text>
    <view wx:for="{{preview}}" wx:key="*this">{{item}}</view>
  </view>
</view>
```

---

### 5.8 自动批次审核 `admin-auto-batches`

**展示字段**（来自开发指南 §三.8 第 632-647 行）：
- 自动发现的公告
- 来源地区
- 来源链接
- 公告标题
- 发现时间
- 解析状态
- 解析置信度
- 提取出的期次
- 提取出的中奖条数
- 审核按钮 / 驳回按钮 / 重新解析按钮

```
<view class="page-admin-auto-batches">
  <view class="filter-bar">
    <view class="tab {{status === 'pending' ? 'active' : ''}}" bindtap="onStatusFilter" data-k="pending">待审核</view>
    <view class="tab {{status === 'approved' ? 'active' : ''}}" bindtap="onStatusFilter" data-k="approved">已通过</view>
    <view class="tab {{status === 'rejected' ? 'active' : ''}}" bindtap="onStatusFilter" data-k="rejected">已驳回</view>
    <view class="tab {{status === 'reparsing' ? 'active' : ''}}" bindtap="onStatusFilter" data-k="reparsing">重新解析中</view>
  </view>

  <view class="batch-list">
    <view class="batch-card" wx:for="{{list}}" wx:key="id">
      <view class="batch-header">
        <text class="title">{{item.noticeTitle}}</text>
        <update-status status="{{item.parseStatus}}" confidence="{{item.confidence}}" />
      </view>
      <view class="batch-meta">
        <text>地区：{{item.regionName}}</text>
        <text>来源：<text class="link" bindtap="onOpenLink" data-url="{{item.sourceUrl}}">{{item.sourceUrl}}</text></text>
        <text>发现：{{item.foundAt}}</text>
        <text>期次：{{item.periodName}}</text>
        <text>中奖条数：{{item.winnerCount}}</text>
      </view>
      <view class="batch-actions" wx:if="{{item.parseStatus === 'pending'}}">
        <button bindtap="onApprove" data-id="{{item.id}}">通过</button>
        <button bindtap="onReject" data-id="{{item.id}}">驳回</button>
        <button bindtap="onReparse" data-id="{{item.id}}">重新解析</button>
      </view>
    </view>
  </view>
</view>
```

---

### 5.9 反馈处理 `admin-feedback`

**列表 + 详情**：
- 列表项：类型 + 提交时间 + 状态（未处理 / 已回复 / 已忽略）
- 详情：用户描述、地区、发票脱敏信息、回复输入

---

### 5.10 广告位配置 `admin-ads`

**6 个广告位**（来自开发指南 §三.9 第 651-657 行）：
- home_banner
- result_native
- history_list
- claim_guide
- region_detail
- reward_video

**配置项**（来自开发指南 §三.9 第 660-665 行）：
```json
{
  "position": "result_native",
  "enabled": true,
  "ad_unit_id": "",
  "fallback_hidden": true
}
```

**页面结构**：
```
<view class="page-admin-ads">
  <view class="ad-card" wx:for="{{ads}}" wx:key="position">
    <view class="ad-header">
      <text class="position">{{item.positionLabel}}</text>
      <switch checked="{{item.enabled}}" bindchange="onEnabledChange" data-pos="{{item.position}}" />
    </view>
    <view class="ad-config">
      <text class="label">广告单元 ID</text>
      <input value="{{item.adUnitId}}" bindinput="onUnitIdInput" data-pos="{{item.position}}" />
      <text class="label">无广告时</text>
      <picker range="{{fallbackOptions}}" value="{{item.fallbackHidden ? 1 : 0}}" bindchange="onFallbackChange" data-pos="{{item.position}}">
        <view class="picker-value">{{item.fallbackLabel}}</view>
      </picker>
    </view>
  </view>
  <button class="btn-primary" bindtap="onSave">保存配置</button>
</view>
```

---

### 5.11 后台"其他"页面（admin-rules / admin-periods / admin-sources / admin-import / admin-feedback）

均为"列表 + 编辑"模式，UI 与 §5.3-§5.7 / §5.9 同构。每个页面在 `onLoad` 调 `adminAuthCheck()` 并按需分页加载。

---

## 6. 公共组件 API（11 组件）

### 6.1 广告位 `ad-slot`

**路径**：`components/ad-slot/`

| Prop | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `position` | String | ✅ | — | 广告位 ID（6 个之一） |
| `enabled` | Boolean | ❌ | true | 总开关（来自 admin-ads） |
| `adUnitId` | String | ❌ | "" | 微信广告单元 ID |
| `fallbackHidden` | Boolean | ❌ | true | 无广告时是否隐藏整个组件 |

**内部行为**：
- 若 `enabled === false` 或 `adUnitId === ""` → 不渲染
- 若 `fallbackHidden === true` → `wx.createBannerAd` 拉取失败时整个组件 `display: none`
- 若 `fallbackHidden === false` → 显示"暂无广告"占位

**事件**：无（广告位不需要事件回传）

**反误触设计**（关键）：
- 高度固定 80-120px，宽度撑满
- 内部带"广告"角标（`<text class="ad-badge">广告</text>`，8px 字号，右上角）
- 与相邻功能按钮间距 ≥ 16px
- 不可用 `cover-view` 覆盖

**6 个位置使用规约**：

| position | 使用页面 | 位置 |
|---|---|---|
| `home_banner` | index | 底部 footer 上方，间距主按钮 16px |
| `result_native` | result | result-card 下方，disclaimer 上方 |
| `history_list` | history | 列表底部，bottom-bar 上方 |
| `claim_guide` | claim-guide | prize-card 下方 |
| `region_detail` | region-detail | info-card 下方 |
| `reward_video` | result | 仅在 won 状态显示，激励视频解锁查看兑奖材料 |

---

### 6.2 结果卡片 `result-card`

**路径**：`components/result-card/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `status` | String | ✅ | QueryResultStatus 11 种之一 |
| `invoice` | Object | ✅ | `{code, number(脱敏), date, amount}` |
| `region` | Object | ✅ | `{name, code}` |
| `period` | Object | ❌ | `{name, drawDate, drawExpectedAt}` |
| `prize` | Object | ❌ | `{name, amount, deadline, method, materials}` |
| `sourceUrl` | String | ❌ | 官方公告链接 |
| `updatedAt` | String | ❌ | 数据更新时间 |
| `readonly` | Boolean | ❌ | history-detail 用 true，禁用按钮 |

**Event**：

| 事件 | 触发 | payload |
|---|---|---|
| `save-history` | 点击"保存历史" | — |
| `subscribe-draw` | 点击"开奖提醒" | `{periodId}` |
| `view-claim` | 点击"查看兑奖指南" | `{periodId}` |
| `feedback` | 点击"反馈错误" | `{regionCode, invoiceSnapshot}` |
| `open-source` | 点击"官方来源" | `{url}` |

**内部结构**（按状态分支）：

```
<view class="result-card {{status}}">
  <!-- 1. 状态头部 -->
  <view class="status-bar">
    <text class="status-icon">{{statusIconMap[status]}}</text>
    <text class="status-text">{{statusTextMap[status]}}</text>
  </view>

  <!-- 2. 发票信息（脱敏） -->
  <view class="invoice-info">
    <view class="row"><text>号码</text><text>{{invoice.maskedNumber}}</text></view>
    <view class="row"><text>开票日期</text><text>{{invoice.date}}</text></view>
    <view class="row"><text>金额</text><text>¥{{invoice.amount}}</text></view>
  </view>

  <!-- 3. 地区 + 期次 -->
  <view class="region-section">
    <text class="region-name">{{region.name}}</text>
    <text wx:if="{{period}}">{{period.name}} · {{period.drawDate || period.drawExpectedAt}}</text>
  </view>

  <!-- 4. 奖项（仅 won） -->
  <view class="prize-section" wx:if="{{status === 'won'}}">
    <prize-card prize="{{prize}}" amount="{{prize.amount}}" deadline="{{prize.deadline}}" />
  </view>

  <!-- 5. 官方来源 -->
  <view class="source-section" wx:if="{{sourceUrl}}">
    <source-badge url="{{sourceUrl}}" updatedAt="{{updatedAt}}" bind:tap="onOpenSource" />
  </view>

  <!-- 6. 操作按钮 -->
  <view class="action-section">
    <button wx:if="{{status === 'not_drawn' && !readonly}}" bindtap="onSubscribeDraw">开奖提醒</button>
    <button wx:if="{{status === 'won' && !readonly}}" bindtap="onViewClaim">查看兑奖指南</button>
    <button wx:if="{{!readonly}}" bindtap="onSaveHistory">保存历史</button>
    <button bindtap="onFeedback">反馈错误</button>
  </view>
</view>
```

---

### 6.3 发票表单 `invoice-form`

**路径**：`components/invoice-form/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `invoice` | Object | ❌ | 初始值（编辑历史详情时用） |
| `regionPreselect` | String | ❌ | 预选地区码 |
| `submitting` | Boolean | ❌ | 提交中状态（禁用按钮） |

**Event**：

| 事件 | 触发 | payload |
|---|---|---|
| `change` | 任一字段变化 | `{field, value, valid}` |
| `submit` | 点击"查询" | `invoice` 完整对象 |
| `scan-tap` | 点击"扫码代替录入" | — |
| `region-tap` | 点击"选择地区" | — |

**内部 6 字段**：

| 字段 | 双向绑定 | 校验 |
|---|---|---|
| 发票代码 `code` | 10/12 位数字 | 缺失仅降权 |
| 发票号码 `number` | 8-20 位数字/字母 | 必填 |
| 开票日期 `date` | YYYY-MM-DD | 必填，不晚于今天 |
| 发票金额 `amount` | 数字 > 0 | 必填，最多 2 位小数 |
| 校验码后六位 `checkCode` | 6 位数字/字母 | 缺失仅降权 |
| 地区 `regionCode` | 31 省 + 5 计划单列市 | 必填 |

**校验时机**：
- `onBlur` 单字段校验，错误显示红框 + 错误文案
- `onSubmit` 全字段校验，任一必填项失败 → toast"请补全必填项" + 滚动到第一个错误字段

**提交时 payload 形状**：
```json
{
  "code": "011002000000",
  "number": "12345678",
  "date": "2024-03-15",
  "amount": "88.50",
  "checkCode": "AB12CD",
  "regionCode": "110000"
}
```

---

### 6.4 地区状态标签 `region-status-tag`

**路径**：`components/region-status-tag/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `status` | String | ✅ | 5 种之一：`active` / `manual_only` / `monitoring` / `inactive` / `paused` |
| `showLabel` | Boolean | ❌ | true 时显示文字，false 时仅显示颜色点 |

**Event**：无

**颜色映射**（在组件内 const 定义）：

| status | 颜色 | 文案 |
|---|---|---|
| `active` | #67C23A | 可查询 |
| `manual_only` | #409EFF | 人工维护 |
| `monitoring` | #E6A23C | 待复核 |
| `inactive` | #909399 | 暂无活动 |
| `paused` | #F56C6C | 暂停中 |

---

### 6.5 免责声明 `disclaimer`

**路径**：`components/disclaimer/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | String | ✅ | 免责声明文本 |
| `type` | String | ❌ | `default`（灰）/ `warning`（黄）/ `danger`（红） |

**Event**：无

**样式**：
- 顶部 1px 分割线
- 浅灰底（#F7F8FA）
- 字号 12px
- 左右 16px 内边距
- 上下 12px 内边距

---

### 6.6 空状态 `empty-state`

**路径**：`components/empty-state/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | String | ❌ | 默认 "暂无数据" |
| `icon` | String | ❌ | emoji 或图标 URL，默认 📭 |
| `actionText` | String | ❌ | 行动按钮文案 |
| `showAction` | Boolean | ❌ | 是否显示行动按钮 |

**Event**：
| 事件 | 触发 |
|---|---|
| `action` | 点击行动按钮 |

---

### 6.7 加载状态 `loading-state`

**路径**：`components/loading-state/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `text` | String | ❌ | 默认 "加载中..." |
| `type` | String | ❌ | `inline` / `fullscreen` / `skeleton` |

**Event**：无

---

### 6.8 历史项 `history-item`

**路径**：`components/history-item/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `item` | Object | ✅ | `{id, status, invoice, region, period, queryAt}` |

**Event**：
| 事件 | 触发 | payload |
|---|---|---|
| `tap` | 点击项 | `{id}` |
| `delete` | 点击删除图标 | `{id}` |

---

### 6.9 奖项卡片 `prize-card`

**路径**：`components/prize-card/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `prize` | String | ✅ | 奖项名（一等/二等/.../参与奖） |
| `amount` | String | ❌ | 金额（"¥10,000"） |
| `deadline` | String | ❌ | 兑奖截止日期 |
| `method` | String | ❌ | 兑奖方式 |
| `materials` | String[] | ❌ | 所需材料清单 |
| `celebrate` | Boolean | ❌ | true 时显示 🎉 动效 |

**Event**：无

---

### 6.10 来源徽章 `source-badge`

**路径**：`components/source-badge/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `url` | String | ✅ | 官方公告链接 |
| `updatedAt` | String | ❌ | 数据更新时间 |

**Event**：
| 事件 | 触发 |
|---|---|
| `tap` | 点击（打开 URL） |

**样式**：盾牌图标 + 链接前 16 字 + 省略号 + 角标"官方"

---

### 6.11 自动更新状态徽章 `update-status`

**路径**：`components/update-status/`

| Prop | 类型 | 必填 | 说明 |
|---|---|---|---|
| `status` | String | ✅ | `pending` / `parsing` / `success` / `failed` / `low_confidence` |
| `confidence` | Number | ❌ | 0-1，仅 low_confidence 时显示具体数值 |

**Event**：无

**颜色映射**：

| status | 颜色 | 文案 |
|---|---|---|
| `pending` | #909399 | 待解析 |
| `parsing` | #409EFF | 解析中 |
| `success` | #67C23A | 解析成功 |
| `failed` | #F56C6C | 解析失败 |
| `low_confidence` | #E6A23C | 低置信度 {{(confidence*100).toFixed(0)}}% |

---

## 7. 工具模块（6 模块）

### 7.1 `utils/invoice-parser.js`

**职责**：解析扫码结果 / 手动录入，支持新版全电发票 / 旧版 / 多种分隔符。

```js
// 公开 API
parseInvoice(rawText: string) => {
  success: boolean,
  invoice: {
    code?: string,         // 发票代码（旧版）
    number: string,
    date: string,          // YYYY-MM-DD
    amount: string,        // 保留 2 位小数
    checkCode?: string,    // 校验码后 6 位
    source: 'qrcode' | 'manual' | 'csv'
  } | null,
  error?: string,
  errorCode?: string
}
```

**支持格式**：
- 新版全电发票（20 位发票号码 + 动态要素）
- 旧版：逗号分隔 `01,12345678,2024-03-15,88.50,AB12CD`
- 制表符 / 竖线 / 分号分隔
- 键值对 `号码:12345678 金额:88.50`

**fallback**：
- 解析失败时返回 `{success: false, errorCode: 'INVALID_INVOICE'}`

---

### 7.2 `utils/region-map.js`

**职责**：发票代码 → 地区码 映射。

```js
// 公开 API
inferRegionFromInvoiceCode(code: string) => {
  regionCode: string | null,  // 6 位行政区划码
  regionName: string | null,
  confidence: 'high' | 'medium' | 'low'
}

getRegionName(code: string) => string
getAllRegions() => Array<{code, name, status}>
```

**实现要点**：
- 发票代码前 4 位对应地区码
- 计划单列市（深圳/厦门/宁波/青岛/大连）需特殊处理
- 找不到时返回 null，由用户手动选择

---

### 7.3 `utils/request.js`

**职责**：统一封装 `wx.cloud.callFunction`，处理 token、loading、错误。

```js
// 公开 API
const request = {
  call(name: string, data?: object, options?: {
    loading?: boolean,    // 默认 true
    silent?: boolean,     // 静默失败（不 toast）
    timeout?: number      // 默认 30s
  }) => Promise<any>
}
```

**统一处理**：
- 自动注入 `cloudUserId`、`requestId`
- 业务错误码：弹 toast（除非 silent）
- 网络错误：弹"网络异常，请重试"
- 超时：弹"请求超时"
- 返回 `{success, data, errorCode, message}` 统一结构

---

### 7.4 `utils/format.js`

**职责**：金额 / 日期 / 脱敏格式化。

```js
formatAmount(n: number | string) => string        // 88.5 -> "88.50"
formatDate(s: string) => string                   // 20240315 -> "2024-03-15"
formatDateTime(s: string) => string               // 同上 + HH:mm
maskInvoiceNumber(n: string) => string            // "12345678" -> "****5678"
maskCheckCode(c: string) => string                // "AB12CD" -> "**12CD"
maskOpenid(o: string) => string                   // "oXyz...ABC" -> "oXyz***ABC"
relativeTime(s: string) => string                 // "3 分钟前" / "2 天前"
```

---

### 7.5 `utils/constants.js`

**职责**：全局常量。

```js
export const QUERY_RESULT_STATUS = {
  WON: 'won',
  NOT_WON: 'not_won',
  NOT_DRAWN: 'not_drawn',
  REGION_INACTIVE: 'region_inactive',
  REGION_MONITORING: 'region_monitoring',
  REGION_PAUSED: 'region_paused',
  RULE_NOT_MATCH: 'rule_not_match',
  DATA_MISSING: 'data_missing',
  INVALID_INVOICE: 'invalid_invoice',
  NEED_MANUAL_CONFIRM: 'need_manual_confirm',
  SOURCE_PENDING_REVIEW: 'source_pending_review',
}

export const REGION_STATUS = {
  ACTIVE: 'active',
  MANUAL_ONLY: 'manual_only',
  MONITORING: 'monitoring',
  INACTIVE: 'inactive',
  PAUSED: 'paused',
}

export const AD_POSITIONS = [
  'home_banner', 'result_native', 'history_list',
  'claim_guide', 'region_detail', 'reward_video',
]

export const FEEDBACK_TYPES = [
  {value: 'wrong_result', label: '错误结果反馈'},
  {value: 'missing_region', label: '缺失地区反馈'},
  {value: 'outdated_data', label: '数据过时'},
  {value: 'ad_issue', label: '广告问题'},
  {value: 'other', label: '其他'},
]

export const ADMIN_PAGES = [
  'admin-regions', 'admin-rules', 'admin-periods',
  'admin-sources', 'admin-import', 'admin-auto-batches',
  'admin-feedback', 'admin-ads',
]
```

---

### 7.6 `utils/status-text.js`

**职责**：QueryResultStatus / RegionStatus → 文案/图标/颜色。

```js
// 公开 API
getStatusInfo(status: string) => {
  text: string,
  icon: string,
  color: string,
  bgColor: string,
  category: 'success' | 'neutral' | 'warning' | 'danger' | 'info',
}

getRegionStatusInfo(status: string) => 同上形状
```

**QueryResultStatus 11 种映射**（与 §4.4 表格一致）：

```js
const QUERY_STATUS_MAP = {
  won: { text: '恭喜，疑似命中奖项，请以官方公告为准', icon: '🎉', color: '#F56C6C', bgColor: '#FEF0F0', category: 'success' },
  not_won: { text: '当前已导入开奖数据中未匹配中奖记录', icon: '😔', color: '#909399', bgColor: '#F4F4F5', category: 'neutral' },
  not_drawn: { text: '该期尚未开奖，可订阅提醒', icon: '⏳', color: '#E6A23C', bgColor: '#FDF6EC', category: 'warning' },
  region_inactive: { text: '该地区暂未发现官方有奖发票活动', icon: 'ℹ️', color: '#909399', bgColor: '#F4F4F5', category: 'neutral' },
  region_monitoring: { text: '该地区已纳入监测，规则待复核', icon: '🔍', color: '#E6A23C', bgColor: '#FDF6EC', category: 'warning' },
  region_paused: { text: '该地区活动目前暂停', icon: '⏸️', color: '#909399', bgColor: '#F4F4F5', category: 'neutral' },
  rule_not_match: { text: '该发票可能不符合当地活动范围', icon: '⚠️', color: '#E6A23C', bgColor: '#FDF6EC', category: 'warning' },
  data_missing: { text: '该地区活动存在，但暂未收录对应期开奖数据', icon: '📭', color: '#E6A23C', bgColor: '#FDF6EC', category: 'warning' },
  invalid_invoice: { text: '发票信息不完整或格式异常', icon: '❌', color: '#F56C6C', bgColor: '#FEF0F0', category: 'danger' },
  need_manual_confirm: { text: '信息匹配不足，需要人工核对官方公告', icon: '✋', color: '#E6A23C', bgColor: '#FDF6EC', category: 'warning' },
  source_pending_review: { text: '系统发现疑似新开奖公告，正在审核数据', icon: '🔄', color: '#409EFF', bgColor: '#ECF5FF', category: 'info' },
}
```

---

## 8. manual-entry 表单校验

### 8.1 字段规则表

| 字段 | 必填 | 类型 | 格式正则 | 其他规则 |
|---|---|---|---|---|
| 发票代码 `code` | ❌ | string | `/^\d{10}$\|^\d{12}$/` | 缺失仅降权（标记 `codeMissing: true`） |
| 发票号码 `number` | ✅ | string | `/^[A-Z0-9]{8,20}$/` | 全大写 |
| 开票日期 `date` | ✅ | string | `/^\d{4}-\d{2}-\d{2}$/` | 不晚于今天；早于 2010-01-01 给警告 |
| 发票金额 `amount` | ✅ | string | `/^\d+(\.\d{1,2})?$/` | > 0；≤ 99999999.99 |
| 校验码后六位 `checkCode` | ❌ | string | `/^[A-Z0-9]{6}$/` | 缺失仅降权 |
| 地区 `regionCode` | ✅ | string | 6 位行政区划码 | 必须在 31 省 + 5 计划单列市范围内 |

### 8.2 校验时机

- `onBlur` → 单字段校验，错误显示红框 + 错误文案
- `onChange` → 实时清除错误状态
- `onSubmit` → 全字段校验，任一必填项失败 → toast + 滚动到第一个错误字段

### 8.3 错误文案

| 字段 | 错误情况 | 文案 |
|---|---|---|
| code | 长度错 | "发票代码为 10 或 12 位数字" |
| code | 非数字 | "发票代码只能包含数字" |
| number | 空 | "请输入发票号码" |
| number | 格式错 | "发票号码为 8-20 位字母或数字" |
| date | 空 | "请选择开票日期" |
| date | 未来 | "开票日期不能晚于今天" |
| date | 早于 2010 | "开票日期过早，请确认"（仅警告） |
| amount | 空 | "请输入发票金额" |
| amount | 格式错 | "金额格式不正确" |
| amount | ≤ 0 | "金额必须大于 0" |
| checkCode | 格式错 | "校验码后六位为 6 位字母或数字" |
| regionCode | 空 | "请选择地区" |

### 8.4 降权策略

当 `code` 或 `checkCode` 缺失时，提交 payload 携带 `confidence: 'low'`，云函数据此在匹配时仅返回可能的候选而非精确结果，前端在 result 页顶部加灰色提示条"信息不完整，仅供参考"。

---

## 9. QueryResultStatus 状态枚举（11 种）

完整定义见 §4.4 表格 + §7.6 `QUERY_STATUS_MAP`。

**UI 落地规则**：
1. 每种状态独立颜色（5 选 1：红/橙/蓝/绿/灰）
2. 每种状态独立图标（emoji）
3. 每种状态独立文案（不可合并）
4. 每种状态独立可执行操作（按钮组合）

**特殊状态**：
- `won` → 显示完整奖项 + 兑奖指南入口
- `not_drawn` → 显示预计开奖时间 + 提醒订阅
- `region_inactive` / `region_monitoring` / `region_paused` → 不显示发票金额（避免误导）
- `invalid_invoice` → 顶部红条 + 返回按钮
- `source_pending_review` → 蓝色 loading 风 + "正在审核"文案

---

## 10. 6 个广告位规范

| position | 使用页面 | 位置 | 类型 | 防误触策略 |
|---|---|---|---|---|
| `home_banner` | index | 底部 footer 上方，间距主按钮 16px | banner | 高度 80px；不可覆盖在扫码按钮上 |
| `result_native` | result | result-card 下方，disclaimer 上方 | native | 与结果卡片间距 24px |
| `history_list` | history | 列表底部，bottom-bar 上方 | native | 与"清空"按钮间距 16px |
| `claim_guide` | claim-guide | prize-card 下方 | banner | 与兑奖操作按钮间距 16px |
| `region_detail` | region-detail | info-card 下方 | banner | 与反馈按钮间距 16px |
| `reward_video` | result（仅 won 状态） | "查看兑奖材料"解锁 | video | 仅在中奖状态出现，激励视频解锁兑奖材料 |

**通用规范**：
- 所有广告位带"广告"角标（8px 字号，右上角，灰底白字）
- 不可用 `cover-view` 覆盖
- 不可伪装成按钮/中奖提示
- 无广告时按 `fallbackHidden` 决定隐藏或显示占位
- 数据上报：曝光 / 点击 必须可统计

---

## 11. 跳转关系与导航图

### 11.1 主要路径

```
[首页]
  ├─ 扫码 → [result] ─────────────────────────────┐
  ├─ 手动录入 → [manual-entry] → [result] ───────┤
  ├─ 查询历史 → [history]                         │
  │                 └─ 点击项 → [history-detail]  │
  ├─ 全国地区 → [regions]                         │
  │                └─ 点击地区 → [region-detail]  │
  │                                       └─ 反馈 → [feedback]   │
  ├─ 兑奖指南 → [claim-guide] (从 result 的 won 状态也可入)   │
  ├─ 反馈 → [feedback]                            │
  └─ 协议 → [privacy] / [agreement]              │
                                                 │
[result]                                        │
  ├─ 保存历史 → toast 成功                      │
  ├─ 订阅开奖 → 弹订阅确认                      │
  ├─ 查看兑奖 → [claim-guide]                   │
  └─ 反馈错误 → [feedback] (预填 regionCode + invoiceSnapshot)  │
```

### 11.2 后台路径

```
[admin-login] ─(登录成功)→ [admin-dashboard]
                                ├─ 地区管理 → [admin-regions]
                                ├─ 规则管理 → [admin-rules]
                                ├─ 期次管理 → [admin-periods]
                                ├─ 来源管理 → [admin-sources]
                                ├─ 手工导入 → [admin-import]
                                ├─ 自动批次审核 → [admin-auto-batches]
                                ├─ 反馈处理 → [admin-feedback]
                                └─ 广告配置 → [admin-ads]
```

### 11.3 跳转栈管理

- TabBar 页面（index / history / regions）：用 `wx.switchTab`
- 普通跳转：栈深度 < 10 用 `wx.navigateTo`，≥ 10 用 `wx.redirectTo`
- 关闭当前页：返回上一步用 `wx.navigateBack`
- 重启到首页：`wx.reLaunch({url: '/pages/index/index'})`

---

## 12. 数据脱敏规范

### 12.1 显示脱敏

| 字段 | 原始 | 展示 | 工具 |
|---|---|---|---|
| 发票号 `number` | 12345678 | ****5678 | `maskInvoiceNumber` |
| 校验码 `checkCode` | AB12CD | **12CD | `maskCheckCode` |
| 金额 `amount` | 88.5 | ¥88.50 | `formatAmount` |
| openid | oXyz...ABC | oXyz***ABC | `maskOpenid` |
| 发票代码 `code` | 011002000000 | 0110****0000 | `maskInvoiceCode`（新增） |

### 12.2 存储脱敏

| 字段 | 存储 |
|---|---|
| 发票号 | SHA-256 hash + 后 4 位明文（用于展示） |
| 校验码 | SHA-256 hash（不存明文） |
| 发票代码 | SHA-256 hash + 脱敏版本（用于辅助识别） |
| openid | 明文（云开发上下文自带） |
| 金额 | 明文（数值，便于匹配） |
| 开票日期 | 明文（数值） |

**工具**：`utils/mask.js` + `utils/hash.js`（与第四板块对齐）

### 12.3 传输脱敏

- 所有云函数调用走 HTTPS（云开发默认）
- 客户端只传脱敏字段 + hash，完整原始数据仅在用户提交时短暂存在
- 日志：query_logs 集合只存 hash + 状态 + 时间，不存明文

---

## 13. 错误码与异常处理

### 13.1 业务错误码（前端相关）

| code | 含义 | 用户提示 |
|---|---|---|
| `INVALID_INVOICE` | 发票格式错 | "请检查发票信息" |
| `REGION_NOT_FOUND` | 地区未识别 | "请手动选择地区" |
| `RATE_LIMIT` | 限流 | "操作过于频繁，请稍后再试" |
| `NETWORK_ERROR` | 网络异常 | "网络异常，请重试" |
| `AUTH_REQUIRED` | 后台未登录 | 跳 admin-login |
| `AUTH_EXPIRED` | 后台 token 过期 | 跳 admin-login |
| `INSUFFICIENT_PERMISSION` | 后台权限不足 | "无操作权限" |
| `REGION_INACTIVE` | 地区暂无活动 | result 状态：region_inactive |
| `REGION_PAUSED` | 地区暂停 | result 状态：region_paused |
| `DATA_MISSING` | 数据缺失 | result 状态：data_missing |

### 13.2 系统错误码

| code | 含义 | 用户提示 |
|---|---|---|
| `INTERNAL_ERROR` | 服务端异常 | "服务异常，请稍后再试" |
| `TIMEOUT` | 超时 | "请求超时，请重试" |
| `MAINTENANCE` | 维护中 | "系统维护中" |

### 13.3 异常处理流程

1. **wx.scanCode 失败**：toast "扫码失败，请重试或手动录入"
2. **云函数返回错误**：按 §13.1 文案 toast
3. **网络断开**：监听 `wx.onNetworkStatusChange`，断网时顶部红条提示
4. **重复点击**：所有按钮 200ms 节流
5. **数据为空**：empty-state 组件 + 引导文案

---

## 14. 性能与可访问性

### 14.1 性能

- 首屏渲染：result-card skeleton 占位，避免白屏
- 图片懒加载：`<image lazy-load />`
- 长列表分页：history / regions / admin-* 列表分页加载，每页 20 条
- 防抖：搜索输入 300ms 防抖
- 节流：按钮点击 200ms 节流
- 数据缓存：地区列表、用户协议、隐私政策 `wx.setStorageSync` 缓存 1 天

### 14.2 可访问性

- 所有可点击元素 ≥ 44x44 px（按钮最小尺寸）
- 文字对比度 ≥ 4.5:1
- 重要操作有"二次确认"弹窗（删除、清空）
- 表单字段有关联的 `<label>`
- 错误状态用 `aria-live="polite"` 通知

### 14.3 兼容性

- 微信版本 ≥ 8.0.0
- 基础库版本 ≥ 3.0.0
- 不使用 `wx.getStorageSync` 的同步 API 在 `onLoad` 大批量读取

---

## 15. 验收清单（8 条，对应开发指南 §三.10 第 681-688 行）

| # | 验收项 | 落地位置 | 自检方式 |
|---|---|---|---|
| 1 | 用户 3 步内完成查询 | index → 扫码/录入 → result | 路径追踪：tap 数 ≤ 3 |
| 2 | 结果页状态清晰 | result-card 11 种状态独立 UI | 枚举测试：每种状态截图比对 |
| 3 | 所有敏感发票信息脱敏展示 | format.maskInvoiceNumber/Code/CheckCode | 单测：9 个 case 全部脱敏 |
| 4 | 广告不遮挡查询结果 | 6 个广告位间距规则 | 视觉回归：扫描所有 result 页 |
| 5 | 历史记录可以删除 | history-item 删除按钮 + 清空按钮 | E2E：删除单条 + 清空全部 |
| 6 | 地区活动状态不误导用户 | region-status-tag 5 色 + 文案 | 视觉回归：5 种状态各拍 1 张 |
| 7 | 管理员可以审核自动采集结果 | admin-auto-batches 3 按钮 | E2E：通过 / 驳回 / 重新解析 |
| 8 | 首页文案无误导性官方宣传 | 首页文案 + privacy/agreement | 关键词扫描：剔除"官方/保证/最准" |

---

## 16. 自检脚本（设计阶段）

由于第三板块产出是设计规范，自检通过 markdown 渲染 + 链接检查完成：
- 所有 22 页面路径在 §3.1 app.json 中注册
- 所有 11 组件在 §6 给出完整 props/events
- 所有 6 工具模块在 §7 给出公开 API
- 所有 11 种状态在 §4.4 + §7.6 双重定义
- 所有 8 条验收标准在 §15 给出落地位置

实现阶段（由后续 worker 完成）需补充：
- 单元测试：format.js / mask.js / status-text.js
- E2E 测试：扫码 → result → 保存历史 → 删除
- 视觉回归：result-card 11 种状态截图
- 兼容性测试：3 个微信基础库版本

---

## 17. 交付物清单

| 文件 | 路径 | 说明 |
|---|---|---|
| 本规范 | `miniprogram/docs/03-frontend-design.md` | 主交付物 |
| 路由表 | `miniprogram/app.json` | 22 页面注册 |
| 全局样式 | `miniprogram/app.wxss` | 颜色/字号/间距变量 |
| 22 页面 wxml/js/json/wxss | `miniprogram/pages/*/` | 每个页面 4 个文件 |
| 11 组件 wxml/js/json/wxss | `miniprogram/components/*/` | 每个组件 4 个文件 |
| 6 工具模块 | `miniprogram/utils/*.js` | 公开 API |
| constants 补充 | `miniprogram/utils/constants.js` | 枚举/广告位/反馈类型 |

---

## 18. 与其他板块的衔接

- **第一板块**（产品 PRD）：本规范严格遵循 PRD 中的"3 步查询"、"不绕过验证码"、"脱敏展示"原则
- **第二板块**（地区库 / 规则库 / 期次库）：本规范的 `region-status-tag` 5 色直接对应第二板块的 5 种 region status
- **第四板块**（云函数 / 数据安全）：本规范中的 22 个云函数名（`queryInvoice` / `listHistory` / ...）与第四板块的函数一一对应
- **第五板块**（自动更新）：本规范的 `admin-auto-batches` 页面直接消费第五板块的 `auto_import_batches` 集合

---

> 文档结束 — 共 18 节，覆盖 22 页面 / 11 组件 / 6 工具 / 11 状态 / 6 广告位 / 8 验收
> 编写人：mini3
> 编写时间：2026-06-18 02:24 UTC+8
