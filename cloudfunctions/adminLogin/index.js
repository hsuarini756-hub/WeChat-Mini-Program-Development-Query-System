// cloudfunctions/adminLogin/index.js
// 依据：开发指南第 722 行 adminLogin
// 流程：username + password → 查 admins → pbkdf2 比对 → 签发 24h token → 写 admin_sessions 与 admin_audit_logs

const { buildResponse, CODES } = require('./utils/errorCodes');
const { pbkdf2Hash, signToken, getAdminTokenSecret, writeAudit } = require('./utils/adminAuth');
const { getDB, rateLimit } = require('./utils/cloudbase');

const TOKEN_TTL_MS = 24 * 3600 * 1000;

exports.main = async (event) => {
  const body = parseBody(event);
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const ip = (event && (event.ip || event.clientIP)) || '';
  const ua = (event && event.ua) || '';

  if (!username || !password) return buildResponse(CODES.PARAM_INVALID, null);
  const tokenSecret = getAdminTokenSecret();
  if (!tokenSecret) return buildResponse(CODES.INTERNAL, null, '后台密钥未配置');

  const lockKey = `adminLogin:${username}`;
  if (!rateLimit({ key: lockKey, windowMs: 60_000, max: 5 })) {
    return buildResponse(CODES.RATE_LIMIT, null);
  }

  try {
    const db = getDB();
    const r = await db.collection('admins').where({ username }).limit(1).get();
    const admin = r.data && r.data[0];
    if (!admin || admin.disabled) {
      await writeAudit(db, { admin_username: username, action: 'login', target: 'self', ip, ua, created_at: Date.now(), result: 'not_found_or_disabled' });
      return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
    }
    const candidate = pbkdf2Hash(password, admin.salt);
    if (candidate !== admin.password_hash) {
      await writeAudit(db, { admin_username: username, action: 'login', target: 'self', ip, ua, created_at: Date.now(), result: 'bad_password' });
      return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
    }

    const expiresAt = Date.now() + TOKEN_TTL_MS;
    const token = signToken({ username, role: admin.role, expiresAt }, tokenSecret);

    await db.collection('admins').doc(admin._id).update({ last_login_at: Date.now() });
    await writeAudit(db, { admin_username: username, action: 'login', target: 'self', ip, ua, created_at: Date.now(), result: 'ok' });

    return buildResponse(CODES.OK, {
      username,
      role: admin.role,
      token,
      expires_at: expiresAt
    });
  } catch (e) {
    return buildResponse(CODES.INTERNAL, null, e.message);
  }
};

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

