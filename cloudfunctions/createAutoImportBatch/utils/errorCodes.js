// utils/errorCodes.js
// 第四板块：统一错误码定义（用户侧、后台侧、自动化侧共用）
// 文档依据：有奖发票小程序开发指南.txt 第 868-882 行

/**
 * 错误码语义对照表
 *
 * ┌─────────────────────────┬───────────────────────────────────────────┐
 * │ 错误码                  │ 含义                                       │
 * ├─────────────────────────┼───────────────────────────────────────────┤
 * │ INVALID_INVOICE_FIELDS  │ 发票字段不完整                              │
 * │ REGION_NOT_FOUND        │ 未识别地区                                  │
 * │ RULE_NOT_FOUND          │ 地区规则不存在                              │
 * │ REGION_INACTIVE         │ 地区暂无活动                                │
 * │ REGION_MONITORING       │ 地区待确认                                  │
 * │ REGION_PAUSED           │ 地区活动暂停                                │
 * │ PERIOD_NOT_FOUND        │ 未找到开奖期次                              │
 * │ PERIOD_NOT_DRAWN        │ 尚未开奖                                    │
 * │ SOURCE_PENDING_REVIEW   │ 发现疑似新开奖公告，等待审核                  │
 * │ RESULT_DATA_MISSING     │ 开奖数据未导入                              │
 * │ MATCH_FOUND             │ 中奖                                        │
 * │ MATCH_NOT_FOUND         │ 未中奖                                      │
 * │ NEED_MANUAL_CONFIRM     │ 需要人工核对                                │
 * └─────────────────────────┴───────────────────────────────────────────┘
 *
 * 此外还包含一组系统级 / 业务级通用错误码：
 *   OK, PARAM_INVALID, AUTH_REQUIRED, AUTH_FAILED, FORBIDDEN,
 *   NOT_FOUND, CONFLICT, RATE_LIMIT, INTERNAL, UPSTREAM_ERROR,
 *   SOURCE_FETCH_FAILED, PARSE_FAILED, IMPORT_FAILED, REVIEW_REQUIRED,
 *   REGION_RULE_CONFLICT, ADMIN_AUTH_FAILED
 */

const CODES = Object.freeze({
  // 业务核心 13 个（来自开发指南第 8 节）
  OK:                       'OK',
  INVALID_INVOICE_FIELDS:   'INVALID_INVOICE_FIELDS',
  REGION_NOT_FOUND:         'REGION_NOT_FOUND',
  RULE_NOT_FOUND:           'RULE_NOT_FOUND',
  REGION_INACTIVE:          'REGION_INACTIVE',
  REGION_MONITORING:        'REGION_MONITORING',
  REGION_PAUSED:            'REGION_PAUSED',
  PERIOD_NOT_FOUND:         'PERIOD_NOT_FOUND',
  PERIOD_NOT_DRAWN:         'PERIOD_NOT_DRAWN',
  SOURCE_PENDING_REVIEW:    'SOURCE_PENDING_REVIEW',
  RESULT_DATA_MISSING:      'RESULT_DATA_MISSING',
  MATCH_FOUND:              'MATCH_FOUND',
  MATCH_NOT_FOUND:          'MATCH_NOT_FOUND',
  NEED_MANUAL_CONFIRM:      'NEED_MANUAL_CONFIRM',
  IDENTITY_FRAGMENT_REQUIRED:'IDENTITY_FRAGMENT_REQUIRED',
  IDENTITY_FRAGMENT_MISSING: 'IDENTITY_FRAGMENT_MISSING',
  IDENTITY_FRAGMENT_MISMATCH:'IDENTITY_FRAGMENT_MISMATCH',
  IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM: 'IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM',

  // 通用与扩展
  PARAM_INVALID:            'PARAM_INVALID',
  AUTH_REQUIRED:            'AUTH_REQUIRED',
  AUTH_FAILED:              'AUTH_FAILED',
  FORBIDDEN:                'FORBIDDEN',
  NOT_FOUND:                'NOT_FOUND',
  CONFLICT:                 'CONFLICT',
  RATE_LIMIT:               'RATE_LIMIT',
  INTERNAL:                 'INTERNAL',
  UPSTREAM_ERROR:           'UPSTREAM_ERROR',
  SOURCE_FETCH_FAILED:      'SOURCE_FETCH_FAILED',
  PARSE_FAILED:             'PARSE_FAILED',
  IMPORT_FAILED:            'IMPORT_FAILED',
  REVIEW_REQUIRED:          'REVIEW_REQUIRED',
  REGION_RULE_CONFLICT:     'REGION_RULE_CONFLICT',
  ADMIN_AUTH_FAILED:        'ADMIN_AUTH_FAILED'
});

