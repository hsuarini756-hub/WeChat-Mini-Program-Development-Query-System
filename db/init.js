// db/init.js
// 第四板块：云数据库集合初始化脚本
// 依据：开发指南第 885-898 行 数据库索引建议
//
// 用法（在 CloudBase 云开发后台"云函数 → 部署"或本地调试）：
//   1. 安装 cloudbase/node-sdk：`npm install @cloudbase/node-sdk`
//   2. 在云函数 initDB 中 require 此脚本并执行 createCollections + createIndexes
//   3. 该 initDB 云函数仅限运营手动触发一次；不要放入常规业务云函数

const COLLECTIONS = [
  // 1. 地区表
  {
    name: 'regions',
    schema: {
      region_code:        'string',  // 6 位行政区划代码，唯一索引
      region_name:        'string',
      region_short:       'string',  // 简称
      program_status:     'string',  // active | inactive | monitoring | paused | manual_only
      enabled:            'bool',    // 用户侧是否可见
      order:              'number',
      created_at:         'number',
      updated_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_region_code',  Key: [{ Name: 'region_code', Direction: 'ASC' }], Unique: true },
      { IndexName: 'idx_enabled',      Key: [{ Name: 'enabled', Direction: 'ASC' }] }
    ]
  },

  // 2. 地区抽奖规则
  {
    name: 'lottery_rules',
    schema: {
      region_code:        'string',  // 6 位
      draw_mode:          'string',  // instant | scheduled | hybrid
      period_type:        'string',  // monthly | bimonthly | quarterly | half_year | yearly
      require_invoice_amount_min: 'number',
      require_invoice_amount_max: 'number',
      require_categories:  'array',
      exclude_categories: 'array',
      draw_offset_days:   'number',  // 开票日 → 开奖日 间隔天数
      program_status:     'string',
      notes:              'string',
      updated_by:         'string',
      created_at:         'number',
      updated_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_rule_region', Key: [{ Name: 'region_code', Direction: 'ASC' }], Unique: true }
    ]
  },

  // 3. 开奖期次
  {
    name: 'lottery_periods',
    schema: {
      region_code:        'string',
      period:             'string',  // 例 "2024-1" / "2024-S1"
      period_name:        'string',
      period_year:        'number',
      period_index:       'number',  // 可空
      period_half:        'string',  // 可空
      draw_date:          'string',  // YYYY-MM-DD
      invoice_date_from:  'string',
      invoice_date_to:    'string',
      status:             'string',  // pending | drawn | data_missing
      drawn_at:           'number',
      created_at:         'number',
      updated_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_period_region_period', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'period', Direction: 'ASC' }
      ], Unique: true },
      { IndexName: 'idx_period_status', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'status', Direction: 'ASC' }
      ] }
    ]
  },

  // 4. 开奖结果（核心查询表）
  {
    name: 'lottery_results',
    schema: {
      region_code:        'string',
      period:             'string',
      invoice_code_hash:  'string',
      invoice_number_hash:'string',
      invoice_date:       'string',
      invoice_amount:     'number',
      prize_level:        'string',  // 一等奖 / 二等奖 / ...
      prize_amount:       'number',
      is_full_match:      'bool',    // 完整 6 字段匹配 vs 部分
      match_fields:       'array',   // 记录命中字段集合
      published_source:   'string',  // 公告 ID 或批次 ID
      import_batch_id:     'string',
      review_status:      'string',  // approved | verified | imported
      identity_fragment_hash: 'string',
      identity_match_required: 'bool',
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_result_region_period', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'period', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_result_invoice_number_hash', Key: [
        { Name: 'invoice_number_hash', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_result_combo', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'invoice_number_hash', Direction: 'ASC' }
      ] }
    ]
  },

  // 5. 用户发票历史
  {
    name: 'invoice_histories',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      invoice_code_hash:  'string',
      invoice_number_hash:'string',
      invoice_number_masked: 'string', // 仅展示用，存脱敏后
      check_code_hash:    'string',
      invoice_date:       'string',
      invoice_amount:     'number',
      region_code:        'string',
      region_name:        'string',
      period:             'string',
      identity_fragment_hash: 'string',
      identity_fragment_hash_version: 'string',
      identity_fragment_provided: 'bool',
      identity_fragment_deleted: 'bool',
      last_query_errcode: 'string',
      last_won:           'bool',
      tags:               'array',
      note:               'string',
      created_at:         'number',
      updated_at:         'number',
      deleted:            'bool'   // 软删
    },
    indexes: [
      { IndexName: 'idx_history_openid_created', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] },
      { IndexName: 'idx_history_openid_deleted', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'deleted', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_history_match_pending', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'period', Direction: 'ASC' },
        { Name: 'invoice_number_hash', Direction: 'ASC' }
      ] }
    ]
  },

  // 6. 查询日志
  {
    name: 'query_logs',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      action:             'string',
      input_summary:      'object',
      output_summary:     'object',
      errcode:            'string',
      latency_ms:         'number',
      ip:                 'string',
      ua:                 'string',
      created_at:         'number',
      created_date:       'string'
    },
    indexes: [
      { IndexName: 'idx_log_openid_created', Key: [
        { Name: 'openid_masked', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] },
      { IndexName: 'idx_log_action_date', Key: [
        { Name: 'action', Direction: 'ASC' },
        { Name: 'created_date', Direction: 'ASC' }
      ] }
    ]
  },

  // 7. 广告事件
  {
    name: 'ad_events',
    schema: {
      openid_masked:      'string',
      position:           'string',  // banner / interstitial / reward_video
      ad_unit_id:         'string',
      event:              'string',  // impression / click / reward
      reward_granted:     'bool',
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_ad_position_created', Key: [
        { Name: 'position', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] }
    ]
  },

  // 8. 公开来源配置
  {
    name: 'official_sources',
    schema: {
      region_code:        'string',
      source_name:        'string',
      source_type:        'string',  // web_page / rss / sitemap / attachment_index / manual_upload
      url:                'string',
      parser_module:      'string',
      check_frequency:    'string',
      keywords:           'array',
      exclude_keywords:   'array',
      enabled:            'bool',
      verify_status:      'string',  // pending | verified | rejected | unstable | captcha_required | login_required
      source_priority:    'number',
      health_status:      'string',  // ok / warning / down / unknown
      last_check_at:      'number',
      last_success_at:    'number',
      deleted:            'bool',
      deleted_at:         'number',
      created_at:         'number',
      updated_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_source_region_enabled', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'enabled', Direction: 'ASC' }
      ] }
    ]
  },

  // 9. 数据源快照（用于去重）
  {
    name: 'source_snapshots',
    schema: {
      source_hash:        'string',  // 唯一
      region_code:        'string',
      url:                'string',
      title:              'string',
      body_excerpt:       'string',
      attachment_urls:    'array',
      detected_notice_type:'string', // 滚动 / 开奖 / 规则修订 / 通知
      confidence:         'number',  // 0~1
      parser_version:     'string',
      raw_payload_path:   'string',  // 云存储路径
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_snapshot_hash', Key: [{ Name: 'source_hash', Direction: 'ASC' }], Unique: true },
      { IndexName: 'idx_snapshot_region_created', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] }
    ]
  },

  // 10. 自动导入批次
  {
    name: 'auto_import_batches',
    schema: {
      region_code:        'string',
      period:             'string',
      status:             'string',  // pending_review | approved | rejected | imported | failed
      source_snapshot_id: 'string',
      candidate_count:    'number',
      imported_count:     'number',
      rejected_count:     'number',
      reviewer:           'string',
      reviewed_at:        'number',
      auto_score:         'number',  // 自动置信度
      notes:              'string',
      created_at:         'number',
      updated_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_batch_region_status', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'status', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_batch_created', Key: [{ Name: 'created_at', Direction: 'DESC' }] }
    ]
  },

  // 11. 用户反馈
  {
    name: 'feedbacks',
    schema: {
      openid_masked:      'string',
      type:               'string',  // bug / suggestion / complaint
      content:            'string',
      contact:            'string',
      status:             'string',  // new / processing / resolved
      created_at:         'number'
    }
  },

  // 12. 订阅（开奖通知）
  {
    name: 'subscriptions',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      openid_cipher:      'string',
      region_code:        'string',
      region_name:        'string',
      period:             'string',
      period_name:        'string',
      draw_date:          'string',
      template_id:        'string',
      enabled:            'bool',
      last_send_at:       'number',
      last_period_sent:   'string',
      send_status:        'string',
      updated_at:         'number',
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_sub_region_enabled', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'enabled', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_sub_user_region', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'period', Direction: 'ASC' }
      ] }
    ]
  },

  // 13. 后台管理员账号（仅 super_admin 集合权限）
  {
    name: 'admins',
    schema: {
      username:           'string',
      password_hash:      'string',
      salt:               'string',
      role:               'string',  // super | operator | reviewer
      last_login_at:      'number',
      created_at:         'number',
      disabled:           'bool'
    },
    indexes: [
      { IndexName: 'idx_admin_username', Key: [{ Name: 'username', Direction: 'ASC' }], Unique: true }
    ]
  },

  // 14. 操作审计日志（后台侧）
  {
    name: 'admin_audit_logs',
    schema: {
      admin_username:     'string',
      action:             'string',
      target:             'string',
      before:             'object',
      after:              'object',
      ip:                 'string',
      ua:                 'string',
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_audit_admin_created', Key: [
        { Name: 'admin_username', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] }
    ]
  },

  // 15. 用户中奖金额记录
  {
    name: 'user_prize_records',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      region_code:        'string',
      region_name:        'string',
      period:             'string',
      invoice_number_hash:'string',
      invoice_number_masked: 'string',
      prize_level:        'string',
      prize_amount:       'number',
      prize_date:         'string',
      source_type:        'string',
      source_result_id:   'string',
      note:               'string',
      deleted:            'bool',
      created_at:         'number',
      updated_at:         'number',
      deleted_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_user_prize_openid_date', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'prize_date', Direction: 'DESC' }
      ] },
      { IndexName: 'idx_user_prize_region', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'region_code', Direction: 'ASC' }
      ] }
    ]
  },

  // 16. 用户花销/中奖/利润台账
  {
    name: 'profit_ledger_records',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      record_date:        'string',
      expense_amount:     'number',
      prize_amount:       'number',
      profit_amount:      'number',
      ticket_count:       'number',
      region_code:        'string',
      region_name:        'string',
      note:               'string',
      deleted:            'bool',
      created_at:         'number',
      updated_at:         'number',
      deleted_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_profit_openid_date', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'record_date', Direction: 'DESC' }
      ] }
    ]
  },

  // 17. 用户中奖提醒队列
  {
    name: 'user_hit_notifications',
    schema: {
      openid_hash:        'string',
      openid_masked:      'string',
      region_code:        'string',
      period:             'string',
      invoice_number_masked: 'string',
      invoice_number_hash:'string',
      prize_level:        'string',
      prize_amount:       'number',
      sent:               'bool',
      created_at:         'number',
      sent_at:            'number'
    },
    indexes: [
      { IndexName: 'idx_hit_notice_send', Key: [
        { Name: 'region_code', Direction: 'ASC' },
        { Name: 'period', Direction: 'ASC' },
        { Name: 'sent', Direction: 'ASC' }
      ] },
      { IndexName: 'idx_hit_notice_openid', Key: [
        { Name: 'openid_hash', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] }
    ]
  },

  // 18. 自动任务运行日志
  {
    name: 'auto_run_logs',
    schema: {
      function:           'string',
      status:             'string',
      region_code:        'string',
      source_id:          'string',
      batch_id:           'string',
      stats:              'object',
      error:              'string',
      created_at:         'number'
    },
    indexes: [
      { IndexName: 'idx_auto_run_created', Key: [
        { Name: 'created_at', Direction: 'DESC' }
      ] },
      { IndexName: 'idx_auto_run_fn_status', Key: [
        { Name: 'function', Direction: 'ASC' },
        { Name: 'status', Direction: 'ASC' },
        { Name: 'created_at', Direction: 'DESC' }
      ] }
    ]
  }
];

