# 数据库初始化与当前已知数据导入

本文用于把项目变成“能在微信开发者工具里跑起来”的状态。

## 导入内容

`adminSeedDatabase` 会导入三类数据：

1. 数据库集合与索引：来自 `db/init.js`。
2. 当前项目已有地区与规则种子：来自 `seeds/regions.seed.json`、`seeds/lottery_rules.seed.json`。
3. 开发演示数据：默认只开放深圳市一条演示期次和一条演示中奖记录。

注意：种子里的 36 个地区规则默认都是 `monitoring`，不会展示到用户端。只有 `active` 或 `manual_only` 的地区会出现在地区选择和首页定期城市板块。不要为了让页面热闹就把所有地区改成可查状态。

## 云函数环境变量

在微信开发者工具的云开发环境里，为 `adminSeedDatabase` 配置：

```text
SETUP_TOKEN=请换成至少16位随机字符串
INVOICE_HASH_SECRET=请换成至少16位随机字符串
ADMIN_TOKEN_SECRET=请换成至少16位随机字符串
INTERNAL_TASK_TOKEN=请换成至少16位随机字符串
```

`SETUP_TOKEN` 只用于初始化导入。导入完成后建议删除或更换。

## 第一次导入

1. 在微信开发者工具中右键 `cloudfunctions/adminSeedDatabase`。
2. 选择“上传并部署：云端安装依赖”。
3. 打开云开发控制台，找到云函数 `adminSeedDatabase`。
4. 使用“测试”调用，参数填：

```json
{
  "setup_token": "这里填 SETUP_TOKEN",
  "mode": "current_known",
  "demo_confirm_text": "IMPORT_DEMO_DATA",
  "init_schema": true,
  "import_seed": true,
  "refresh_seed": false
}
```

成功后返回里应看到：

```json
{
  "errcode": "OK",
  "data": {
    "regions": { "created": 36 },
    "rules": { "created": 36 },
    "activated_rules": { "created": 0, "updated": 1 },
    "periods": { "created": 1 },
    "results": { "created": 1 }
  }
}
```

如果再次执行，`created` 可能变成 `exists` 或 `updated`，这是正常的。

如果之前已经用旧版本执行过导入，云数据库里可能残留 `{ data: {...} }` 这种无法按 `region_code` 查询到的旧记录。当前版本的 `adminSeedDatabase` 已做兼容：重新上传并再次执行上面的参数后，会补齐顶层字段形式的地区、规则、期次和结果数据，旧记录留在库里也不会挡住查询。

## 导入后验证

前台选择地区时应该能看到深圳市。首页定期城市板块应至少出现一条深圳演示期次。

演示查询：

```text
地区：深圳市
期次：2026-06 demo period
发票号码：202606180001
```

预期结果：显示中奖金额 500.00。

多条发票测试：

```text
202606180001
123456789001
202606180001
```

预期结果：输入区提示重复，查询结果去重后共 2 条，其中一条中奖、一条没中奖。

## 常见报错

### Cannot find module '../../utils/errorCodes'

这是云函数没有把项目根目录的共享工具一起打包导致的。当前项目已经把核心 6 个云函数改成自包含目录，遇到该错误时请重新上传：

```text
adminSeedDatabase
queryLottery
getRegions
getRegionDetail
getRegionPeriods
getScheduledCities
```

上传方式仍然选择“上传并部署：云端安装依赖”。

### queryLottery 返回 RULE_NOT_FOUND

如果 `adminSeedDatabase` 已经返回 `errcode: "OK"`，并且能看到：

```json
{
  "activated_rules": { "created": 1 },
  "periods": { "created": 1 },
  "results": { "created": 1 }
}
```

但测试 `queryLottery` 仍然返回：

```json
{
  "errcode": "RULE_NOT_FOUND",
  "data": {
    "region_code": "440300"
  }
}
```

优先按下面顺序处理：

1. 右键重新上传 `cloudfunctions/adminSeedDatabase` 和 `cloudfunctions/queryLottery`，必须选择“上传并部署：云端安装依赖”。
2. 同样重新上传 `getRegions`、`getRegionDetail`、`getRegionPeriods`、`getScheduledCities`。
3. 再次用本文“第一次导入”的参数运行 `adminSeedDatabase`，让它补齐顶层字段数据。
4. 确认这些函数所在的云环境和 `adminSeedDatabase` 是同一个云环境。
5. 给 `queryLottery` 配置和 `adminSeedDatabase` 完全一致的 `INVOICE_HASH_SECRET`。
6. 在云函数测试里调用 `queryLottery`：

```json
{
  "region_code": "440300",
  "period": "2026-06",
  "invoice_number": "202606180001"
}
```

预期应返回 `errcode: "MATCH_FOUND"`，并且 `data.prize_amount` 为 `500`。如果仍然返回 `RULE_NOT_FOUND`，通常说明云端还在运行旧版 `queryLottery`，或当前测试选中的云环境不是刚才导入数据的环境。

## 导入真实数据

真实上线前，应通过后台或再次调用 `adminSeedDatabase` 补入：

```json
{
  "setup_token": "这里填 SETUP_TOKEN",
  "import_seed": false,
  "activate_regions": [
    {
      "region_code": "城市或省份代码",
      "program_status": "manual_only",
      "draw_mode": "scheduled",
      "period_type": "monthly",
      "rule_summary": "人工整理后的规则摘要"
    }
  ],
  "periods": [
    {
      "region_code": "城市或省份代码",
      "period": "2026-06",
      "period_name": "2026年6月",
      "invoice_date_from": "2026-06-01",
      "invoice_date_to": "2026-06-30",
      "draw_date": "2026-07-15",
      "status": "imported"
    }
  ],
  "winning_items": [
    {
      "region_code": "城市或省份代码",
      "period": "2026-06",
      "invoice_number": "发票号码",
      "invoice_date": "2026-06-10",
      "invoice_amount": 100,
      "prize_level": "奖项名称",
      "prize_amount": 100
    }
  ]
}
```

只导入人工整理后的中奖号码，不上传完整发票图片，不存明文用户查询记录。中奖结果入库时会使用服务端密钥做哈希匹配。
