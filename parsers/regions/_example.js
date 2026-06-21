// parsers/regions/_example.js
// 地区定制解析器示例。
// 文件名必须是 region_code（如 440300.js / 110000.js）。
// 复制本文件并按需修改即可。

const { normalize: normalizePrize } = require("../../common/prize-level");

module.exports = {
  name: "regions_440300_example",
  async parse({ rawHtml = "", rawText = "" } = {}) {
    // Region-specific parsers can customize selectors here when a city needs one.
    // 复用 generic_html 行为
    const generic = require("../generic_html");
    return generic.parse({ rawHtml, rawText });
  }
};
