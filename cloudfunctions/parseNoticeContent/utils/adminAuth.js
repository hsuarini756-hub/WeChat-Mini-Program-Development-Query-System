// utils/adminAuth.js
// 第四板块：后台管理员鉴权
// 依据：开发指南第 721-730 行 后台侧云函数
// 机制：
//   1. admins 集合存 password_hash（PBKDF2）+ salt + role
//   2. adminLogin 校验后签发 24h 短期 token（HMAC-SHA256），写入 admin_sessions
//   3. 其余 admin* 云函数在入口验证 token

const crypto = require('crypto');

const PBKDF2_ITERATIONS = 100000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = 'sha256';

function pbkdf2Hash(password, salt) {
  return crypto.pbkdf2Sync(String(password), String(salt), PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST).toString('hex');
}

function newSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * 签发短期 token：HMAC-SHA256(secret, username + role + expiresAt)
 */
function signToken({ username, role, expiresAt }, secret) {
  const payload = `${username}|${role}|${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return Buffer.from(`${payload}|${sig}`).toString('base64url');
}

function verifyToken(token, secret) {
  if (!token || !secret) return null;
  let raw;
  try { raw = Buffer.from(String(token), 'base64url').toString('utf8'); } catch (e) { return null; }
  const parts = raw.split('|');
  if (parts.length !== 4) return null;
  const [username, role, expiresAt, sig] = parts;
  if (Number(expiresAt) < Date.now()) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${username}|${role}|${expiresAt}`).digest('hex');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return { username, role, expiresAt: Number(expiresAt) };
}

function getAdminTokenSecret() {
  const secret = process.env.ADMIN_TOKEN_SECRET;
  if (!secret || String(secret).length < 16) return '';
  return String(secret);
}

function verifyAdminToken(token) {
  const secret = getAdminTokenSecret();
  if (!secret) return null;
  return verifyToken(token, secret);
}

function getInternalTaskToken() {
  const token = process.env.INTERNAL_TASK_TOKEN;
  if (!token || String(token).length < 16) return '';
  return String(token);
}

function verifyTaskToken(token) {
  const expected = getInternalTaskToken();
  if (!expected || !token) return false;
  const a = Buffer.from(String(token));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const ROLE_LEVEL = Object.freeze({
  readonly: 0,
  operator: 1,
  reviewer: 2,
  data_admin: 3,
  super_admin: 4,
  super: 4
});

function hasRole(tokenInfo, minRole) {
  const current = ROLE_LEVEL[tokenInfo && tokenInfo.role] ?? -1;
  const required = ROLE_LEVEL[minRole] ?? 99;
  return current >= required;
}

function authorizeAdminOrTask(body, minRole = 'operator') {
  const tokenInfo = verifyAdminToken(body && body.admin_token);
  if (tokenInfo && hasRole(tokenInfo, minRole)) {
    return { kind: 'admin', username: tokenInfo.username, role: tokenInfo.role };
  }
  if (verifyTaskToken(body && body.task_token)) {
    return { kind: 'task' };
  }
  return null;
}

/**
 * 从 event 取 token
 */
function getToken(event) {
  if (!event) return '';
  if (event.body && typeof event.body === 'string') {
    try {
      const j = JSON.parse(event.body);
      return j.admin_token || '';
    } catch (e) { /* fallthrough */ }
  }
  return event.admin_token || '';
}

/**
 * 写管理员审计日志
 */
async function writeAudit(db, payload) {
  try {
    await db.collection('admin_audit_logs').add({ data: payload });
  } catch (e) { /* ignore */ }
}

module.exports = {
  pbkdf2Hash,
  newSalt,
  signToken,
  verifyToken,
  getAdminTokenSecret,
  verifyAdminToken,
  getInternalTaskToken,
  verifyTaskToken,
  authorizeAdminOrTask,
  hasRole,
  getToken,
  writeAudit
};
