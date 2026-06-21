// cloudfunctions/adminUpdateRegionRule/index.js
// 依据：开发指南第 723 行 adminUpdateRegionRule
// 校验 token 后 upsert lottery_rules

const { buildResponse, CODES } = require('./utils/errorCodes');
const { verifyAdminToken, hasRole, writeAudit } = require('./utils/adminAuth');
const { normalizeRegionCode } = require('./utils/normalize');
const { getDB } = require('./utils/cloudbase');

const ALLOWED_STATUS = new Set(['active', 'inactive', 'monitoring', 'paused', 'manual_only']);
const ALLOWED_PERIOD_TYPE = new Set(['monthly', 'bimonthly', 'quarterly', 'half_year', 'yearly']);
const ALLOWED_DRAW_MODE = new Set(['instant', 'scheduled', 'hybrid']);

exports.main = async (event) => {
  const body = parseBody(event);
  const tokenInfo = verifyAdminToken(body.admin_token);
  if (!tokenInfo) return buildResponse(CODES.ADMIN_AUTH_FAILED, null);
  if (!hasRole(tokenInfo, 'data_admin')) return buildResponse(CODES.FORBIDDEN, null);

  const region_code = normalizeRegionCode(body.region_code || '');
  if (!region_code) return buildResponse(CODES.PARAM_INVALID, null, '缺少 region_code');
  if (body.program_status && !ALLOWED_STATUS.has(body.program_status)) return buildResponse(CODES.PARAM_INVALID, null, 'program_status 不合法');
  if (body.period_type && !ALLOWED_PERIOD_TYPE.has(body.period_type)) return buildResponse(CODES.PARAM_INVALID, null, 'period_type 不合法');
  if (body.draw_mode && !ALLOWED_DRAW_MODE.has(body.draw_mode)) return buildResponse(CODES.PARAM_INVALID, null, 'draw_mode 不合法');

  try {
    const db = getDB();
    const q = await db.collection('lottery_rules').where({ region_code }).limit(1).get();
    const existing = q.data && q.data[0] ? q.data[0] : {};
    const now = Date.now();
    const payload = {
      region_code,
      draw_mode: body.draw_mode || existing.draw_mode || 'scheduled',
      period_type: body.period_type || existing.period_type || '',
      require_invoice_amount_min: body.require_invoice_amount_min !== undefined ? Number(body.require_invoice_amount_min) : (existing.require_invoice_amount_min || 0),
      require_invoice_amount_max: body.require_invoice_amount_max !== undefined ? Number(body.require_invoice_amount_max) : (existing.require_invoice_amount_max || 0),
      require_categories: Array.isArray(body.require_categories) ? body.require_categories : (existing.require_categories || []),
      exclude_categories: Array.isArray(body.exclude_categories) ? body.exclude_categories : (existing.exclude_categories || []),
      draw_offset_days: body.draw_offset_days !== undefined ? Number(body.draw_offset_days) : (existing.draw_offset_days || 0),
      program_status: body.program_status || existing.program_status || 'monitoring',
      notes: body.notes !== undefined ? String(body.notes || '').slice(0, 500) : (existing.notes || ''),
      updated_by: tokenInfo.username,
      updated_at: now
    };

    let before = null, id, result;
    if (q.data && q.data[0]) {
      before = q.data[0];
      id = q.data[0]._id;
      await db.collection('lottery_rules').doc(id).update(payload);
      result = 'updated';
    } else {
      payload.created_at = now;
      const r = await db.collection('lottery_rules').add({ data: payload });
      id = r.id;
      result = 'created';
    }

    // 同步 regions.program_status
    if (body.program_status) {
      const rq = await db.collection('regions').where({ region_code }).limit(1).get();
      if (rq.data && rq.data[0]) {
        await db.collection('regions').doc(rq.data[0]._id).update({
          program_status: body.program_status,
          updated_at: now
        });
      }
    }

    await writeAudit(db, {
      admin_username: tokenInfo.username,
      action: 'adminUpdateRegionRule',
      target: `lottery_rules:${region_code}`,
      before, after: payload, result,
      created_at: now
    });

    return buildResponse(CODES.OK, { id, result });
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

