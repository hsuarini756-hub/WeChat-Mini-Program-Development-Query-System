# 票奖小助手

票奖小助手是一款面向有奖发票惠民活动的微信小程序，用于帮助用户按地区查询已整理的定期开奖名单、记录中奖金额与花销、订阅名单更新提醒，并辅助运营者持续导入新获取的 Excel 名单。

本项目重点不是发票真伪核验或税务业务办理，而是把各地公开活动信息整理成便于普通用户使用的查询工具。查询结果仅供参考，发票真伪、兑奖资格和最终结果请以当地税务大厅或国家税务总局相关渠道为准。

## 项目状态

当前版本已经具备可测试、可部署、可继续运营维护的基础能力：

- 微信小程序前端已完成核心页面。
- 云开发云函数已覆盖查询、规则、期次、记录、订阅、后台导入等能力。
- 已支持发票号码查询和手机号片段查询两种城市规则。
- 已支持定期开奖城市的待开奖、已开奖分组展示。
- 已支持新增 Excel 名单的一键解析、分片导入、归档和飞书通知。
- 已接入微信订阅消息，用于用户主动订阅名单更新提醒。
- 已完成主包瘦身，主包估算约 0.4 MB，低于微信 1.5 MB 限制。
- 已通过项目冒烟测试与安全冒烟测试。

## 核心功能

### 用户侧

- 地区选择
  - 支持按城市选择有奖发票活动地区。
  - 支持展示地区规则、开奖方式、期次日期和开奖日期。
  - 未选择期次时默认使用该地区最近整理期次。

- 发票号码查询
  - 支持单条或多条发票号码查询。
  - 多条号码使用换行分隔。
  - 自动检测重复号码并提示。
  - 查询结果自动去重。
  - 结果页展示总查询条数、每条发票对应状态、中奖金额和总中奖金额。

- 手机号片段查询
  - 部分地区使用手机号前三位、后四位、姓名首字辅助查询。
  - 输入完整姓名时自动取首字用于匹配。
  - 不要求用户输入完整手机号、身份证号或实名认证信息。

- 扫码和相册识别
  - 支持扫码读取二维码文本并提取发票号码。
  - 支持相册选择二维码图片识别。
  - 不上传完整发票原图。

- 定期开奖城市板块
  - 首页展示定期开奖城市。
  - 分为即将开奖和已开奖两个列表。
  - 支持按省份折叠。
  - 即将开奖城市可直接订阅提醒。
  - 已开奖城市可直接跳转查询。

- 中奖记录和记账
  - 支持查看当前累计中奖金额。
  - 支持删除单条中奖记录。
  - 支持按地区统计中奖金额。
  - 支持记录每日花销、中奖金额和利润。
  - 利润为正使用红色，亏损使用绿色。

- 订阅提醒
  - 用户主动点击后触发微信一次性订阅消息授权。
  - 按地区和期次保存订阅。
  - 新名单导入成功后可向已订阅用户发送提醒。

### 管理和运营侧

- 云端数据导入
  - 支持地区规则、期次、中奖结果分片写入云数据库。
  - 支持发票号码类型 shard。
  - 支持手机号片段加姓名首字类型 identity shard。
  - 重复导入同一期数据时以更新为主，避免重复叠加。

- 新获取名单自动导入
  - 本机脚本扫描固定目录中的 Excel 文件。
  - 文件命名约定示例：`湖州市第19期2026-06月-20日定期大奖中奖名单.xlsx`。
  - 自动识别城市、期次、开奖日期和查询方式。
  - 成功后归档到对应城市目录。
  - 失败时保留原文件并生成 `.fail.txt`。
  - 支持飞书成功或失败通知。
  - 可配置 Windows 定时任务每天自动执行。

- 飞书提醒
  - 可用于提醒运营者手动采集城市名单。
  - 可用于新增名单导入结果通知。

## 技术架构

```text
微信小程序前端
  pages/index           首页、查询、地区期次、订阅入口
  pages/regions         地区选择
  pages/region-rule     地区规则
  pages/result          查询结果
  pages/profile         中奖记录、记账台
  pages/settings        隐私说明和本地缓存清理

云函数
  queryLottery                  查询中奖结果
  getRegionDetail               获取地区规则
  getRegionPeriods              获取地区期次
  getScheduledCities            获取定期开奖城市
  subscribeDrawNotice           保存用户订阅
  sendDrawNotifications         发送订阅消息
  savePrizeRecord               保存中奖记录
  getUserPrizeStats             统计中奖金额
  saveProfitLedger              保存记账记录
  adminSeedDatabase             后台导入数据

本机运营脚本
  scripts/build_scheduled_seed.py
  scripts/import_scheduled_shards_cloudbase.py
  scripts/import_new_winning_excels.py
  scripts/install_new_excel_import_task.ps1
```

## 目录说明

```text
.
├── admin/                         后台管理页面
├── cloudfunctions/                云开发云函数
├── common/                        自动采集和解析公共工具
├── config/                        数据来源配置示例
├── db/                            数据库集合和索引初始化脚本
├── docs/                          产品、合规、导入和运维文档
├── pages/                         小程序页面
├── parsers/                       公告和附件解析器
├── scripts/                       数据生成、导入和定时任务脚本
├── seeds/                         种子数据和生成数据目录
├── templates/                     导入模板
├── tests/                         冒烟测试和回归测试
├── tools/                         辅助工具
├── utils/                         前端和云函数共享工具
├── app.js
├── app.json
├── app.wxss
└── project.config.json
```

## 数据模型概览

主要集合包括：

