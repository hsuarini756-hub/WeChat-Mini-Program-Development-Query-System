// parsers/custom_region_parser.js
// 地区定制解析器分发器。
// 优先按 region_code 找 parsers/regions/<region_code>.js，
// 找不到再按 official_sources.custom_parser_hint（如果有）尝试，
// 最后 fallback 到 generic_html / generic_pdf。

const path = require("path");

module.exports = {
  name: "custom_region_parser",
  async parse(ctx) {
    const { source } = ctx;
    const regionCode = source && source.region_code;
    if (regionCode) {
      try {
        const mod = require(path.join(__dirname, "regions", regionCode));
        if (mod && typeof mod.parse === "function") {
          return await mod.parse(ctx);
        }
      } catch (e) {
        if (e.code !== "MODULE_NOT_FOUND") throw e;
        // 无定制 → fallback
      }
    }
    // Fallback：按附件 mime 选
    const mime = ctx.rawMimeType || "";
    if (mime.includes("pdf")) {
      return require("./generic_pdf").parse(ctx);
    }
    if (mime.includes("sheet") || mime.includes("excel")) {
      return require("./generic_excel").parse(ctx);
    }
    if (mime.startsWith("text/csv") || mime.includes("csv")) {
      return require("./generic_csv").parse(ctx);
    }
    return require("./generic_html").parse(ctx);
  }
};
