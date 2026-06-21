# 开奖数据导入模板 — 第二板块

> 来源：依据 collections.md 第 5 节 lottery_results 字段定义
> 用途：管理员或后台脚本批量上传中奖名单、批量回填历史期次
> 模板双轨：CSV（Excel 友好）+ JSON（机器友好）

## 1. 模板总览

| 文件 | 用途 |
|---|---|
| `lottery_results.template.csv` | Excel/手工填写，单次期次，单地区 |
| `lottery_results.template.json` | 脚本/批量导入，多期次跨地区 |
| `lottery_periods.template.csv` | 期次元数据单条 |
| `lottery_periods.template.json` | 期次元数据批量 |
| `lottery_rule_update.template.json` | 单地区规则增量更新 |

## 2. 字段约束（强制）

| 字段 | 类型 | 格式 | 校验 |
|---|---|---|---|
| `region_code` | string | 6 位 | 必须存在于 `regions.region_code` |
| `period` | string | 与 `lottery_periods.period` 一致 | 必须存在对应 `lottery_periods` |
| `invoice_code_hash` | string | 64 位 hex | SHA-256 of 发票代码明文 |
| `invoice_number_hash` | string | 64 位 hex | SHA-256 of 发票号码明文 |
| `invoice_number_masked` | string | `****1234` 形式 | 不允许明文 |
| `invoice_date` | date | `YYYY-MM-DD` | 不允许未来日期 |
| `invoice_amount` | decimal | 2 位小数 | ≥ 0 |
| `prize_level` | string | 1..10 字 | 允许中文 |
| `prize_amount` | decimal | 2 位小数 | ≥ 0 |
| `claim_deadline` | date | `YYYY-MM-DD` | ≥ `invoice_date` |
| `source_url` | string(url) | https | 必填，可访问 |
| `source_snapshot_url` | string(url) | https | 推荐填写（永久快照） |
| `import_batch_id` | string | UUIDv4 | 唯一，关联批次 |
| `confidence` | decimal | 0..1 | 手工导入固定 1.0 |
| `review_status` | enum | `pending`/`approved`/`rejected`/`needs_recheck` | 默认 `pending` |

## 3. CSV 模板

### 3.1 头部（字段顺序固定）

```
region_code,period,invoice_code_hash,invoice_number_hash,invoice_number_masked,invoice_date,invoice_amount,prize_level,prize_amount,claim_deadline,source_url,source_snapshot_url,import_batch_id,confidence,review_status
```

### 3.2 示例（深圳 2026-01）

```csv
440300,2026-01,8f2c5e4b0d8a3b2c1f9e6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c,3a7b9c1d5e8f2a4b6c9d0e3f5a7b9c2d4e6f8a0b3c5d7e9f1a4b6c8d0e3f5a7,****1234,2026-01-15,328.50,二等奖,5000.00,2026-04-30,https://shenzhen.chinatax.gov.cn/notice/2026-01.html,https://oss.example.com/snapshots/440300-2026-01.html,5f4dcc3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f,0.95,pending
440300,2026-01,9d1f7e8c2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b2c4d6e8f0a2b4c6d,2c4e6f8a0b2c4d6e8f0a2b4c6d8e0f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f,****5678,2026-01-22,89.00,五等奖,100.00,2026-04-30,https://shenzhen.chinatax.gov.cn/notice/2026-01.html,https://oss.example.com/snapshots/440300-2026-01.html,5f4dcc3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f,0.95,pending
```

### 3.3 Excel 注意事项

- **必须 UTF-8-BOM 编码**保存，否则中文乱码
- 金额字段 Excel 默认会去掉末尾 0，建议在表头右击"设置单元格格式"→"文本"
- Hash 字段不要让 Excel 当成科学计数法 → 单元格格式选"文本"
- 一次性导入建议 ≤ 5000 行；超过请分批次

## 4. JSON 模板

### 4.1 单期次（最常用）

```json
{
  "period": {
    "_id": "period_440300_2026-01",
    "region_code": "440300",
    "period": "2026-01",
    "period_name": "2026 年第 1 期",
    "start_date": "2026-01-01",
    "end_date": "2026-01-31",
    "draw_date": "2026-02-15",
    "claim_deadline": "2026-04-30",
    "status": "imported",
    "source_url": "https://shenzhen.chinatax.gov.cn/notice/2026-01.html",
    "source_snapshot_url": "https://oss.example.com/snapshots/440300-2026-01.html",
    "source_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "result_count": 2,
    "import_batch_id": "5f4dcc3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f",
    "created_by": "admin:ovWx1aBcDeFgHiJk",
    "reviewed_by": null
  },
  "results": [
    {
      "region_code": "440300",
      "period": "2026-01",
      "invoice_code_hash": "8f2c5e4b0d8a3b2c1f9e6d7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c",
      "invoice_number_hash": "3a7b9c1d5e8f2a4b6c9d0e3f5a7b9c2d4e6f8a0b3c5d7e9f1a4b6c8d0e3f5a7",
      "invoice_number_masked": "****1234",
      "invoice_date": "2026-01-15",
      "invoice_amount": 328.50,
      "prize_level": "二等奖",
      "prize_amount": 5000.00,
      "claim_deadline": "2026-04-30",
      "source_url": "https://shenzhen.chinatax.gov.cn/notice/2026-01.html",
      "source_snapshot_url": "https://oss.example.com/snapshots/440300-2026-01.html",
      "import_batch_id": "5f4dcc3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f",
      "confidence": 0.95,
      "review_status": "pending"
    }
  ]
}
```

