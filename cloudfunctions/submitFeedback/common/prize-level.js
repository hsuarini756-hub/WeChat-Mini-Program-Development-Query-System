// common/prize-level.js
// 奖项名称归一化。解析器把任何 "一等奖 / 特等奖 / 头奖" 等都归一化为内部 T1/T2/T3/OTH。

const TABLE = [
  { code: "T1", matchers: ["特等奖", "头奖", "一等奖"] },
  { code: "T2", matchers: ["二等奖"] },
  { code: "T3", matchers: ["三等奖"] },
  { code: "T4", matchers: ["四等奖"] },
  { code: "T5", matchers: ["五等奖"] },
  { code: "T6", matchers: ["六等奖"] },
  { code: "OTH", matchers: ["参与奖", "幸运奖", "纪念奖"] }
];

function normalize(raw) {
  if (!raw) return { code: "OTH", name: "其他" };
  const s = String(raw).trim();
  for (const row of TABLE) {
    if (row.matchers.some((m) => s.includes(m))) {
      return { code: row.code, name: row.matchers[0] };
    }
  }
  return { code: "OTH", name: s, unknown: true };
}

function isUnknown(code) {
  return code === "OTH" && TABLE.find((r) => r.code === "OTH").matchers.every(
    (m) => !arguments[1] || !arguments[1].includes(m)
  );
}

module.exports = { normalize };
