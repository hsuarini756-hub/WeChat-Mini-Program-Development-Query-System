// db/initDB/index.js
// 一次性运行：部署后手动调用一次（HTTP 触发或控制台一键云测）
// 安全约束：必须 ADMIN_TOKEN 环境变量与传入参数 token 一致才执行
const cloudbase = require('@cloudbase/node-sdk');
const { initDatabase } = require('../init');

exports.main = async (event /*, context */) => {
  const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
  if (!ADMIN_TOKEN || event.token !== ADMIN_TOKEN) {
    return { ok: false, errcode: 'AUTH_FAILED', errmsg: 'missing or invalid admin token' };
  }

  const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
  const db = app.database();

  try {
    const result = await initDatabase(db);
    return { ok: true, errcode: 'OK', data: result };
  } catch (e) {
    return { ok: false, errcode: 'INTERNAL', errmsg: e.message || 'init failed' };
  }
};
