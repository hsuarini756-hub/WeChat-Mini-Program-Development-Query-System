# GitHub 上传清单

上传前请先确认仓库根目录为：

```text
C:\Users\21402\Documents\省钱计划\merged
```

## 1. 必须排除

不要提交以下内容：

- `.tmp_scheduled_import/`
- `node_modules/`
- `cloudfunctions/**/node_modules/`
- `project.private.config.json`
- `.env`
- `*.local.json`
- 本机 `new_excel_import_config.local.json`
- Excel 原始名单文件：`*.xls`、`*.xlsx`
- `.fail.txt`
- 飞书 webhook
- 云函数 token
- 加密密钥
- 云函数环境变量真实值
- `seeds/additional_winning_items.seed.json`
- `seeds/scheduled_result_shard_chunks/`
- `cloudfunctions/adminSeedDatabase/seeds/additional_winning_chunks/`
- `tools/pydeps/`

这些已经写入 `.gitignore`。

## 2. 建议上传

建议提交以下内容：

- `pages/`
- `utils/`
- `cloudfunctions/`
- `admin/`
- `common/`
- `config/`
- `db/`
- `docs/`
- `parsers/`
- `scripts/`
- `templates/`
- `tests/`
- `app.js`
- `app.json`
- `app.wxss`
- `project.config.json`
- `README.md`
- `.gitignore`

## 3. 提交前检查

在项目根目录运行：

```powershell
node --check pages\index\index.js
node --check cloudfunctions\subscribeDrawNotice\index.js
node --check cloudfunctions\sendDrawNotifications\index.js
node tests\project-smoke.test.js
node tests\security-smoke.test.js
```

如果要检查新增名单导入脚本：

```powershell
& "C:\Users\21402\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe" -m py_compile scripts\import_new_winning_excels.py
```

## 4. 上传命令示例

```powershell
cd "C:\Users\21402\Documents\省钱计划\merged"

git init
git add .
git status
git commit -m "Initial release of invoice award mini program"
git branch -M main
git remote add origin https://github.com/你的用户名/你的仓库名.git
git push -u origin main
```

## 5. GitHub 公开仓库提醒

如果仓库设为公开，请再次确认：

- 没有真实 webhook。
- 没有真实 `setup_token`。
- 没有真实 `INTERNAL_TASK_TOKEN`。
- 没有真实 `INVOICE_HASH_SECRET`。
- 没有真实 `SUBSCRIPTION_OPENID_SECRET`。
- 没有 Excel 原始名单。
- 没有用户查询记录或云数据库导出。

建议首次上传前先建私有仓库，确认无误后再决定是否公开。
