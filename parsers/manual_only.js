// parsers/manual_only.js
// 解析器占位：完全不解析，只入快照供人工处理。

module.exports = {
  name: "manual_only",
  async parse() {
    return {
      rows: [],
      detected_period: null,
      detected_period_name: null,
      detected_draw_date: null,
      detected_claim_deadline: null,
      prize_level_summary: {},
      confidence: 0,
      low_confidence_row_count: 0,
      row_count_match: false,
      parser_version: "manual_only",
      note: "本来源只入快照，不解析；等待人工处理。"
    };
  }
};
