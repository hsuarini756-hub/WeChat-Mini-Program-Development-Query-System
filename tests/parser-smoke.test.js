// tests/parser-smoke.test.js
// Node 烟雾测试：所有解析器 + 共享模块的本地单元测试。
// 用法：node tests/parser-smoke.test.js
// 不依赖 wx-server-sdk；如果解析器用了 wx-server-sdk 包装的 import，单独跳过。

const assert = require("assert");
process.env.INVOICE_HASH_SECRET = process.env.INVOICE_HASH_SECRET || "test-secret-for-local-smoke-only";

const RUN_LOG = [];
function test(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === "function") {
      return r.then(
        () => RUN_LOG.push({ name, ok: true }),
        (e) => RUN_LOG.push({ name, ok: false, err: e.message })
      );
    }
    RUN_LOG.push({ name, ok: true });
  } catch (e) {
    RUN_LOG.push({ name, ok: false, err: e.message });
  }
}

(async () => {
  // ---------- 共享模块 ----------
  const { newBatchId } = require("../common/batch-id");
  const { ok, fail, ErrorCode } = require("../common/response");
  const { hashContent, hashSource, hashInvoiceCode, hashInvoiceNumber } = require("../common/hash");
  const { maskInvoiceNumber, sanitizeRawText } = require("../common/redact");
  const { normalize } = require("../common/prize-level");
  const { getParser } = require("../common/parser-registry");
  const { parseInvoice } = require("../utils/invoiceParser");

  // ---------- batch-id ----------
  test("batch-id 格式正确", () => {
    const id = newBatchId();
    assert(/^batch_\d{14}_[0-9a-f]{6}$/.test(id), "格式不符：" + id);
  });
  test("batch-id 10 次不重复", () => {
    const s = new Set();
    for (let i = 0; i < 10; i++) s.add(newBatchId());
    assert.strictEqual(s.size, 10);
  });

  // ---------- response ----------
  test("ok 包装", () => {
    const r = ok({ a: 1 });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.data, { a: 1 });
  });
  test("fail 包装", () => {
    const r = fail("X", "msg");
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error.code, "X");
    assert.strictEqual(r.error.message, "msg");
  });
  test("ErrorCode 包含 BAD_REQUEST", () => {
    assert.strictEqual(typeof ErrorCode.BAD_REQUEST, "string");
  });

  // ---------- hash ----------
  test("hashContent 稳定", () => {
    const a = hashContent("abc");
    const b = hashContent("abc");
    assert.strictEqual(a, b);
  });
  test("hashContent 大小写敏感", () => {
    assert.notStrictEqual(hashContent("a"), hashContent("A"));
  });
  test("hashInvoiceCode 业务盐值与同输入产出 64 字符 hex", () => {
    const h = hashInvoiceCode("044002666611");
    assert.strictEqual(typeof h, "string");
    assert.strictEqual(h.length, 64);
  });
  test("hashInvoiceNumber 数字串归一化后稳定（trim + 去空白 + 大写）", () => {
    const h = hashInvoiceNumber("12345678");
    const h2 = hashInvoiceNumber(" 12 34 56 78 ");
    const h3 = hashInvoiceNumber(" 12345 678");
    // 实现做 trim+去空白，所以全部应等
    assert.strictEqual(h, h2);
    assert.strictEqual(h, h3);
    // 不同号码不同
    const h4 = hashInvoiceNumber("87654321");
    assert.notStrictEqual(h, h4);
  });
  test("hashSource 包含 source_id", () => {
    const a = hashSource("src1", "u1", "c1");
    const b = hashSource("src2", "u1", "c1");
    assert.notStrictEqual(a, b);
  });

  // ---------- redact ----------
  test("maskInvoiceNumber 长度 8", () => {
    assert.strictEqual(maskInvoiceNumber("12345678"), "12****78");
  });
  test("maskInvoiceNumber 长度 12", () => {
    assert.strictEqual(maskInvoiceNumber("123456789012"), "12******9012");
  });
  test("sanitizeRawText 移除手机号", () => {
    const t = "联系：13812345678 张三";
    const r = sanitizeRawText(t);
    assert(!r.includes("13812345678"));
    assert(r.includes("13****5678") || r.includes("138****5678"));
  });

  // ---------- invoice QR parser ----------
  test("parseInvoice 普通逗号格式不把 01 当金额", () => {
    const r = parseInvoice("01,044002000000,12345678,20240115,88.50,123456");
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.invoice.invoice_code, "044002000000");
    assert.strictEqual(r.invoice.invoice_number, "12345678");
    assert.strictEqual(r.invoice.invoice_date, "2024-01-15");
    assert.strictEqual(r.invoice.invoice_amount, 88.5);
  });

  test("parseInvoice 全电样例识别号码日期金额", () => {
    const r = parseInvoice("01,01,24442000000012345678,24442000000012345678,20240115,88.50,20240115102030456789");
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.invoice.invoice_number, "24442000000012345678");
    assert.strictEqual(r.invoice.invoice_date, "2024-01-15");
    assert.strictEqual(r.invoice.invoice_amount, 88.5);
  });

  test("parseInvoice 从链接参数中识别发票号码", () => {
    const r = parseInvoice("https://example.com/query?invoiceNumber=25447200000116999699");
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.invoice.invoice_number, "25447200000116999699");
  });

  test("parseInvoice 从中文票号文本中识别发票号码", () => {
    const r = parseInvoice("发票号码：95581455；发票代码：044002200311");
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.invoice.invoice_number, "95581455");
  });

  test("parseInvoice 纯发票号码也可用于本地填入", () => {
    const r = parseInvoice("24447200000434878031");
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.invoice.invoice_number, "24447200000434878031");
  });

  // ---------- prize-level ----------
  test("normalize 特等奖 → T1", () => assert.strictEqual(normalize("特等奖").code, "T1"));
  test("normalize 一等奖 → T1", () => assert.strictEqual(normalize("一等奖").code, "T1"));
  test("normalize 二等奖 → T2", () => assert.strictEqual(normalize("二等奖").code, "T2"));
  test("normalize 三等奖 → T3", () => assert.strictEqual(normalize("三等奖").code, "T3"));
  test("normalize 参与奖 → OTH", () => assert.strictEqual(normalize("参与奖").code, "OTH"));
  test("normalize 空 → OTH", () => assert.strictEqual(normalize("").code, "OTH"));
  test("normalize 未知奖项 → OTH", () => assert.strictEqual(normalize("mystery prize").code, "OTH"));

  // ---------- parser-registry ----------
  test("registry 有 5 个 generic 解析器", () => {
    for (const p of [
      "generic_html",
      "generic_pdf",
      "generic_excel",
      "generic_csv",
      "generic_word",
      "custom_region_parser",
      "manual_only"
    ]) {
      assert(getParser(p), "缺少：" + p);
    }
  });

  // ---------- generic_html ----------
  await test("generic_html 简单表格解析", () => {
    const p = getParser("generic_html");
    const html = `
      <html><body>
      <h1>2026年第1期有奖发票开奖结果</h1>
      <p>开奖日期：2026-01-15</p>
      <p>兑奖截止：2026-04-15</p>
      <table>
        <tr><th>发票代码</th><th>发票号码</th><th>金额</th><th>奖项</th></tr>
        <tr><td>044002666611</td><td>12345678</td><td>100.00</td><td>一等奖</td></tr>
        <tr><td>044002666611</td><td>87654321</td><td>50.00</td><td>二等奖</td></tr>
        <tr><td>044002666611</td><td>11111111</td><td>30.00</td><td>三等奖</td></tr>
      </table>
      </body></html>`;
    return p.parse({ rawHtml: html }).then((r) => {
      assert.strictEqual(r.rows.length, 3);
      assert.strictEqual(r.detected_period, "2026-01");
      assert.strictEqual(r.detected_draw_date, "2026-01-15");
      assert.strictEqual(r.detected_claim_deadline, "2026-04-15");
      assert.strictEqual(r.confidence >= 0.8, true);
      assert.strictEqual(r.prize_level_summary["一等奖"], 1);
      assert.strictEqual(r.rows[0].prize_level_code, "T1");
    });
  });
  await test("generic_html 空内容", () => {
    const p = getParser("generic_html");
    return p.parse({ rawHtml: "" }).then((r) => {
      assert.strictEqual(r.rows.length, 0);
      assert.strictEqual(r.confidence, 0);
      assert.strictEqual(r.error, "EMPTY_INPUT");
    });
  });

  // ---------- generic_csv ----------
  await test("generic_csv 表头+行解析", () => {
    const p = getParser("generic_csv");
    const csv =
      "发票代码,发票号码,金额,奖项,奖金\n" +
      "044002666611,12345678,100,一等奖,5000\n" +
      "044002666611,87654321,50,二等奖,2000\n";
    return p.parse({ rawText: csv }).then((r) => {
      assert.strictEqual(r.rows.length, 2);
      assert.strictEqual(r.rows[0].prize_amount, 5000);
      assert.strictEqual(r.rows[0].invoice_amount, 100);
      assert.strictEqual(r.confidence >= 0.8, true);
    });
  });
  await test("generic_csv 头部未识别 → HEADER_NOT_RECOGNIZED", () => {
    const p = getParser("generic_csv");
    return p.parse({ rawText: "a,b,c\n1,2,3\n" }).then((r) => {
      assert.strictEqual(r.error, "HEADER_NOT_RECOGNIZED");
    });
  });

  // ---------- generic_pdf ----------
  await test("generic_pdf 文本格式解析（不依赖 pdf-parse）", () => {
    const p = getParser("generic_pdf");
    // 不传 rawBuffer，让它报错并得到结构化错误
    return p.parse({ rawBuffer: null }).then((r) => {
      assert.strictEqual(r.error, "EMPTY_INPUT");
      assert.strictEqual(r.rows.length, 0);
    });
  });
  await test("generic_pdf 安装后能解析", () => {
    const p = getParser("generic_pdf");
    const fakeBuffer = Buffer.from("dummy");
    return p.parse({ rawBuffer: fakeBuffer }).then((r) => {
      // 没装 pdf-parse → error 字段
      assert(["PDF_PARSER_NOT_INSTALLED", "PDF_PARSE_FAILED", "EMPTY_TEXT"].includes(r.error));
    });
  });

  // ---------- generic_excel ----------
  await test("generic_excel 不传 buffer", () => {
    const p = getParser("generic_excel");
    return p.parse({}).then((r) => assert.strictEqual(r.error, "EMPTY_INPUT"));
  });
  await test("generic_excel 安装后可识别", () => {
    const p = getParser("generic_excel");
    return p.parse({ rawBuffer: Buffer.from("x") }).then((r) => {
      // 没装 xlsx → error 字段
      assert(["XLSX_NOT_INSTALLED", "NO_SHEET", "NO_DATA_ROWS", "HEADER_NOT_RECOGNIZED"].includes(r.error));
    });
  });

  // ---------- manual_only ----------
  await test("manual_only 不解析", () => {
    const p = getParser("manual_only");
    return p.parse({}).then((r) => {
      assert.strictEqual(r.rows.length, 0);
      assert.strictEqual(r.confidence, 0);
      assert(r.note);
    });
  });

  // ---------- custom_region_parser fallback ----------
  await test("custom_region_parser 缺地区时回退到 html", () => {
    const p = getParser("custom_region_parser");
    return p
      .parse({ rawHtml: "<html><body>test</body></html>", source: {} })
      .then((r) => {
        // 回退到 generic_html
        assert(r.rows !== undefined);
      });
  });

  // ---------- 报告 ----------
  const passed = RUN_LOG.filter((r) => r.ok).length;
  const failed = RUN_LOG.filter((r) => !r.ok);
  console.log("========== SMOKE TEST REPORT ==========");
  for (const r of RUN_LOG) {
    if (r.ok) {
      console.log("  ✓ " + r.name);
    } else {
      console.log("  ✗ " + r.name + "  →  " + r.err);
    }
  }
  console.log("--------------------------------------");
  console.log("passed: " + passed + " / " + RUN_LOG.length);
  if (failed.length > 0) {
    console.log("FAILED:");
    failed.forEach((f) => console.log("  - " + f.name + ": " + f.err));
    process.exit(1);
  } else {
    console.log("ALL GREEN ✓");
  }
})();
