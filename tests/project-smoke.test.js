const fs = require('fs');
const path = require('path');
const assert = require('assert');

const WORKSPACE = path.resolve(__dirname, '..');
const checks = [];

function check(name, fn) {
  try {
    fn();
    checks.push({ name, ok: true });
  } catch (error) {
    checks.push({ name, ok: false, err: error.message });
  }
}

check('all JSON files parse', () => {
  const files = walk(WORKSPACE)
    .filter(file => file.endsWith('.json'))
    .filter(file => !file.includes(`${path.sep}node_modules${path.sep}`));
  for (const file of files) {
    JSON.parse(fs.readFileSync(file, 'utf8'));
  }
  assert(files.length > 0, 'no JSON files found');
});

check('app pages have js/json/wxml/wxss files', () => {
  const appJson = JSON.parse(fs.readFileSync(path.join(WORKSPACE, 'app.json'), 'utf8'));
  const missing = [];
  for (const page of appJson.pages || []) {
    for (const ext of ['.js', '.json', '.wxml', '.wxss']) {
      const file = path.join(WORKSPACE, `${page}${ext}`);
      if (!fs.existsSync(file)) missing.push(`${page}${ext}`);
    }
  }
  if (missing.length) throw new Error(missing.join(', '));
});

check('WXML tags are balanced', () => {
  const files = walk(path.join(WORKSPACE, 'pages'))
    .concat(walk(path.join(WORKSPACE, 'admin')))
    .filter(file => file.endsWith('.wxml'));
  const offenders = [];
  for (const file of files) {
    const error = validateWxml(fs.readFileSync(file, 'utf8'));
    if (error) offenders.push(`${path.relative(WORKSPACE, file)}:${error}`);
  }
  if (offenders.length) throw new Error(offenders.join('; '));
});

check('runtime text has no replacement or mojibake markers', () => {
  const runtimeRoots = ['app.js', 'app.json', 'pages', 'admin', 'utils', 'common', 'cloudfunctions'];
  const files = runtimeRoots.flatMap(item => {
    const abs = path.join(WORKSPACE, item);
    if (!fs.existsSync(abs)) return [];
    return fs.statSync(abs).isDirectory() ? walk(abs) : [abs];
  }).filter(file => /\.(js|json|wxml|wxss)$/.test(file));
  const pattern = /�|馃|绁|鍙|鏌|瀹|涓|鎻|婕|娣|鏈|寰|鐢|鏁|浠|闄|鏍/;
  const offenders = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    if (pattern.test(text)) offenders.push(path.relative(WORKSPACE, file));
  }
  if (offenders.length) throw new Error(offenders.slice(0, 20).join(', '));
});

check('text files have no UTF-8 BOM', () => {
  const files = walk(WORKSPACE)
    .filter(file => /\.(js|json|wxml|wxss|md|txt)$/.test(file))
    .filter(file => !file.includes(`${path.sep}node_modules${path.sep}`));
  const offenders = files.filter(file => {
    const bytes = fs.readFileSync(file);
    return bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
  });
  if (offenders.length) throw new Error(offenders.map(file => path.relative(WORKSPACE, file)).join(', '));
});

check('cloud functions using cloudbase declare dependency', () => {
  const dirs = fs.readdirSync(path.join(WORKSPACE, 'cloudfunctions'), { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(WORKSPACE, 'cloudfunctions', entry.name));
  const offenders = [];
  for (const dir of dirs) {
    const indexFile = path.join(dir, 'index.js');
    if (!fs.existsSync(indexFile)) continue;
    const indexText = fs.readFileSync(indexFile, 'utf8');
    if (!indexText.includes('@cloudbase/node-sdk') && !indexText.includes('./utils/cloudbase')) continue;
    const packageFile = path.join(dir, 'package.json');
    const pkg = fs.existsSync(packageFile)
      ? JSON.parse(fs.readFileSync(packageFile, 'utf8'))
      : {};
    if (!pkg.dependencies || !pkg.dependencies['@cloudbase/node-sdk']) {
      offenders.push(path.relative(WORKSPACE, dir));
    }
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

check('cloud functions do not require project-root shared modules', () => {
  const files = walk(path.join(WORKSPACE, 'cloudfunctions')).filter(file => file.endsWith('.js'));
  const offenders = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('../../utils/') || text.includes('../../common/') || text.includes('../../db/')) {
      offenders.push(path.relative(WORKSPACE, file));
    }
  }
  if (offenders.length) throw new Error(offenders.join(', '));
});

function validateWxml(text) {
  const stripped = text.replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  const tagRe = /<\/?([A-Za-z][\w-]*)(?:\s[^<>]*)?>/g;
  let match;
  while ((match = tagRe.exec(stripped))) {
    const full = match[0];
    const tag = match[1];
    if (full.startsWith('</')) {
      const last = stack.pop();
      if (last !== tag) return `expected </${last || 'none'}> before </${tag}>`;
    } else if (!full.endsWith('/>')) {
      stack.push(tag);
    }
  }
  return stack.length ? `unclosed <${stack[stack.length - 1]}>` : '';
}

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.git'].includes(entry.name)) continue;
      out.push(...walk(abs));
    } else {
      out.push(abs);
    }
  }
  return out;
}

const failed = checks.filter(item => !item.ok);
console.log('========== PROJECT SMOKE ==========');
for (const item of checks) {
  console.log(`${item.ok ? '  ✓' : '  ✗'} ${item.name}${item.ok ? '' : '  ->  ' + item.err}`);
}
console.log('-----------------------------------');
console.log(`project-smoke: ${checks.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
console.log('ALL GREEN ✓');
