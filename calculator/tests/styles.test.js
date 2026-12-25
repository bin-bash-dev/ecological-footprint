'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const css = fs.readFileSync(path.join(__dirname, '..', 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('样式表完整：括号配对，手机、减少动态效果与打印规则都在', () => {
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; assert.ok(depth >= 0, '出现多余的右括号'); }
  }
  assert.strictEqual(depth, 0, '样式表结尾有未闭合的规则块，文件可能被截断');
  assert.match(css, /@media \(max-width: 68rem\) \{ \.split, \.about-layout \{ grid-template-columns: minmax\(0, 1fr\); \}/, '窄屏时左右布局（课堂设置 / 结果）应改为单列');
  assert.match(css, /\.range::-webkit-slider-thumb \{/, '滑杆应有统一样式');
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after/, '应保留全局减少动态效果规则');
  assert.match(css, /\.print-area \{ display: none; \}/, '屏幕上应隐藏打印区');
  assert.match(css, /@media print \{[\s\S]*body > \*:not\(#print-area\) \{ display: none !important; \}/, '打印时只输出打印区');
});

test('深浅色主题：手动深色与跟随系统共用同一组令牌，页面只引用已定义的令牌，绘制前恢复主题', () => {
  const dark = /:root\[data-theme="dark"\] \{([^}]*)\}/.exec(css);
  const auto = /@media \(prefers-color-scheme: dark\) \{\s*:root\[data-theme="auto"\] \{([^}]*)\}/.exec(css);
  assert.ok(dark && auto, '应同时提供手动深色与跟随系统深色');
  const names = (block) => [...block.matchAll(/--([\w-]+):/g)].map((m) => m[1]).sort();
  assert.deepStrictEqual(names(auto[1]), names(dark[1]), '两种深色入口应定义同一组令牌');
  const scripts = ['simple_regional_ui.js', path.join('pages', 'economy_page.js')].map((file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8')).join('\n');
  const defined = new Set([...css.matchAll(/--([\w-]+)\s*:/g)].map((m) => m[1]));
  const runtime = new Set(['ext-cols', 'fd-delay']);
  const missing = [...new Set([...(css + scripts).matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]))].filter((name) => !defined.has(name) && !runtime.has(name));
  assert.deepStrictEqual(missing, [], '引用了未定义的颜色或尺寸令牌');
  assert.match(css, /html \{ font-size: 100%;/, '字号下拉只改 --font-scale，根字号保持 100%');
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const restore = index.indexOf("getItem('ef-calculator/v1')");
  assert.ok(restore > 0 && restore < index.indexOf('href="styles.css"'), '应在样式表之前恢复已保存的主题');
  const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'app_shell.js'), 'utf8');
  assert.match(shell, /\['auto', '跟随系统', 'auto'\], \['light', '浅色', 'sun'\], \['dark', '深色', 'moon'\]/, '顶栏应提供跟随系统 / 浅色 / 深色循环切换');
});

test('旧 WebView 兼容：基础规则零 color-mix、入口前置补齐、绘图对齐与容器查询降级', () => {
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const inlineScripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const compat = inlineScripts[0] || '';
  const compatIndex = index.indexOf(compat);
  assert.match(compat, /if \(!Object\.hasOwn\)/, '入口应包含 Object.hasOwn 兼容层');
  assert.ok(compatIndex > 0 && compatIndex < index.indexOf('<script src='), '兼容层必须先于所有外部业务脚本执行');
  assert.ok(compatIndex < index.indexOf('src/core/contributions.js') && compatIndex < index.indexOf('src/pages/regional_page.js'));

  const legacy = {};
  vm.runInNewContext(`
    delete Object.hasOwn;
    this.missingBefore = typeof Object.hasOwn === 'undefined';
    ${compat}
    const protoOnly = Object.create({ inherited: true });
    const nullProto = Object.create(null); nullProto.own = 1;
    this.result = [typeof Object.hasOwn, Object.hasOwn({ own: 1 }, 'own'), Object.hasOwn({ own: 1 }, 'missing'), Object.hasOwn(protoOnly, 'inherited'), Object.hasOwn(nullProto, 'own')];
  `, legacy);
  assert.strictEqual(legacy.missingBefore, true);
  assert.deepStrictEqual(Array.from(legacy.result), ['function', true, false, false, true], '缺少原生方法时按 hasOwnProperty 语义补齐且不读原型属性');

  const modern = {};
  vm.runInNewContext(`const nativeHasOwn = Object.hasOwn; ${compat}\nthis.preserved = Object.hasOwn === nativeHasOwn;`, modern);
  assert.strictEqual(modern.preserved, true, '浏览器原生支持时不覆盖 Object.hasOwn');

  // Chromium 92 会让 color-mix 先参与层叠再在计算值阶段置为 unset，不能用同规则重复声明回退。
  const mixedBlock = /@supports \(color: color-mix\(in srgb, red, blue\)\) \{\n([\s\S]*?)\n\}/.exec(css);
  assert.ok(mixedBlock, '所有 color-mix 增强必须集中放在能力查询块内');
  const baseOnly = css.replace(mixedBlock[0], '');
  assert.ok(!baseOnly.includes('color-mix('), '@supports 之外的基础规则不得出现 color-mix，防止旧内核层叠胜出后变透明');
  assert.ok(!/\{\s*;\s*\}/.test(baseOnly), '基础规则不得残留空声明块');
  assert.match(mixedBlock[1], /\.btn-primary \{[^}]*color-mix/);
  assert.match(mixedBlock[1], /--srg-comp-accent:\s*color-mix/);
  assert.match(mixedBlock[1], /\.fd-seg\.is-done \{[^}]*color-mix/);

  const primary = /\.btn-primary\s*\{([^}]*)\}/.exec(baseOnly);
  assert.ok(primary && primary[1].includes('background: var(--brand);') && primary[1].includes('box-shadow: 0 .25rem .75rem rgba(27,122,80,.26)'), '主按钮基础规则必须是纯色绿底与可用阴影');
  const deficit = /\.srg-status\.is-deficit\s*\{([^}]*)\}/.exec(baseOnly);
  const surplus = /\.srg-status\.is-surplus\s*\{([^}]*)\}/.exec(baseOnly);
  assert.ok(deficit && deficit[1].includes('background: var(--red-soft);') && surplus && surplus[1].includes('background: var(--brand-soft);'), '赤字/盈余卡基础规则必须使用纯色软底');
  const accent = /\.srg-sec-footprint\s*\{([^}]*)\}/.exec(baseOnly);
  const bio3 = /\.srg-comp-row\[data-tone="bio-3"\]\s*\{([^}]*)\}/.exec(baseOnly);
  assert.ok(accent && !accent[1].includes('color-mix') && bio3 && !bio3[1].includes('color-mix'), '自定义色值基础值必须是直接可用颜色');
  const doneSeg = /\.fd-seg\.is-done\s*\{([^}]*)\}/.exec(baseOnly);
  assert.ok(doneSeg && doneSeg[1].includes('background: rgba(27,122,80,.55);'), '完成进度分段基础规则应有非透明中间色');

  const containerFallbackIdx = baseOnly.indexOf('@supports not (container-type: inline-size)');
  assert.ok(containerFallbackIdx > 0 && baseOnly.slice(containerFallbackIdx, containerFallbackIdx + 800).includes('.econ-period .econ-pie-wrap'), '不支持容器查询时应有经济图例换行回退');

  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  const shell = fs.readFileSync(path.join(__dirname, '..', 'src', 'app_shell.js'), 'utf8');
  const labUi = fs.readFileSync(path.join(__dirname, '..', 'src', 'classroom_lab_ui.js'), 'utf8');
  assert.match(css, /:root\s*\{[^}]*--font-scale:\s*1;/, '样式令牌初始字号应为 100%');
  assert.match(app, /fontScale:\s*100/, '应用默认 fontScale 应为 100');
  assert.match(app, /prefs\.fontScale\s*=\s*Number\.isFinite\(Number\(prefs\.fontScale\)\)[\s\S]*?:\s*100;/, '非法字号存档应回退到 100%');
  assert.match(shell, /FONT_DEF\s*=\s*100/, '外壳字号缺省值应为 100');
  assert.match(labUi, /roundedSides\[dietIndex\]\[areaIndex\]/, '绘图舞台比例应与圆整后的地块宽度使用同一精度');
  assert.match(labUi, /aspect-ratio:\$\{plotAspectRatio\.toFixed\(6\)\}/, '食物地块图应有统一纵横比舞台，不依赖 subgrid 也能对齐');
});
