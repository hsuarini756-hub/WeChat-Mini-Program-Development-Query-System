// cloudfunctions/login/index.js
// 用户登录：基于 wx.login + cloud.callFunction 获取 openid
// 依据：开发指南第 707 行 login

const cloudbase = require('@cloudbase/node-sdk');
const { buildResponse, CODES } = require('./utils/errorCodes');
const { maskOpenid } = require('./utils/mask');
const { hashOpenid } = require('./utils/hash');
const { writeQueryLog } = require('./utils/logger');
const { getDB, getOpenid, getWXContext, rateLimit } = require('./utils/cloudbase');

exports.main = async (event, context) => {
  const t0 = Date.now();
  const ctx = getWXContext(event, context);
  // CloudBase 在云函数内可直接拿到 OPENID
  const openid = getOpenid(event, context);
  const appid  = (ctx && ctx.APPID)  || (event && event.appid)  || '';
  const unionid = (ctx && ctx.UNIONID) || (event && event.unionid) || '';

  if (!openid) {
    return buildResponse(CODES.AUTH_FAILED, null, 'no openid resolved');
  }
  if (!rateLimit({ key: `login:${openid}`, windowMs: 60000, max: 30 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  // 可选：把首次登录写入 user_sessions 集合
  try {
    const db = getDB();
    const _ = await db.collection('invoice_histories').where({ openid_hash: hashOpenid(openid) }).count();
    // 仅做存在性探测（不写入）；如需 sessions 可改为 add
  } catch (e) { /* ignore */ }

  await writeQueryLog(getDB(), {
    openid,
    action: 'login',
    input: { appid },
    output: { ok: true },
    errcode: 'OK',
    latencyMs: Date.now() - t0
  });

  return buildResponse(CODES.OK, {
    openid_masked: maskOpenid(openid),
    appid,
    has_unionid: Boolean(unionid)
  });
};

