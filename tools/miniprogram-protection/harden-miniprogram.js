// tools/miniprogram-protection/harden-miniprogram.js
// 用法：
//   cd tools/miniprogram-protection
//   npm install
//   node harden-miniprogram.js ../../miniprogram ../../dist/miniprogram-hardened
//
// 说明：
// - 仅处理小程序客户端目录，不处理 cloudfunctions。
// - 混淆只能提高反编译成本，不能替代服务端鉴权和敏感逻辑上云。

const fs = require('fs');
const path = require('path');
const JavaScriptObfuscator = require('javascript-obfuscator');

const config = require('./obfuscator.config.json');
const [, , srcArg, outArg] = process.argv;

if (!srcArg || !outArg) {
  console.error('Usage: node harden-miniprogram.js <miniprogram-src-dir> <output-dir>');
  process.exit(1);
}

const srcRoot = path.resolve(process.cwd(), srcArg);
const outRoot = path.resolve(process.cwd(), outArg);

if (!fs.existsSync(srcRoot) || !fs.statSync(srcRoot).isDirectory()) {
  console.error(`Source directory not found: ${srcRoot}`);
  process.exit(1);
}

if (srcRoot === outRoot || outRoot.startsWith(srcRoot + path.sep)) {
  console.error('Output directory must not be the source directory or a child of it.');
  process.exit(1);
}

const forbiddenDirs = new Set(['cloudfunctions', 'node_modules', '.git', 'tools']);
const forbiddenFiles = new Set(['project.private.config.json']);
const stats = { copied: 0, obfuscated: 0, jsonMinified: 0, skipped: 0 };

copyDir(srcRoot, outRoot);
console.log(JSON.stringify({ ok: true, srcRoot, outRoot, stats }, null, 2));

function copyDir(src, out) {
  fs.mkdirSync(out, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (forbiddenDirs.has(entry.name) || forbiddenFiles.has(entry.name)) {
      stats.skipped++;
      continue;
    }
    const s = path.join(src, entry.name);
    const d = path.join(out, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      copyFile(s, d);
    }
  }
}

function copyFile(src, out) {
  const ext = path.extname(src).toLowerCase();
  if (ext === '.map') {
    stats.skipped++;
    return;
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (ext === '.js' || ext === '.wxs') {
    const input = stripSourceMap(fs.readFileSync(src, 'utf8'));
    const result = JavaScriptObfuscator.obfuscate(input, config).getObfuscatedCode();
    fs.writeFileSync(out, result, 'utf8');
    stats.obfuscated++;
    return;
  }
  if (ext === '.json') {
    const text = fs.readFileSync(src, 'utf8');
    try {
      fs.writeFileSync(out, JSON.stringify(JSON.parse(text)), 'utf8');
      stats.jsonMinified++;
      return;
    } catch (e) {
      fs.writeFileSync(out, stripSourceMap(text), 'utf8');
      stats.copied++;
      return;
    }
  }
  fs.copyFileSync(src, out);
  stats.copied++;
}

function stripSourceMap(text) {
  return String(text)
    .replace(/\/\/# sourceMappingURL=.*$/gm, '')
    .replace(/\/\*# sourceMappingURL=[\s\S]*?\*\//g, '')
    .replace(/\bdebugger\s*;?/g, '');
}
