// common/parser-registry.js
// 根据 official_sources.parser_type 找到对应的解析函数。
// 解析器全部在 parsers/ 目录下注册。

const path = require("path");

// 静态注册表（同步 require）。部署时 cloudfunction 会把整个目录打包，
// 因此 require("./parsers/...") 总是可用。
const REGISTRY = {
  generic_html: () => require("../parsers/generic_html"),
  generic_pdf: () => require("../parsers/generic_pdf"),
  generic_excel: () => require("../parsers/generic_excel"),
  generic_csv: () => require("../parsers/generic_csv"),
  generic_word: () => require("../parsers/generic_word"),
  custom_region_parser: () => require("../parsers/custom_region_parser"),
  manual_only: () => require("../parsers/manual_only")
};

function getParser(parserType) {
  const factory = REGISTRY[parserType];
  if (!factory) {
    const err = new Error("UNKNOWN_PARSER_TYPE: " + parserType);
    err.code = "UNKNOWN_PARSER_TYPE";
    throw err;
  }
  return factory();
}

// 解析器必须实现：
//   parse({ rawHtml, rawText, rawBuffer, mimeType, attachmentUrls, source })
// 返回统一结构：见 docs/tables/04-auto_parsed_results.md §6

module.exports = { getParser };
