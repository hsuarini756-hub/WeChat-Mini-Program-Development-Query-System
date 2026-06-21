// common/http-fetch.js
// 受限的 HTTP 抓取工具：超时、重试、UA、限速。
// 所有 fetchOfficialSource 调用都应走这个工具，禁止直接 require("got")。

const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_RETRY = 2;
const DEFAULT_MIN_INTERVAL_MS = 60_000; // 同一 source 两次抓取最小间隔 60s
const DEFAULT_USER_AGENT =
  process.env.CRAWLER_USER_AGENT || "InvoiceAwardHelper/1.0 (+contact-email)";

/**
 * 节流：维护内存中的 (sourceId → lastFetchAt) 映射。
 * CloudBase 单实例内存有效；多实例请改为 Redis/CloudBase KV。
 */
const lastFetchBySource = new Map();

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function throttle(sourceId, minIntervalMs = DEFAULT_MIN_INTERVAL_MS) {
  if (!sourceId) return;
  const last = lastFetchBySource.get(sourceId) || 0;
  const now = Date.now();
  const wait = minIntervalMs - (now - last);
  if (wait > 0) await sleep(wait);
  lastFetchBySource.set(sourceId, Date.now());
}

async function fetchWithRetry(url, opts = {}) {
  const {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxRetry = DEFAULT_MAX_RETRY,
    userAgent = DEFAULT_USER_AGENT,
    method = "GET",
    headers = {},
    body = null
  } = opts;

  const mergedHeaders = {
    "User-Agent": userAgent,
    Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    ...headers
  };

  let lastErr = null;
  for (let attempt = 0; attempt <= maxRetry; attempt++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers: mergedHeaders,
        body,
        signal: ctl.signal,
        redirect: "follow"
      });
      clearTimeout(t);
      if (!res.ok) {
        lastErr = new Error("HTTP_" + res.status);
        lastErr.status = res.status;
        lastErr.body = await safeText(res);
        // 4xx 不重试
        if (res.status >= 400 && res.status < 500) break;
      } else {
        const buf = await res.arrayBuffer();
        return {
          status: res.status,
          headers: Object.fromEntries(res.headers.entries()),
          body: Buffer.from(buf),
          text: () => Promise.resolve(Buffer.from(buf).toString("utf8"))
        };
      }
    } catch (e) {
      lastErr = e;
    } finally {
      clearTimeout(t);
    }
    if (attempt < maxRetry) {
      // 指数退避：1s, 2s, 4s
      await sleep(1000 * Math.pow(2, attempt));
    }
  }
  const err = new Error("FETCH_FAILED: " + (lastErr && lastErr.message));
  err.cause = lastErr;
  throw err;
}

async function safeText(res) {
  try {
    return await res.text();
  } catch (_) {
    return "";
  }
}

module.exports = {
  fetchWithRetry,
  throttle,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  DEFAULT_MIN_INTERVAL_MS
};