- `regions`：地区基础信息。
- `lottery_rules`：地区活动规则。
- `lottery_periods`：开奖期次。
- `lottery_result_shards`：中奖结果分片。
- `query_logs`：脱敏查询日志。
- `user_prize_records`：用户中奖记录。
- `profit_ledgers`：用户记账记录。
- `subscriptions`：开奖提醒订阅。
- `user_hit_notifications`：命中提醒队列。
- `auto_run_logs`：自动任务日志。

敏感字段处理原则：

- 不保存完整发票原图。
- 不保存完整手机号。
- 不保存身份证号。
- 发票号码、openid 等字段使用 HMAC 或脱敏字段保存。
- 查询记录和记账记录以最小必要字段为准。

## 订阅消息

当前使用微信一次性订阅消息模板：

```text
模板标题：活动预约提醒
关键词：开始日期、活动名称、备注
```

对应字段：

```text
开始日期 -> date17
活动名称 -> thing2
备注     -> thing11
```

模板 ID 配置位置：

```text
utils/subscriptionConfig.js
```

发送云函数：

```text
cloudfunctions/sendDrawNotifications
```

部署时需要配置云函数环境变量：

```text
INTERNAL_TASK_TOKEN
SUBSCRIPTION_OPENID_SECRET
WX_TEMPLATE_ID_DRAW
```

## 本地新增名单导入

默认工作目录：

```text
C:\Users\21402\Desktop\微信小程序开发\新获取名单
```

手动运行：

```powershell
cd "C:\Users\21402\Documents\省钱计划\merged"

& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "scripts\import_new_winning_excels.py" `
  --config "C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json"
```

演练模式：

```powershell
& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" `
  "scripts\import_new_winning_excels.py" `
  --config "C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json" `
  --dry-run
```

安装 Windows 定时任务：

```powershell
powershell -ExecutionPolicy Bypass -File "scripts\install_new_excel_import_task.ps1"
```

配置文件不要提交到 GitHub，建议只保留示例配置。

## 隐私和合规设计

本项目按最小必要原则设计：

- 查询功能不要求手机号授权。
- 查询功能不要求微信昵称、头像或实名认证。
- 用户主动输入的信息仅用于本次查询匹配或本地记录管理。
- 扫码仅读取二维码文本，不上传完整发票图片。
- 订阅提醒仅在用户主动点击并授权后保存。
- 设置页提供本地缓存清理入口。
- 首页和查询结果页保留免责声明。

页面固定免责声明：

```text
免责提示：本小程序仅人工整理各地税务局公开有奖发票活动公告，数据存在延迟、遗漏，查询结果仅供参考，不具备官方法律效力。发票真伪、兑奖资格请以当地税务大厅 / 国家税务总局官方渠道为准。本工具不提供发票核验、税务业务办理服务。
```

## 安全设计

- 云函数不信任客户端传入的 openid。
- 用户侧云函数有基础限流。
- 后台导入和发送通知使用 `INTERNAL_TASK_TOKEN` 或管理员 token 鉴权。
- 发票号码、openid 等字段不明文落库。
- 前端避免 source map 引用。
- 小程序主包排除脚本、种子数据、云函数和临时导入目录。
- GitHub 提交时应排除本地配置、缓存、日志、Excel 原始名单和云函数依赖目录。

## 部署说明

### 1. 微信开发者工具

使用微信开发者工具打开项目根目录：

```text
C:\Users\21402\Documents\省钱计划\merged
```

### 2. 云函数部署

至少需要部署：

```text
queryLottery
getRegionDetail
getRegionPeriods
getScheduledCities
subscribeDrawNotice
sendDrawNotifications
savePrizeRecord
getUserPrizeStats
deletePrizeRecord
saveProfitLedger
getProfitLedger
deleteProfitLedger
adminSeedDatabase
```

涉及依赖的云函数部署时选择云端安装依赖。

### 3. 环境变量

建议配置：

```text
INVOICE_HASH_SECRET
SERVER_SECRET
ADMIN_TOKEN_SECRET
INTERNAL_TASK_TOKEN
SUBSCRIPTION_OPENID_SECRET
WX_TEMPLATE_ID_DRAW
```

不要把真实环境变量写入 GitHub。

## 测试

已运行并通过：

```text
node --check pages\index\index.js
node --check cloudfunctions\subscribeDrawNotice\index.js
node --check cloudfunctions\sendDrawNotifications\index.js
python -m py_compile scripts\import_new_winning_excels.py
node tests\project-smoke.test.js
node tests\security-smoke.test.js
```

最近一次结果：

```text
project-smoke: 7 passed, 0 failed
security-smoke: 10 passed, 0 failed
```

## GitHub 上传注意事项

不要提交：

- `.tmp_scheduled_import/`
- `node_modules/`
- `cloudfunctions/**/node_modules/`
- `project.private.config.json`
- `.env`
- 本机 `new_excel_import_config.local.json`
- Excel 原始名单文件
- `.fail.txt`
- 飞书 webhook、云函数 token、环境变量密钥
- `cloudfunctions/adminSeedDatabase/seeds/additional_winning_chunks/`
- `tools/pydeps/`

推荐上传：

- 小程序前端页面和样式。
- 云函数源码。
- 数据库初始化脚本。
- 导入脚本和配置模板。
- 合规、隐私、运维文档。
- 测试脚本。

## 后续计划

- 优化更多城市规则展示。
- 增强 Excel 表头自动识别。
- 增加导入后的数据质量报告。
- 增加用户订阅管理页。
- 增加运营后台统计图表。
- 完善更多真机兼容性测试。

## License

本项目目前未指定开源许可证。上传 GitHub 前请根据实际意愿选择许可证，例如 MIT、Apache-2.0 或仅私有仓库保存。
