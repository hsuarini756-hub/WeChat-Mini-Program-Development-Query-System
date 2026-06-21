const cloudbase = require('@cloudbase/node-sdk');
const crypto = require('crypto');
const http = require('http');
const https = require('https');
const schedule = require('./manual_collection_schedule.json');

const DAY_MS = 24 * 60 * 60 * 1000;

exports.main = async (event = {}) => {
  const body = parseBody(event);
  const webhook = body.webhook || process.env.FEISHU_WEBHOOK_URL || '';
  const secret = body.secret || process.env.FEISHU_BOT_SECRET || '';
  const dryRun = Boolean(body.dry_run);
  const today = body.date || chinaDateString();
  const lookaheadDays = numberOrDefault(body.lookahead_days, schedule.default_lookahead_days || 2);
  const overdueDays = numberOrDefault(body.overdue_days, schedule.default_overdue_days || 5);

  const reminders = collectDueTasks(today, lookaheadDays, overdueDays);
  const payload = buildFeishuPayload(today, reminders);
  const result = {
    date: today,
    total: reminders.length,
    due: reminders.filter(item => item.status === 'today').length,
    upcoming: reminders.filter(item => item.status === 'upcoming').length,
    overdue: reminders.filter(item => item.status === 'overdue').length,
    dry_run: dryRun
  };

  if (dryRun || reminders.length === 0) {
    return ok({ ...result, payload });
  }

  if (!webhook) {
    return fail('FEISHU_WEBHOOK_URL is required', result);
  }

  const alreadySent = await wasSentToday(today);
  if (alreadySent && !body.force) {
    return ok({ ...result, skipped: true, reason: 'already_sent_today' });
  }

  await postFeishu(webhook, secret, payload);
  await markSent(today, reminders);
  return ok({ ...result, sent: true });
};

function collectDueTasks(today, lookaheadDays, overdueDays) {
  const todayTime = parseDate(today).getTime();
  const reminders = [];
  for (const task of schedule.tasks || []) {
    for (const date of task.watch_dates || []) {
      const diffDays = Math.round((parseDate(date).getTime() - todayTime) / DAY_MS);
      if (diffDays > lookaheadDays || diffDays < -overdueDays) continue;
      reminders.push({
        city: task.city,
        priority: task.priority,
        access_type: task.access_type,
        source: task.source,
        method: task.method,
        note: task.note,
        watch_date: date,
        diff_days: diffDays,
        status: diffDays < 0 ? 'overdue' : (diffDays === 0 ? 'today' : 'upcoming')
      });
    }
  }
  return reminders.sort((a, b) => {
    const priorityRank = { P0: 0, P1: 1, P2: 2, P3: 3 };
    return (priorityRank[a.priority] - priorityRank[b.priority])
      || (a.diff_days - b.diff_days)
      || a.city.localeCompare(b.city, 'zh-CN');
  });
}

function buildFeishuPayload(today, reminders) {
  if (!reminders.length) {
    return {
      msg_type: 'text',
      content: { text: `【有奖发票采集提醒】${today}\n今天没有进入提醒窗口的城市。` }
    };
  }

  const lines = [
    `【有奖发票采集提醒】${today}`,
    `今日需关注 ${reminders.length} 项：到期 ${reminders.filter(x => x.status === 'today').length}，临近 ${reminders.filter(x => x.status === 'upcoming').length}，逾期 ${reminders.filter(x => x.status === 'overdue').length}`,
    ''
  ];
  reminders.slice(0, 30).forEach((item, index) => {
    const tag = item.status === 'overdue'
      ? `逾期${Math.abs(item.diff_days)}天`
      : (item.status === 'today' ? '今天' : `${item.diff_days}天后`);
    lines.push(`${index + 1}. [${item.priority}/${tag}] ${item.city} ${item.watch_date}`);
    lines.push(`   来源：${item.source}`);
    lines.push(`   动作：${item.method}`);
    if (item.note) lines.push(`   备注：${item.note}`);
  });
  if (reminders.length > 30) {
    lines.push('');
    lines.push(`还有 ${reminders.length - 30} 项未展示，请查看排期表。`);
  }
  lines.push('');
  lines.push('完成后：下载/截图 -> 转表格 -> 导入小程序 -> 简单抽查查询命中。');

  return {
    msg_type: 'text',
    content: { text: lines.join('\n') }
  };
}

async function wasSentToday(date) {
  try {
    const db = getDB();
    const res = await db.collection('manual_collection_reminder_logs')
      .where({ date, channel: 'feishu' })
      .limit(1)
      .get();
    return Boolean(res.data && res.data.length);
  } catch (e) {
    return false;
  }
}

async function markSent(date, reminders) {
  try {
    const db = getDB();
    await db.collection('manual_collection_reminder_logs').add({
      data: {
        date,
        channel: 'feishu',
        count: reminders.length,
        cities: [...new Set(reminders.map(item => item.city))],
        created_at: Date.now()
      }
    });
  } catch (e) {
    // Logging must not block reminders.
  }
}

function getDB() {
  const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
  return app.database();
}

function postFeishu(webhook, secret, payload) {
  const finalPayload = { ...payload };
  if (secret) {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    finalPayload.timestamp = timestamp;
    finalPayload.sign = crypto
      .createHmac('sha256', `${timestamp}\n${secret}`)
      .update('')
      .digest('base64');
  }

  return postJson(webhook, finalPayload);
}

function postJson(url, payload) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const text = JSON.stringify(payload);
    const transport = target.protocol === 'http:' ? http : https;
    const req = transport.request({
      method: 'POST',
      hostname: target.hostname,
      port: target.port || (target.protocol === 'http:' ? 80 : 443),
      path: `${target.pathname}${target.search}`,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(text)
      },
      timeout: 15000
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(body);
        else reject(new Error(`FEISHU_HTTP_${res.statusCode}: ${body}`));
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('FEISHU_TIMEOUT'));
    });
    req.write(text);
    req.end();
  });
}

function chinaDateString() {
  const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
  return now.toISOString().slice(0, 10);
}

function parseDate(value) {
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function numberOrDefault(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function parseBody(event) {
  if (!event) return {};
  if (event.body && typeof event.body === 'string') {
    try { return JSON.parse(event.body); } catch (e) { return {}; }
  }
  return event;
}

function ok(data) {
  return { errcode: 'OK', errmsg: '操作成功', data, timestamp: Date.now() };
}

function fail(message, data) {
  return { errcode: 'PARAM_INVALID', errmsg: message, data, timestamp: Date.now() };
}
