# 新获取名单一键导入说明

## 日常使用

以后只做一件事：把 Excel 放进：

`C:\Users\21402\Desktop\微信小程序开发\新获取名单`

推荐命名：

`xx市第xx期2026-xx月-xx日定期大奖中奖名单.xlsx`

也兼容：

- `xx市第xx期2026-06-21定期大奖中奖名单.xlsx`
- `xx市第xx期2026年6月21日定期大奖中奖名单.xls`

成功导入后，原文件会移动到：

`C:\Users\21402\Desktop\微信小程序开发\定期中奖名单\对应城市\`

失败时，原文件会留在 `新获取名单`，旁边生成 `原文件名.fail.txt`，里面会写失败原因。

## 第一次配置

```powershell
cd "C:\Users\21402\Documents\省钱计划\merged"

& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" "scripts\import_new_winning_excels.py" --config "C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json" --init-config
```

然后打开：

`C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json`

填写：

- `setup_token`：云函数 `adminSeedDatabase` 环境变量里的 `SETUP_TOKEN`
- `feishu_webhook_url`：飞书机器人 Webhook
- `feishu_bot_secret`：如果飞书机器人开启签名校验才填

## 手动演练

只解析，不导入，不移动文件：

```powershell
cd "C:\Users\21402\Documents\省钱计划\merged"

& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" "scripts\import_new_winning_excels.py" --config "C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json" --dry-run
```

正式导入：

```powershell
& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" "scripts\import_new_winning_excels.py" --config "C:\Users\21402\Desktop\微信小程序开发\new_excel_import_config.local.json"
```

## 安装每天 12:30 自动任务

```powershell
cd "C:\Users\21402\Documents\省钱计划\merged"

powershell -ExecutionPolicy Bypass -File "scripts\install_new_excel_import_task.ps1"
```

电脑需要开机并联网。若 12:30 关机，开机后可以手动执行“正式导入”命令补跑。

## Excel 表头要求

发票号码查询城市至少要有：

- `发票号码`
- `奖项` 或 `中奖金额`

手机号片段查询城市至少要有：

- `姓名`、`中奖人姓名`、`会员名称`、`购买方名称`、`购方名称` 之一
- `手机号`、`手机号码`、`联系电话`、`联系方式`、`购方手机` 之一
- `奖项` 或 `中奖金额`

青岛这类只有脱敏手机号的城市，可以没有姓名列。

## .xls 说明

脚本支持 `.xlsx`。遇到 `.xls` 时会优先尝试本机 Excel 自动转换，再尝试读取 HTML 表格型 `.xls`。如果仍失败，把文件手动另存为 `.xlsx` 后再放入 `新获取名单` 即可。
