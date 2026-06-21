# 安全加固与防逆向说明

## 结论

微信小程序客户端无法做到绝对防反编译。可行策略是“双层防护”：

- 客户端上传前做压缩、混淆、去 source map、文件名混淆，提高逆向成本。
- 服务端不信任客户端，核心逻辑、密钥、管理员能力、自动导入流水线全部放在云函数并强鉴权。

## 已落地的服务端加固

- 用户身份只从云环境上下文读取，所有用户侧云函数不再信任客户端传入的 `openid`。
- 后台函数使用 `admin_token`，自动任务函数使用 `admin_token` 或 `INTERNAL_TASK_TOKEN`。
- 自动巡检、抓取、解析、创建待审核批次、自动匹配、订阅通知、来源健康检查均已加入口鉴权。
- 发票号、代码、校验码、openid、手机号片段、姓名首字使用服务端 HMAC 或脱敏值，不保存明文。
- 查询中奖后只有用户显式传 `save_prize_record=true` 才写入用户中奖记录。
- 登录、查询、历史、中奖记录、利润台账、删除记录、反馈、订阅和广告事件等用户侧接口均加轻量限流。
- 订阅提醒不直接展示中奖金额，只提示回到小程序查看。
- 公开来源只允许 `https://`，并拦截内网、localhost、云元数据地址。
- 扫码路径在前端本地解析二维码文本，不上传完整发票图片，也不把二维码文本交给云函数解析。
- 运行时文案通过 `tests/security-smoke.test.js` 检查禁用词；固定免责声明作为唯一例外。
- CloudBase 写库已统一经过兼容层处理，旧的 `add({ data: ... })` 写法会在 `@cloudbase/node-sdk` 下转换为顶层字段写入，避免导入成功但查询不到 `region_code` 的问题。

## 当前自动检查

维护或上传前建议运行：

```bash
node tests/project-smoke.test.js
node tests/parser-smoke.test.js
node tests/query-lottery-demo.test.js
node tests/admin-seed-cloudbase-compat.test.js
node tests/require-smoke.test.js
node tests/security-smoke.test.js
```

当前安全 smoke 覆盖：

- 不信任前端伪造 `openid`
- 管理员 token 与内部任务 token 校验
- 用户侧云函数限流
- 禁止 source map 引用
- 禁止手机号授权、用户资料授权、图片上传 API
- 扫码路径本地解析
- 真实中文高风险审核词扫描

`admin-seed-cloudbase-compat.test.js` 会模拟旧版本已经写入 `{ data: ... }` 嵌套记录的情况，确认重新导入后会补齐可按 `region_code` 查询的顶层数据，并能查中深圳演示票。

依赖 CVE 审计目前无法自动完成：各云函数目录没有 `package-lock.json`，`npm audit --json` 会返回 `ENOLOCK`。上线前如果要做依赖漏洞审计，需要先在云函数目录生成 lockfile，或集中维护一份可审计的依赖清单。

## 前端上传前加固流程

项目提供客户端加固工具：

```bash
cd C:\Users\21402\Documents\省钱计划\merged\tools\miniprogram-protection
npm install
node harden-miniprogram.js ..\..\miniprogram ..\..\dist\miniprogram-hardened
```

说明：

- `miniprogram` 替换成真实小程序客户端目录。
- 输出目录用于微信开发者工具上传，不要上传源码目录。
- 工具不会处理 `cloudfunctions`，云函数应按云端部署流程单独部署。

建议在微信开发者工具中开启：

- JS 压缩
- WXML 压缩
- WXSS 压缩
- 文件名混淆
- 忽略未使用文件
- 不上传 source map

## 仍需运营配置

- 云函数环境变量必须配置：
  - `INVOICE_HASH_SECRET`
  - `ADMIN_TOKEN_SECRET`
  - `INTERNAL_TASK_TOKEN`
- 定时触发器调用 `scheduledCheckSources`、`sourceHealthCheck`、`sendDrawNotifications` 时，需要在触发参数中带 `task_token`。
- 云数据库权限应默认拒绝客户端直连写入，用户只通过云函数访问。
- 小程序后台服务器域名只配置备案 HTTPS 域名。

## 防逆向底线

不要把以下内容放到前端：

- HMAC 盐值、管理员 token、内部任务 token
- 中奖匹配完整规则和导入逻辑
- 自动抓取、解析、审核接口调用入口
- 任何可绕过服务端校验的“本地中奖判断”
- 第三方接口密钥、云存储管理权限

前端即使被反编译，也只能看到页面和普通用户查询入口；核心权限必须由云函数和数据库规则兜住。