### 4.2 批量导入（多个期次）

```json
{
  "import_batch_id": "5f4dcc3b-1a2b-4c5d-8e9f-0a1b2c3d4e5f",
  "operator": "admin:ovWx1aBcDeFgHiJk",
  "imported_at": "2026-06-18T02:35:00+08:00",
  "periods": [
    { "_id": "period_440300_2026-01", "...": "..." },
    { "_id": "period_440100_2026-01", "...": "..." }
  ],
  "results": [
    { "...": "..." },
    { "...": "..." }
  ]
}
```

## 5. 规则增量更新（单地区）

### 5.1 JSON 模板

```json
{
  "_id": "rule_440300",
  "region_code": "440300",
  "patch": {
    "program_status": "active",
    "program_name": "2026 年深圳市有奖发票活动",
    "official_source_name": "国家税务总局深圳市税务局",
    "official_source_url": "https://shenzhen.chinatax.gov.cn",
    "official_notice_url": "https://shenzhen.chinatax.gov.cn/notice/2026.html",
    "invoice_types": ["增值税电子普通发票", "全电发票"],
    "eligible_industries": ["餐饮", "零售", "住宿"],
    "excluded_industries": ["金融保险", "房地产销售"],
    "min_amount": 50.00,
    "max_amount": 10000.00,
    "draw_cycle": "monthly",
    "draw_day_rule": "次月 15 日",
    "period_rule": "YYYY-MM",
    "claim_deadline_days": 60,
    "claim_method": "线上兑奖（深圳税务公众号）或线下办税服务厅",
    "claim_materials": ["中奖发票电子原件", "身份证正反面", "银行卡"],
    "need_original_invoice": true,
    "need_identity": true,
    "tax_withholding_note": "中奖金额超过 800 元的，平台代扣个人所得税",
    "rule_summary": "深圳市消费者索取符合条件的发票，即可参与每月摇奖",
    "admin_note": "已与深圳税务局公告核实",
    "last_verified_at": "2026-06-18T02:35:00+08:00",
    "data_source_type": "mixed",
    "auto_update_enabled": true
  },
  "change_reason": "完成人工复核，切换为 active"
}
```

### 5.2 增量更新字段说明

- `patch` 中的字段会被 `$set` 到原文档
- 未在 `patch` 中出现的字段保留原值
- 若需要清空字段，传递 `null` 或空字符串
- `change_reason` 必填，会写入变更日志

## 6. 导入流程

```
┌─────────────┐     ┌──────────────┐     ┌─────────────┐
│  准备模板   │ ──► │  SHA-256 加密 │ ──► │  后台管理   │
│  (CSV/JSON) │     │  发票代码号   │     │  上传校验   │
└─────────────┘     └──────────────┘     └──────┬──────┘
                                                │
                                ┌───────────────┼──────────────┐
                                ▼               ▼              ▼
                          ┌──────────┐    ┌──────────┐   ┌──────────┐
                          │ pending  │    │ approved │   │ rejected │
                          │ 人工审核 │    │ 已发布   │   │ 驳回     │
                          └──────────┘    └──────────┘   └──────────┘
```

### 6.1 校验步骤

1. **字段完整性**——必填字段为空 → 拒收整批
2. **region_code 存在性**——查 regions 集合
3. **period 存在性**——查 lottery_periods 集合，不存在则同时创建期次（status=pending）
4. **hash 格式**——正则 `^[a-f0-9]{64}$`
5. **去重检查**——同 `(region_code, period, invoice_code_hash, invoice_number_hash)` 在 approved 状态已存在 → 跳过
6. **日期合理性**——发票日期不在期次区间 → 警告但允许（防止人工修正）

### 6.2 失败处理

- 整批回滚 + 返回错误清单
- 错误清单包含 `行号 / 字段 / 错误类型 / 原始值`
- 不允许"部分成功"——避免数据歧义

## 7. 示例文件

仓库内 `templates/` 目录包含：

- `templates/lottery_results.template.csv` — Excel 头部
- `templates/lottery_results.template.json` — 单期次 JSON 示例
- `templates/lottery_results.batch.template.json` — 批量 JSON 示例
- `templates/lottery_periods.template.csv` — 期次头部
- `templates/lottery_periods.template.json` — 期次示例
- `templates/lottery_rule_update.template.json` — 规则增量更新示例

## 8. 安全与合规

- ⚠️ **绝不接受明文发票号码或发票代码**——所有上传必须先经过 SHA-256 加密
- ⚠️ **导入前确认 `source_url` 可访问**——避免引用死链
- ⚠️ **批量超过 1 万行**——必须分批，且单批间隔 ≥ 10 秒
- ⚠️ **删除操作**——禁止；如需下架请改为 `review_status=rejected`

## 9. 验收清单

- [ ] 必填字段非空
- [ ] region_code 已存在于 regions 集合
- [ ] period 已存在或自动创建
- [ ] hash 字段 64 位 hex
- [ ] 日期格式 `YYYY-MM-DD`
- [ ] 金额保留 2 位小数
- [ ] prize_amount ≥ 0
- [ ] claim_deadline ≥ invoice_date
- [ ] 同一命中在 approved 状态唯一
- [ ] review_status 仅取合法枚举
- [ ] change_reason 字段填写（仅规则更新）