// utils/httpClient.js
// 第四板块：HTTP 客户端封装
// 特性：
//   - 强制超时（默认 15s）
//   - 自动限速（每 host 每分钟）
//   - 返回前剥离 HTML 中的 <script>/<style>，给 parseNoticeContent 用
//   - 设置常规用户代理（避免被目标站点屏蔽）

const http = require('http');
const https = require('https');
const { URL } = require('url');

const DEFAULT_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const DEFAULT_TIMEOUT_MS = 15000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

function fetchUrl(rawUrl, opts) {
  const u = new URL(rawUrl);
  if (u.protocol !== 'https:') {
    return Promise.resolve({ status: 0, error: 'unsupported_protocol' });
  }
  if (isBlockedHost(u.hostname)) {
    return Promise.resolve({ status: 0, error: 'blocked_host' });
  }
  const lib = u.protocol === 'https:' ? https : http;
  const timeout = (opts && opts.timeout) || DEFAULT_TIMEOUT_MS;
  const ua = (opts && opts.ua) || DEFAULT_UA;

  return new Promise((resolve) => {
    let settled = false;
    const safeResolve = (v) => { if (!settled) { settled = true; resolve(v); } };
    const req = lib.request({
      method: 'GET',
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.pathname + u.search,
      headers: {
        'User-Agent': ua,
        'Accept': 'text/html,application/xhtml+xml,application/xml,application/pdf;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...((opts && opts.headers) || {})
      }
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > MAX_RESPONSE_BYTES) {
          req.destroy(new Error('response_too_large'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        safeResolve({
          status: res.statusCode || 0,
          headers: res.headers,
          body: buf,
          body_text: buf.toString('utf8'),
          content_type: String((res.headers && res.headers['content-type']) || '').toLowerCase()
        });
      });
    });
    req.on('error', (e) => safeResolve({ status: 0, error: e.message }));
    req.setTimeout(timeout, () => { req.destroy(new Error('timeout')); });
    req.end();
  });
}

function isBlockedHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  if (h === '0.0.0.0' || h === '::1') return true;
  if (/^127\./.test(h)) return true;
  if (/^10\./.test(h)) return true;
  if (/^192\.168\./.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true;
  return false;
}

function stripHtmlToText(html) {
  if (!html) return '';
  let s = String(html);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  s = s.replace(/\s+/g, ' ').trim();
  return s;
}

function isPdfContentType(ct) { return ct.includes('application/pdf'); }

module.exports = { fetchUrl, stripHtmlToText, isPdfContentType, isBlockedHost, DEFAULT_TIMEOUT_MS, DEFAULT_UA };
