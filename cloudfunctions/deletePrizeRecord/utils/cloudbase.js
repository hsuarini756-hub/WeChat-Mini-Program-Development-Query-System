// utils/cloudbase.js
// 第四板块：CloudBase 公共初始化 + 权限/限流/审计 辅助

const cloudbase = require('@cloudbase/node-sdk');

let _app = null;
function getApp() {
  if (_app) return _app;
  _app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
  return _app;
}

let _db = null;
function getDB() {
  if (_db) return _db;
  _db = wrapDatabase(getApp().database());
  return _db;
}

function wrapDatabase(db) {
  if (!db || db.__cloudbaseCompatWrapped || typeof db.collection !== 'function') return db;
  const rawCollection = db.collection.bind(db);
  db.collection = function wrappedCollection(name) {
    return wrapCollection(rawCollection(name));
  };
  Object.defineProperty(db, '__cloudbaseCompatWrapped', { value: true });
  return db;
}

function wrapCollection(collection) {
  if (!collection || collection.__cloudbaseCompatWrapped || typeof collection.add !== 'function') {
    return collection;
  }
  const rawAdd = collection.add.bind(collection);
  collection.add = function wrappedAdd(payload) {
    return rawAdd(normalizeAddPayload(payload));
  };
  Object.defineProperty(collection, '__cloudbaseCompatWrapped', { value: true });
  return collection;
}

function normalizeAddPayload(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    Object.prototype.hasOwnProperty.call(payload, 'data') &&
    Object.keys(payload).length === 1
  ) {
    return payload.data;
  }
  return payload;
}

function getWXContext(event, context) {
  let sdkInfo = {};
  try {
    sdkInfo = cloudbase.getCloudInfo ? (cloudbase.getCloudInfo(event) || {}) : {};
  } catch (e) {
    sdkInfo = {};
  }
  const contextInfo = (context && context.cloudInfo) || {};
  const eventInfo = (event && event.cloudInfo) || {};
  return { ...sdkInfo, ...eventInfo, ...contextInfo };
}

function getOpenid(event, context) {
  const info = getWXContext(event, context);
  return info.OPENID || '';
}

/**
 * 简易内存级限流（按 (action, openid) 在窗口内计数）
 * 注意：云函数实例可复用，但多实例不共享；此限流为单实例级。
 * 真正的分布式限流建议使用 Redis 或 CloudBase 数据库的原子操作。
 */
const _buckets = new Map();
function rateLimit({ key, windowMs = 60000, max = 30 }) {
  const now = Date.now();
  const arr = _buckets.get(key) || [];
  while (arr.length && arr[0] < now - windowMs) arr.shift();
  if (arr.length >= max) return false;
  arr.push(now);
  _buckets.set(key, arr);
  return true;
}

/**
 * 安全取 event.body，兼容 HTTP 触发与直接调用
 */
function parseEventBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

module.exports = {
  getApp,
  getDB,
  getWXContext,
  getOpenid,
  rateLimit,
  parseEventBody
};