async function createCollections(db) {
  const existing = (await db.listCollections().get()).data || [];
  const existingNames = new Set(existing.map(c => c.collectionName));
  const out = [];
  for (const col of COLLECTIONS) {
    if (existingNames.has(col.name)) {
      out.push({ name: col.name, status: 'exists' });
      continue;
    }
    await db.createCollection(col.name);
    out.push({ name: col.name, status: 'created' });
  }
  return out;
}

async function createIndexes(db) {
  const out = [];
  for (const col of COLLECTIONS) {
    for (const idx of (col.indexes || [])) {
      try {
        await db.collection(col.name).createIndex({
          IndexName: idx.IndexName,
          MgoKeySchema: {
            MgoIndexKeys: idx.Key.map(k => ({
              Name: k.Name,
              Direction: k.Direction
            })),
            MgoIsUnique: !!idx.Unique
          }
        });
        out.push({ collection: col.name, index: idx.IndexName, status: 'created' });
      } catch (e) {
        if (/already exists|duplicate/i.test(String(e && e.message))) {
          out.push({ collection: col.name, index: idx.IndexName, status: 'exists' });
        } else {
          out.push({ collection: col.name, index: idx.IndexName, status: 'error', error: e.message });
        }
      }
    }
  }
  return out;
}

async function initDatabase(db) {
  const collections = await createCollections(db);
  const indexes = await createIndexes(db);
  return { collections, indexes };
}

module.exports = {
  COLLECTIONS,
  createCollections,
  createIndexes,
  initDatabase
};
