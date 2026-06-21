# 有奖发票小程序 — 数据安全与脱敏规范

> 依据：开发指南第 898-923 行"敏感字段与日志安全"
> 实现位置：`utils/hash.js`、`utils/mask.js`

## 一、敏感字段分级

| 级别 | 字段 | 处置 |
|---|---|---|
| **L1-极高** | `openid`, `unionid`, `idfa` | 只从云环境上下文读取；入库只存 `openid_hash` + `openid_masked` |
| **L1-极高** | `invoice_code`（12 位发票代码） | 入库前 HMAC-SHA256，明文不入库 |
| **L1-极高** | `invoice_number`（8-12 位号码） | 入库前 HMAC-SHA256；仅保留脱敏号供前端展示 |
| **L1-极高** | `check_code`（校验码后 6 位） | 入库前 HMAC-SHA256，明文不入库 |
| **L2-高** | `invoice_amount` | 入库保留（公开开奖信息），但 **禁止** 写入 query_logs |
| **L2-高** | 用户身份证号、手机号 | **禁止** 进入系统；如必须，在前端加密+后端解密 |
| **L3-中** | `region_code`, `period`, `prize_level`, `prize_amount` | 可明文 |
| **L3-中** | `tags`, `note`（用户自定义） | 入库前按 200 字符截断；禁止放联系方式 |

## 二、哈希规范

### 2.1 算法
- 服务端 HMAC：`HMAC-SHA256`
- 输入格式：`HMAC-SHA256(secret, field_name + "|" + normalized_value)`
- 输出：`hex`，长度 64

### 2.2 密钥
- 环境变量 `INVOICE_HASH_SECRET` 或 `SERVER_SECRET`，最少 16 字符，生产建议 32 字节以上随机字符串。
- **线上必须注入**，代码中没有生产兜底密钥。
- 密钥轮换策略：新增 `HASH_VERSION`，新旧版本并行 30 天后清理旧哈希索引。

### 2.3 字段命名约定
- `_hash`：原字段的哈希值（如 `invoice_number_hash`）
- `_masked`：原字段的脱敏展示值（如 `invoice_number_masked` = `****1234`）

## 三、脱敏函数

| 函数 | 输入 | 输出 | 用途 |
|---|---|---|---|
| `maskInvoiceNumber(n)` | 发票号字符串 | `****XXXX`（末 4 位） | 历史列表展示 |
| `maskOpenid(o)` | openid | `oXXXX****YYYY`（前 4 后 4） | 后台列表展示 |
| `maskIdCard(n)` | 身份证 | `前 6 位 + **** + 末 4 位` | 仅在需要时使用 |
| `maskPhone(p)` | 手机号 | `前 3 + **** + 末 4` | 仅在需要时使用 |
| `maskEmail(e)` | 邮箱 | `a***@b.com` | 反馈联系信息 |

脱敏函数全部为 **纯函数**，无副作用，便于在前端直接复用。

## 四、日志安全

### 4.1 query_logs（用户查询日志）
- 字段：`{ openid_masked, region_code, period, invoice_number_hash, invoice_code_hash, is_winning, errcode, created_at }`
- **禁止写入**：`invoice_number` 明文、`invoice_amount`、任何联系方式
- 索引：`{ region_code, period, created_at }` 复合索引

### 4.2 admin_audit_logs（管理员审计日志）
- 字段：`{ admin_username, action, target, ip, ua, before, after, result, created_at }`
- 必填 `admin_username`（不存 token）
- `before/after` 字段：禁止包含敏感字段；如必须，预先 hash

### 4.3 错误日志
- 错误堆栈使用 `Sentry` 或 CloudBase 日志；上传前用 `maskOpenid` / `maskInvoiceNumber` 过滤
- 禁止 `console.log` 出原始 `event.body`

## 五、网络传输

| 通道 | 要求 |
|---|---|
| 微信小程序 → 云函数 | 仅 HTTPS；CloudBase 默认满足 |
| 云函数 → 公开来源 | 仅 HTTPS；强制 15s 超时；拦截内网/localhost/云元数据地址；默认 24h 最小巡检间隔 |
| 云函数 → 数据库 | 走 CloudBase SDK；不直连 MongoDB |
| 后台 Web | HTTPS + HttpOnly Cookie 存 session；二次校验 CSRF token |

## 六、密钥管理

- **生产禁止** 在代码中硬编码任何密钥、盐值
- 通过 CloudBase 控制台 → 云函数 → 环境变量：
  - `INVOICE_HASH_SECRET`（必填，优先使用）
  - `SERVER_SECRET`（可作为 HMAC 备用密钥）
  - `ADMIN_TOKEN_SECRET`（必填）
  - `INTERNAL_TASK_TOKEN`（自动任务必填）
  - `WX_APPID` / `WX_SECRET`（如使用登录）
  - `WECHAT_PAY_MCH_KEY`（如扩展兑奖转账功能）
- 密钥轮换：见公司密钥管理 SOP

## 七、用户隐私协议合规

- 在小程序首屏展示《用户协议》《隐私政策》
- 收集范围明示：仅 openid + 发票哈希 + 地区代码
- 用户可随时调用 `deleteInvoiceHistory` 删除发票历史
- 查询功能不要求手机号、实名认证、微信资料授权；需要手机号片段/姓名首字的地区，只允许用户选择性填写片段，并使用服务端 HMAC。
- 用户可调用 `adminEmailOp`（管理控制台手工处理）发起账号注销请求
- 注销流程：清空 invoice_histories / subscriptions / ad_events → 标记 user_profiles.deleted=true

## 八、最佳实践清单（CI 检查项）

- [ ] 所有云函数入口对 `event` 走 `maskBodyForLog(event)` 脱敏
- [ ] 任何集合 `add` 操作前敏感字段必须过 `hashInvoiceNumber`/`hashInvoiceCode`/`hashCheckCode`
- [ ] 任何新增字段默认 `_masked` 命名空间，禁止直接 `_plain`
- [ ] 禁止出现 `console.log(invoice_number)` / `console.log(openid)`
- [ ] 任何新增 API 在 `docs/API.md` 中标记字段安全级别
- [ ] 错误码变更同步更新 `docs/errorCodes.md`
- [ ] 任何 hash 函数调用必须经过 `utils/hash.js`，禁止 inline `crypto.createHash`
- [ ] 用户侧云函数禁止读取客户端传入的 `event.openid`
- [ ] 自动任务函数必须验证 `admin_token` 或 `INTERNAL_TASK_TOKEN`
- [ ] 小程序上传包禁止包含 source map
