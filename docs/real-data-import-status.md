# 真实数据导入状态与操作说明

## 当前已内置

- 地区基础数据：51 条。
- 地区规则数据：48 条。
- 可导入期次：4 条。
- 可查询明细：313 条。
- 广东省：213 条公开定期开奖明细，可被广东省、广州市、东莞市、江门市查询链路使用。
- 上海市：100 条历史公开附件样例，当前仅用于查询链路验证，奖项金额按“详见公告/0 元”保守展示。

深圳市当前按“即时开奖”展示，不放入首页定期开奖城市板块。若后续补入深圳真实历史定期开奖明细，也应作为历史期次展示，不能覆盖当前即时开奖提示。

## 当前不能直接导入为中奖数据的内容

`有奖发票公开中奖名单索引.csv` 主要是城市、标题、链接、摘要和候选入口。它可以补充规则页来源，但大多数行没有具体发票号码、奖项、金额，因此不能直接作为中奖结果导入。

上海已解出的多个大文件标题多为“参与开奖活动的发票代码和发票号码/参与摇奖总数”，更像参与名单，不等同于中奖名单。除非公告明确这些号码就是中奖号码，否则不要导入为 `lottery_results`，否则会把未中奖票误报成命中。

## 云端刷新导入

每次修改种子或云函数后，在微信开发者工具里重新上传部署：

```text
adminSeedDatabase
adminHealthCheck
getRegions
getRegionDetail
getRegionPeriods
getScheduledCities
queryLottery
parseInvoice
savePrizeRecord
saveProfitLedger
getUserPrizeStats
getProfitLedger
deletePrizeRecord
deleteProfitLedger
```

然后运行 `adminSeedDatabase`：

```json
{
  "refresh_seed": true
}
```

如果是第一次初始化，也可以使用：

```json
{
  "init_schema": true,
  "import_seed": true,
  "refresh_seed": true
}
```

执行成功后，返回里应看到 `regions`、`rules`、`periods`、`results` 有 `created` 或 `updated` 数量。

## 部署后自检

重新部署并运行 `adminSeedDatabase` 后，可以运行 `adminHealthCheck` 判断云端是否真的写入成功：

```json
{
  "setup_token": "你的 SETUP_TOKEN"
}
```

自检通过时会返回：

```json
{
  "errcode": "OK",
  "errmsg": "自检通过"
}
```

如果返回 `CHECK_FAILED`，重点看 `data.deploy_hints`。常见原因：

- `regions` / `lottery_rules` / `lottery_periods` / `lottery_results` 数量不足：说明种子没有刷新进当前云环境。
- `shenzhen_instant` 为 `false`：说明云端仍残留旧演示规则，需要重新运行 `refresh_seed` 或清理演示数据。
- `samples_ok` 为 `false`：通常是 `INVOICE_HASH_SECRET` 与导入时不一致，或真实明细没有导入。

## 导入后验证

1. 清缓存并重新编译小程序。
2. 首页“切换地区”应直接显示城市分组，不需要只靠搜索。
3. 首页定期开奖板块应出现广州、东莞、江门；不应出现深圳。
4. 规则页点开应有地区规则摘要，不应空白。
5. 广东测试：选择“广州市”或“广东省”，期次 `gd-2022-07-08`，发票号码 `95581455`，应命中 `100000`。
6. 上海链路测试：选择“上海市”，期次 `sh-2020-06-05`，发票号码 `79300534`，应命中历史公开附件样例。
7. 命中后进入结果页，点击保存，应能在“帐台/我的”看到中奖记录和利润记录。

## 手机号片段类地区

如果某地区按手机号前三位、后四位和姓名首字匹配，不要导入完整手机号。只导入片段：

```json
{
  "region_code": "地区代码",
  "period": "期次编号",
  "phone_prefix3": "138",
  "phone_suffix4": "1234",
  "name_initial": "张",
  "prize_level": "奖项名称",
  "prize_amount": 100,
  "review_status": "approved",
  "requires_phone_fragment": true,
  "requires_name_initial": true,
  "special_match_enabled": true
}
```

## 合规注意

- 不要导入未核对来源的中奖数据。
- 不要上传完整发票原件图片。
- 不要存储完整手机号、身份证号、真实姓名等敏感信息。
- 公开公告可以人工整理摘要，不要大量复制原文或官方页面截图。
- 查询结果只作参考，页面必须保留免责声明。