// 错误码 → 面向用户的可展示文案（中文；用于小程序前端 toast / 弹窗）
const USER_MESSAGES = Object.freeze({
  OK:                       '操作成功',
  INVALID_INVOICE_FIELDS:   '发票信息不完整，请核对后再试',
  REGION_NOT_FOUND:         '未识别到有效地区，请手动选择',
  RULE_NOT_FOUND:           '该地区暂未配置有奖发票惠民活动规则',
  REGION_INACTIVE:          '该地区当前未开展有奖发票惠民活动',
  REGION_MONITORING:        '该地区规则正在复核中，暂不提供查询',
  REGION_PAUSED:            '该地区活动已暂停',
  PERIOD_NOT_FOUND:         '未找到对应的开奖期次',
  PERIOD_NOT_DRAWN:         '该期次尚未开奖，请开奖后再来查询',
  SOURCE_PENDING_REVIEW:    '已发现疑似开奖公告，正在人工审核中',
  RESULT_DATA_MISSING:      '开奖数据暂未导入，请稍后再试',
  MATCH_FOUND:              '🎉 恭喜中奖！',
  MATCH_NOT_FOUND:          '很遗憾，发票未中奖',
  NEED_MANUAL_CONFIRM:      '请到公开公告或当地税务渠道人工核对',
  IDENTITY_FRAGMENT_REQUIRED:'该地区需要手机号片段或姓名首字辅助核对',
  IDENTITY_FRAGMENT_MISSING: '当前未填写辅助核对信息，无法高置信度判断',
  IDENTITY_FRAGMENT_MISMATCH:'当前填写的辅助核对信息未匹配到已收录公告数据',
  IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM: '辅助核对信息疑似匹配，请继续核对公开公告',

  PARAM_INVALID:            '请求参数有误',
  AUTH_REQUIRED:            '请先登录',
  AUTH_FAILED:              '登录失败，请重试',
  FORBIDDEN:                '无权访问',
  NOT_FOUND:                '资源不存在',
  CONFLICT:                 '数据已存在或状态冲突',
  RATE_LIMIT:               '请求过于频繁，请稍后再试',
  INTERNAL:                 '服务暂不可用，请稍后再试',
  UPSTREAM_ERROR:           '上游服务异常',
  SOURCE_FETCH_FAILED:      '公开来源抓取失败',
  PARSE_FAILED:             '内容解析失败',
  IMPORT_FAILED:            '开奖数据导入失败',
  REVIEW_REQUIRED:          '需要人工审核',
  REGION_RULE_CONFLICT:     '地区规则存在冲突',
  ADMIN_AUTH_FAILED:        '管理员身份验证失败'
});

// HTTP 状态码映射（仅用于云函数返回；小程序前端通常只看 errcode）
const HTTP_STATUS = Object.freeze({
  OK:                       200,
  INVALID_INVOICE_FIELDS:   400,
  REGION_NOT_FOUND:         404,
  RULE_NOT_FOUND:           404,
  REGION_INACTIVE:          409,
  REGION_MONITORING:        409,
  REGION_PAUSED:            409,
  PERIOD_NOT_FOUND:         404,
  PERIOD_NOT_DRAWN:         409,
  SOURCE_PENDING_REVIEW:    202,
  RESULT_DATA_MISSING:      503,
  MATCH_FOUND:              200,
  MATCH_NOT_FOUND:          200,
  NEED_MANUAL_CONFIRM:      202,
  IDENTITY_FRAGMENT_REQUIRED:202,
  IDENTITY_FRAGMENT_MISSING: 202,
  IDENTITY_FRAGMENT_MISMATCH:202,
  IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM: 202,

  PARAM_INVALID:            400,
  AUTH_REQUIRED:            401,
  AUTH_FAILED:              401,
  FORBIDDEN:                403,
  NOT_FOUND:                404,
  CONFLICT:                 409,
  RATE_LIMIT:               429,
  INTERNAL:                 500,
  UPSTREAM_ERROR:           502,
  SOURCE_FETCH_FAILED:      502,
  PARSE_FAILED:             422,
  IMPORT_FAILED:            500,
  REVIEW_REQUIRED:          202,
  REGION_RULE_CONFLICT:     409,
  ADMIN_AUTH_FAILED:        401
});

// 是否表示"中奖"的命中（用于 queryLottery 业务流程判断）
function isWinCode(code) {
  return code === CODES.MATCH_FOUND;
}

// 是否为"待人工/待审核"类（提示而非失败）
function isPendingCode(code) {
  return code === CODES.SOURCE_PENDING_REVIEW
      || code === CODES.NEED_MANUAL_CONFIRM
      || code === CODES.IDENTITY_FRAGMENT_REQUIRED
      || code === CODES.IDENTITY_FRAGMENT_MISSING
      || code === CODES.IDENTITY_FRAGMENT_MISMATCH
      || code === CODES.IDENTITY_FRAGMENT_MATCHED_NEED_CONFIRM
      || code === CODES.REVIEW_REQUIRED;
}

/**
 * 构造统一响应
 * @param {string} code   - 错误码（见 CODES）
 * @param {object} data   - 业务数据（可选）
 * @param {string} msg    - 自定义提示（可选，默认查表）
 */
function buildResponse(code, data, msg) {
  const errcode = code || CODES.OK;
  return {
    errcode,
    errmsg: msg || USER_MESSAGES[errcode] || '未知错误',
    data: data === undefined ? null : data,
    timestamp: Date.now()
  };
}

module.exports = {
  CODES,
  USER_MESSAGES,
  HTTP_STATUS,
  isWinCode,
  isPendingCode,
  buildResponse
};
