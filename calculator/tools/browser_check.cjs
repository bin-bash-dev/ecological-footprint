'use strict';
// 浏览器验证：通过 Chromium DevTools 协议走完七个页面的关键路径，记录脚本异常与 console.error。
const fs = require('node:fs');
const assert = require('node:assert');
const nodePath = require('node:path');
const OUT = process.env.EF_OUT || nodePath.join(__dirname, '..', 'screenshots');
const REPORT = process.env.EF_REPORT || (OUT + '/browser-report.json');
const BASE = process.env.EF_BASE || 'http://127.0.0.1:8765/index.html';
const APP_VERSION = require('../package.json').version;
const PARAMS_VERSION = APP_VERSION;
const SimpleCore = require('../src/core/simple.js');
const ClassroomCore = require('../src/classroom.js');
const ClassroomLab = require('../src/core/classroom_lab.js');
const DEVTOOLS = process.env.EF_DEVTOOLS || `http://127.0.0.1:${process.env.EF_DEBUG_PORT || 9222}`;
const FD_NAMES = ['建设用地', '碳足迹', '林地', '草地', '耕地', '渔业用地'];
const FD_SCOPE = '完整生态足迹的六类组成示意，不是你的可核算足迹；图中区域大小只作示意，不代表比例。';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function connect() {
  let targets;
  for (let i = 0; i < 30; i++) {
    try { targets = await (await fetch(DEVTOOLS + '/json')).json(); break; }
    catch (e) { await sleep(100); }
  }
  assert.ok(targets, 'Chromium DevTools 未启动');
  const target = targets.find((t) => t.type === 'page');
  assert.ok(target, '没有可用的页面 target');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  return ws;
}

const HELPERS = `window.__efTest = {
  label(node) { const l = node.querySelector(':scope > .field-label'); return l ? (l.childNodes[0] ? l.childNodes[0].textContent : l.textContent).trim() : ''; },
  fieldNode(label, scope) { const root = scope ? document.querySelector(scope) : document.querySelector('.page:not([hidden])'); const f = [...root.querySelectorAll('.field')].find((x) => this.label(x) === label && x.offsetParent !== null) || [...root.querySelectorAll('.field')].find((x) => this.label(x) === label); if (!f) throw new Error('找不到字段：' + label); return f; },
  field(label, scope) { const f = this.fieldNode(label, scope); const c = f.querySelector('input,select'); if (!c) throw new Error('字段没有输入框：' + label); return c; },
  set(label, value, scope) { const el = this.field(label, scope); el.value = String(value); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); if (el.tagName !== 'SELECT') el.dispatchEvent(new Event('blur')); return el.value; },
  choose(label, value, scope) { const f = this.fieldNode(label, scope); const b = f.querySelector('[role=radio][data-value="' + value + '"]'); if (!b) throw new Error('找不到选项：' + label + ' = ' + value); b.click(); return b.getAttribute('aria-checked'); },
  chosen(label, scope) { const b = this.fieldNode(label, scope).querySelector('[role=radio][aria-checked=true]'); return b ? b.getAttribute('data-value') : null; },
  btn(text, scope) { const root = scope ? document.querySelector(scope) : document; const b = [...root.querySelectorAll('button')].find((x) => x.textContent.trim() === text && !x.closest('[hidden]')); if (!b) throw new Error('找不到按钮：' + text); return b; },
  click(text, scope) { this.btn(text, scope).click(); return true; },
  role(name) { const b = document.querySelector('[data-role="' + name + '"]'); if (!b) throw new Error('找不到控件：' + name); return b; },
  text(selector) { const n = document.querySelector(selector); if (!n) throw new Error('找不到：' + selector); return n.innerText; },
  metric(name) { const n = document.querySelector('#tab-classroom [data-metric="' + name + '"]'); return n ? parseFloat(n.textContent) : null; },
  kpi(selector) { return Number(document.querySelector(selector + ' .kpi-v').textContent); },
  row(selector, label) { const tr = [...document.querySelectorAll(selector + ' tbody tr')].find((r) => r.cells[0] && r.cells[0].textContent.trim().startsWith(label)); return tr ? [...tr.cells].map((c) => c.textContent.trim()) : null; },
  kpis(scope) { const root = document.querySelector(scope); return Object.fromEntries([...root.querySelectorAll('.kpi')].map((n) => [n.querySelector('.kpi-k').textContent, n.querySelector('.kpi-v').textContent])); },
  edition(text) { const b = [...document.querySelectorAll('[data-role=edition] [role=radio]')].find((x) => x.textContent.trim() === text); if (!b) throw new Error('找不到版本按钮：' + text); b.click(); return document.documentElement.dataset.edition; },
  rangeText(key) { const n = document.querySelector('#tab-classroom [data-field="' + key + '"] .range-value'); if (!n) throw new Error('找不到滑杆：' + key); return n.textContent; },
  slide(key, value) { const i = document.querySelector('#tab-classroom [data-field="' + key + '"] input[type=range]'); if (!i) throw new Error('找不到滑杆：' + key); i.value = String(value); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); return i.value; },
  closeToasts() { document.querySelectorAll('.toast').forEach((t) => t.remove()); return true; },
  overflow() { return { vw: window.innerWidth, sw: document.documentElement.scrollWidth }; },
  async download(trigger) {
    window.__download = null;
    const oldClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__download = { name: this.download, href: this.href }; } else { oldClick.call(this); } };
    try { trigger(); } finally { HTMLAnchorElement.prototype.click = oldClick; }
    if (!window.__download) return null;
    const data = await (await fetch(window.__download.href)).json();
    return { name: window.__download.name, data };
  }
}; true`;

async function main() {
  const ws = await connect();
  let seq = 0;
  const pending = new Map();
  const loaded = new Set();
  const errors = [], externalRequests = [];
  const baseOrigin = new URL(BASE).origin;
  const report = { url: BASE, checks: [], screenshots: [], errors, externalRequests };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const item = pending.get(msg.id);
      if (item) { pending.delete(msg.id); msg.error ? item.reject(new Error(JSON.stringify(msg.error))) : item.resolve(msg.result); }
      return;
    }
    if (msg.method === 'Page.lifecycleEvent' && msg.params.name === 'load') loaded.add(msg.params.loaderId);
    if (msg.method === 'Runtime.exceptionThrown') { errors.push({ type: 'exception', text: msg.params.exceptionDetails.text, detail: msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description }); }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') { errors.push({ type: 'console.error', text: msg.params.args.map((a) => a.value || a.description).join(' ') }); }
    if (msg.method === 'Network.requestWillBeSent') {
      const url = msg.params.request.url;
      if (/^https?:\/\//.test(url) && new URL(url).origin !== baseOrigin) externalRequests.push(url);
    }
  });
  function send(method, params) {
    return new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  }
  async function evaluate(expression) {
    const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (out.exceptionDetails) { throw new Error(out.exceptionDetails.exception ? out.exceptionDetails.exception.description : out.exceptionDetails.text); }
    return out.result.value;
  }
  async function shot(name) {
    await evaluate('window.__efTest ? __efTest.closeToasts() : true');
    await sleep(120);
    const image = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const path = OUT + '/' + name + '.png';
    fs.writeFileSync(path, Buffer.from(image.data, 'base64'));
    report.screenshots.push(path);
  }
  async function shotFull(name) {
    const width = await evaluate('innerWidth'), height = Math.min(await evaluate('document.documentElement.scrollHeight'), 5000);
    const image = await send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } });
    const path = OUT + '/' + name + '.png';
    fs.writeFileSync(path, Buffer.from(image.data, 'base64')); report.screenshots.push(path);
  }
  async function viewport(width, height, mobile) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!mobile }); await sleep(250); }
  async function navigate(url) {
    const { loaderId, errorText } = await send('Page.navigate', { url });
    assert.ok(!errorText, '导航失败：' + (errorText || '') + ' ' + url);
    const deadline = Date.now() + 15000;
    while (loaderId && !loaded.has(loaderId) && Date.now() < deadline) await sleep(50);
    const page = await evaluate(`({ url: location.href, ready: document.readyState, app: !!window.EF?.app?.store })`);
    assert.ok((!loaderId || loaded.has(loaderId)) && page.ready === 'complete' && (url === 'about:blank' ? page.url === url : page.app), '页面未就绪：' + JSON.stringify(page));
    loaded.delete(loaderId);
  }
  async function load(hash, { clear } = {}) {
    // 先结清本页待写数据，避免 pagehide 用旧页面内容覆盖下一页的测试存档。
    if (clear) { await evaluate('try { window.EF?.app?.store?.flush(); localStorage.clear(); } catch (e) {} true'); }
    await navigate('about:blank');
    await navigate(BASE + (hash || ''));
    await evaluate(HELPERS);
  }
  async function go(tab) { await evaluate('location.hash = "#/' + tab + '"; true'); await sleep(350); }
  async function press(key, code, keyCode) { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, text: key === 'Enter' ? '\r' : undefined }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }); await sleep(150); }
  function pass(name, evidence) { report.checks.push({ name, status: 'pass', evidence }); }

  try {
    await send('Page.enable');
    await send('Page.setLifecycleEventsEnabled', { enabled: true });
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await viewport(1440, 1000);
    await navigate(BASE);
    await load('#/classroom', { clear: true });

    // 1. 外壳：简版四栏导航、详细版七页、标签键盘与 hash 路由
    const navInfo = () => evaluate(`({ tabs: [...document.querySelectorAll('[role=tab]')].filter((t) => !t.hidden).map((t) => t.textContent.trim()), selected: document.querySelector('[role=tab][aria-selected=true]').id, hash: location.hash, edition: document.documentElement.dataset.edition, chosen: document.querySelector('[data-role=edition] [aria-checked=true]').textContent.trim() })`);
    const nav = await evaluate(`({ panels: document.querySelectorAll('[role=tabpanel]').length, appVersion: document.getElementById('app-version').textContent, paramsVersion: document.getElementById('app-version').textContent, versionUnified: !document.getElementById('version2'), footer: document.querySelector('.app-footer').innerText, toolbar: document.getElementById('toolbar').innerText, toolbarButtons: document.querySelectorAll('#toolbar button').length, theme: !!document.getElementById('btn-theme'), fontScale: [...document.querySelectorAll('[data-role=font-scale] select option')].map((o) => o.textContent.trim()).join() === '50%,75%,100%,150%,200%' && !document.querySelector('[data-role=font-scale] input, [data-role=font-scale] button'), removed: ['btn-projection', 'btn-export', 'btn-print', 'data-menu', 'btn-clear-data'].filter((id) => document.getElementById(id)) })`);
    assert.ok(nav.footer.includes('作者：bin-bash-dev') && nav.footer.includes('github.com/bin-bash-dev/ecological-footprint'));
    assert.strictEqual(nav.panels, 7); assert.strictEqual(nav.appVersion, APP_VERSION); assert.strictEqual(nav.paramsVersion, PARAMS_VERSION); assert.ok(nav.versionUnified);
    assert.ok(['字号', '100%', '跟随系统', '详细版', '简略版'].every((s) => nav.toolbar.includes(s)), '顶栏有字号、主题与版本切换：' + nav.toolbar);
    assert.strictEqual(nav.toolbarButtons, 3); assert.ok(nav.theme && nav.fontScale); assert.deepStrictEqual(nav.removed, []);
    const simpleNav = await navInfo();
    assert.deepStrictEqual(simpleNav, { tabs: ['课堂', '个人', '区域', '经济'], selected: 'tab-btn-classroom', hash: '#/classroom', edition: 'simple', chosen: '简略版' }, '默认简略版显示课堂、个人、区域、经济');
    const tabKeys = () => evaluate(`(async () => { const k = (key) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return new Promise((r) => setTimeout(r, 120)); }; document.getElementById('tab-btn-classroom').focus(); await k('ArrowRight'); const a = [location.hash, document.activeElement.id]; await k('End'); const b = [location.hash, document.activeElement.id]; await k('Home'); const c = [location.hash, document.activeElement.id, document.getElementById('tab-classroom').hidden]; return { a, b, c }; })()`);
    assert.deepStrictEqual(await tabKeys(), { a: ['#/personal', 'tab-btn-personal'], b: ['#/economy', 'tab-btn-economy'], c: ['#/classroom', 'tab-btn-classroom', false] }, '简略版方向键只在四个可见标签间移动');
    assert.strictEqual(await evaluate(`__efTest.edition('详细版')`), 'detailed');
    const detailedNav = await navInfo();
    assert.deepStrictEqual(detailedNav.tabs, ['课堂', '个人研究版', '区域', '经济', '算例复现', '参数库', '说明']);
    assert.deepStrictEqual(await tabKeys(), { a: ['#/personal', 'tab-btn-personal'], b: ['#/about', 'tab-btn-about'], c: ['#/classroom', 'tab-btn-classroom', false] });
    await go('params'); assert.strictEqual(await evaluate(`document.querySelector('[role=tab][aria-selected=true]').id`), 'tab-btn-params');
    await evaluate(`__efTest.edition('简略版')`); await sleep(350);
    assert.deepStrictEqual((await navInfo()).tabs, ['课堂', '个人', '区域', '经济'], '从详细版切回简略版回到课堂');
    await go('cases'); const deepLink = await navInfo();
    assert.deepStrictEqual([deepLink.selected, deepLink.edition, deepLink.chosen, deepLink.tabs.length], ['tab-btn-cases', 'detailed', '详细版', 7], '直接打开详细版页面自动切到详细版');
    await load('#/classroom'); assert.strictEqual((await navInfo()).edition, 'detailed');
    await evaluate(`__efTest.edition('简略版')`); await sleep(200); await load('#/classroom');
    const legacyScript = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'delete Object.hasOwn; window.__legacyHasOwnMissing = typeof Object.hasOwn === "undefined";' });
    const errorsBeforeLegacy = errors.length;
    let legacyWebView;
    try {
      await load('#/classroom', { clear: true });
      const classroomMounted = await evaluate(`document.getElementById('tab-classroom').children.length > 0`);
      const primaryStyle = await evaluate(`(() => { const b = [...document.querySelectorAll('#tab-classroom .btn-primary')].find((node) => node.offsetParent !== null); if (!b) return null; const s = getComputedStyle(b); return { text: b.textContent.trim(), color: s.color, backgroundColor: s.backgroundColor, backgroundImage: s.backgroundImage }; })()`);
      await go('regional');
      const regionalMounted = await evaluate(`location.hash === '#/regional' && document.getElementById('tab-regional').children.length > 0`);
      legacyWebView = await evaluate(`({ missingBeforeScripts: window.__legacyHasOwnMissing === true, hasOwnType: typeof Object.hasOwn, own: Object.hasOwn({ a: 1 }, 'a'), inherited: Object.hasOwn(Object.create({ a: 1 }), 'a') })`);
      legacyWebView.classroomMounted = classroomMounted; legacyWebView.regionalMounted = regionalMounted; legacyWebView.primaryStyle = primaryStyle;
    } finally {
      await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: legacyScript.identifier });
    }
    assert.deepStrictEqual([legacyWebView.missingBeforeScripts, legacyWebView.hasOwnType, legacyWebView.own, legacyWebView.inherited], [true, 'function', true, false], 'Object.hasOwn 缺失时应在业务脚本前补齐');
    assert.ok(legacyWebView.classroomMounted && legacyWebView.regionalMounted, '模拟 Chromium 92 缺少 Object.hasOwn 时课堂与区域主内容均挂载');
    assert.ok(legacyWebView.primaryStyle && ((legacyWebView.primaryStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' && legacyWebView.primaryStyle.backgroundColor !== 'transparent' && legacyWebView.primaryStyle.backgroundColor !== 'rgb(255, 255, 255)') || (legacyWebView.primaryStyle.backgroundImage && legacyWebView.primaryStyle.backgroundImage !== 'none')), '主按钮必须有非白且非透明的可见背景：' + JSON.stringify(legacyWebView.primaryStyle));
    assert.strictEqual(errors.length, errorsBeforeLegacy, '缺少原生 Object.hasOwn 时不应产生脚本异常或 console.error');
    pass('外壳：简略版四栏 / 详细版七页、方向键与 hash 路由、字号主题版本控件', { simple: simpleNav.tabs, detailed: detailedNav.tabs, deepLink: deepLink.selected, legacyWebView });

    // 2. 主题：三态循环、切换不重建问卷、偏好刷新后恢复
    await load('#/classroom', { clear: true });
    const themeStart = await evaluate(`document.documentElement.dataset.theme`);
    assert.strictEqual(themeStart, 'auto');
    const themeState = await evaluate(`(() => { document.querySelector('[data-role=classroom-lab-start]').click(); window.__themeNode = document.querySelector('.clab-setup'); window.__themeText = window.__themeNode.innerText; const out = [document.documentElement.dataset.theme]; for (let i = 0; i < 3; i++) { document.querySelector('#btn-theme').click(); out.push(document.documentElement.dataset.theme); } return { out, same: window.__themeNode === document.querySelector('.clab-setup'), textSame: window.__themeText === document.querySelector('.clab-setup').innerText }; })()`);
    assert.deepStrictEqual(themeState.out, ['auto', 'light', 'dark', 'auto']); assert.ok(themeState.same && themeState.textSame, '主题切换不重新挂载问卷');
    await evaluate(`document.querySelector('#btn-theme').click(); document.querySelector('#btn-theme').click(); EF.app.store.flush(); true`);
    assert.strictEqual(await evaluate(`document.documentElement.dataset.theme`), 'dark');
    assert.strictEqual(await evaluate(`JSON.parse(localStorage.getItem('ef-calculator/v1')).prefs.theme`), 'dark');
    await load('#/classroom');
    const darkAfter = await evaluate(`({ theme: document.documentElement.dataset.theme, label: document.querySelector('#btn-theme .btn-text').textContent, bg: getComputedStyle(document.body).backgroundColor })`);
    assert.strictEqual(darkAfter.theme, 'dark'); assert.strictEqual(darkAfter.label, '深色');
    await evaluate(`document.querySelector('#btn-theme').click(); true`); assert.strictEqual(await evaluate(`document.documentElement.dataset.theme`), 'auto');
    pass('主题：跟随系统 → 浅色 → 深色三态循环、切换不重挂问卷、偏好刷新后恢复', darkAfter);

    // 3. 全局字号：50 / 75 / 100 / 150 / 200 下拉五档，只改 --font-scale，根字号保持 100%
    await load('#/classroom', { clear: true });
    const fontState = `({ chosen: (() => { const sel = document.querySelector('[data-role=font-scale] select'); return sel.options[sel.selectedIndex].textContent.trim(); })(), scale: getComputedStyle(document.documentElement).getPropertyValue('--font-scale').trim(), html: getComputedStyle(document.documentElement).fontSize, body: parseFloat(getComputedStyle(document.body).fontSize) })`;
    const pickFont = (label) => evaluate(`(() => { const sel = document.querySelector('[data-role=font-scale] select'); sel.value = String(parseInt('${label}', 10)); sel.dispatchEvent(new Event('change', { bubbles: true })); EF.app.store.flush(); return true; })()`);
    const fontPair = (state) => [state.chosen, Number(state.scale)];
    const font0 = await evaluate(fontState);
    assert.deepStrictEqual(fontPair(font0), ['100%', 1]);
    await pickFont('50%'); const fontMin = await evaluate(fontState);
    assert.deepStrictEqual(fontPair(fontMin), ['50%', 0.5]); assert.ok(fontMin.body < font0.body);
    await pickFont('75%'); assert.deepStrictEqual(fontPair(await evaluate(fontState)), ['75%', 0.75]);
    await pickFont('200%');
    const font1 = await evaluate(`({ ...${fontState}, saved: JSON.parse(localStorage.getItem('ef-calculator/v1')).prefs.fontScale })`);
    assert.strictEqual(Number(font1.scale), 2); assert.strictEqual(font1.chosen, '200%'); assert.strictEqual(font1.saved, 200); assert.ok(font1.body > font0.body); assert.strictEqual(font1.html, font0.html, '根字号保持 100%');
    await load('#/classroom'); assert.strictEqual((await evaluate(fontState)).chosen, '200%');
    await evaluate(`(() => { EF.app.store.flush(); const s = JSON.parse(localStorage.getItem('ef-calculator/v1')); s.prefs.fontScale = 160; localStorage.setItem('ef-calculator/v1', JSON.stringify(s)); return true; })()`);
    await load('#/classroom'); const fontLegacy = await evaluate(fontState);
    assert.deepStrictEqual(fontPair(fontLegacy), ['150%', 1.5], '旧存档 160% 归到最近的 150% 档');
    await evaluate(`(() => { EF.app.store.flush(); const s = JSON.parse(localStorage.getItem('ef-calculator/v1')); s.prefs.fontScale = 'invalid'; localStorage.setItem('ef-calculator/v1', JSON.stringify(s)); return true; })()`);
    await load('#/classroom'); const fontInvalid = await evaluate(fontState);
    assert.deepStrictEqual(fontPair(fontInvalid), ['100%', 1], '非法字号存档回退到默认 100%');
    pass('全局字号：50 / 75 / 100 / 150 / 200 下拉五档、默认 100%、只改 --font-scale、根字号 100%、刷新恢复与旧存档归档', { font0, fontMin, font1, fontLegacy, fontInvalid });

    // 4. 简略课堂：点选吃法直接出结果 → 独立用电 → 综合比较与教师自定义能量
    await load('#/classroom', { clear: true });
    const classroomTheme = await evaluate(`(() => { for (let i = 0; i < 3 && document.documentElement.dataset.theme !== 'light'; i++) document.querySelector('#btn-theme').click(); return document.documentElement.dataset.theme; })()`);
    assert.strictEqual(classroomTheme, 'light', '课堂默认截图使用浅色主题');
    await load('#/classroom');
    const spIntro = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'); return { intro: !!v.querySelector('[data-role=classroom-lab-intro]'), method: v.querySelectorAll('[data-role=classroom-lab-method] li').length, start: v.querySelector('[data-role=classroom-lab-start]').textContent.trim(), text: v.innerText }; })()`);
    assert.ok(spIntro.intro && spIntro.start.includes('开始探究') && spIntro.text.includes('同样的能量'));
    assert.strictEqual(spIntro.method, 3); assert.ok(spIntro.text.includes('全球平均单产') && spIntro.text.includes('足球场'));
    await shotFull('00-classroom-default');
    await evaluate(`document.querySelector('[data-role=classroom-lab-start]').click(); true`);
    const spStep1 = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'); return { fields: [...v.querySelectorAll('[data-field]')].map((x) => x.dataset.field), opts: [...v.querySelectorAll('[data-field]')].map((x) => x.querySelectorAll('button').length), charts: v.querySelectorAll('.clab-result').length, asksPrediction: /预测|揭晓/.test(v.innerText), result: !!EF.app.results().classroomLab }; })()`);
    assert.deepStrictEqual(spStep1, { fields: ['viewedDiet'], opts: [3], charts: 0, asksPrediction: false, result: false });
    const spReference = await evaluate(`document.querySelector('[data-role=classroom-lab-reference]').innerText`);
    assert.ok(spReference.includes('2200 千卡/人·天') && spReference.includes('不区分男女') && spReference.includes('教学参考'));
    assert.ok(!spReference.includes('人均') && spReference.includes('不是统计调查均值'), '教师自定义前的参考卡应区分教学中点与统计均值');
    const spViews = await evaluate(`['rice', 'balanced', 'pork'].map((id) => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'), option = v.querySelector('[data-field=viewedDiet] [data-option-value=' + id + ']'); option.focus(); option.click(); const setup = v.querySelector('.clab-setup'); return { id, order: [setup.nextElementSibling, setup.nextElementSibling.nextElementSibling].map((n) => n.dataset.role), options: v.querySelectorAll('[data-field=viewedDiet] button').length, pressed: [...v.querySelectorAll('[data-field=viewedDiet] [aria-pressed=true]')].map((n) => n.dataset.optionValue), marked: [...v.querySelectorAll('.clab-result li[aria-current=true]')].map((n) => n.dataset.diet), focused: document.activeElement.dataset.optionValue, live: v.querySelector('[data-role=classroom-lab-live]').textContent === v.querySelector('[data-role=classroom-lab-diet-conclusion]').textContent }; })`);
    assert.deepStrictEqual(spViews, ['rice', 'balanced', 'pork'].map((id) => ({ id, order: ['classroom-lab-diet-gha', 'classroom-lab-diet-land'], options: 3, pressed: [id], marked: [id, id], focused: id, live: true })), '每次点选都在选项后直接给出足迹与土地两张图，选项与焦点保持不动');
    await sleep(150);
    const spReport = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'), r = EF.app.results().classroomLab.result; return { kind: r.kind, profile: r.profile.id, energy: r.energyKcalPerDay, diets: [...v.querySelectorAll('[data-role=classroom-lab-diet-gha] [data-diet]')].map((n) => n.dataset.diet), values: [...v.querySelectorAll('[data-metric=diet-annual]')].map((n) => Number(n.textContent)), expected: r.diets.map((d) => Number(d.annualGha.toPrecision(3))), conclusion: v.querySelector('[data-role=classroom-lab-diet-conclusion]').innerText, land: !!v.querySelector('[data-role=classroom-lab-diet-land]'), landText: v.querySelector('[data-role=classroom-lab-diet-land]').innerText, football: [...v.querySelectorAll('.clab-football')].map((n) => n.textContent), areaCount: r.diets.reduce((sum, d) => sum + d.landAreas.length, 0), input: EF.app.results().classroomLab.input }; })()`);
    assert.strictEqual(spReport.kind, 'simple-classroom-lab'); assert.strictEqual(spReport.profile, 'reference'); assert.strictEqual(spReport.energy, 2200);
    assert.deepStrictEqual(spReport.diets, ['balanced', 'rice', 'pork']); assert.deepStrictEqual(spReport.values, spReport.expected); assert.ok(spReport.land); assert.match(spReport.conclusion, /2200 千卡，猪肉供能（假想）的足迹最大，是米饭供能（假想）的 [\d.]+ 倍/);
    assert.strictEqual(spReport.football.length, spReport.areaCount); assert.ok(spReport.football.every((text) => text.includes('足球场')));
    assert.ok(spReport.landText.includes('渔场/内陆水域') && spReport.landText.includes('7140 平方米/个') && spReport.landText.includes('105 m×68 m'));
    const plotLabelSpread = await evaluate(`(() => { const tops = [...document.querySelectorAll('#tab-classroom [data-edition-view=simple] .clab-plots > li > strong')].filter((n) => n.offsetParent !== null).map((n) => n.getBoundingClientRect().top); return tops.length > 1 ? Math.max(...tops) - Math.min(...tops) : 0; })()`);
    assert.ok(plotLabelSpread < 1, '三个情景地块图的标签应横向对齐（包括不支持 subgrid 的旧浏览器）：' + plotLabelSpread);
    await sleep(850);
    await shotFull('16-classroom-lab'); await viewport(390, 844, true); await shotFull('18-classroom-lab-mobile'); await viewport(1440, 1000, false);
    await evaluate(`EF.app.store.flush(); true`);
    assert.strictEqual(await evaluate(`JSON.parse(localStorage.getItem('ef-calculator/v1')).classroomLab.viewedDiet`), 'pork');
    await evaluate(`document.querySelector('[data-role=classroom-lab-next]').click(); true`); await sleep(100);
    await evaluate(`document.querySelector('[data-field=electricityScale] [data-option-value="2"]').click(); true`);
    assert.strictEqual(await evaluate(`EF.app.results().classroomLab.result.electricity.year.kwh`), 1994);
    await evaluate(`document.querySelector('[data-field=electricityScale] [data-option-value="1"]').click(); true`);
    const spPower = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'), r = EF.core.classroomLab.electricityExperiment(1); return { cards: [...v.querySelectorAll('[data-role=classroom-lab-power] [data-period]')].map((n) => n.dataset.period), year: v.querySelector('[data-period=year]').innerText, expected: { co2: Math.round(r.year.co2Kg), forest: r.year.forestMu.toFixed(1), gha: r.year.gha.toFixed(3) }, text: v.innerText }; })()`);
    assert.deepStrictEqual(spPower.cards, ['one', 'day', 'year']); assert.ok(spPower.year.includes('997') && spPower.year.includes(String(spPower.expected.co2)) && spPower.year.includes(spPower.expected.forest) && spPower.year.includes(spPower.expected.gha)); assert.ok(spPower.text.includes('不是永久占用'));
    await evaluate(`document.querySelector('[data-role=classroom-lab-next]').click(); true`); await sleep(100);
    await evaluate(`document.querySelector('[data-field=selectedDiet] [data-option-value=rice]').click(); true`);
    const spCombined = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'), r = EF.app.results().classroomLab.result; return { total: Number(v.querySelector('[data-metric=combined-total]').textContent), expected: Number(r.combined.annualGha.toPrecision(3)), diet: r.combined.dietId, unit: v.querySelector('[data-role=classroom-lab-combined] .clab-total').textContent.trim(), text: v.querySelector('[data-role=classroom-lab-combined]').innerText }; })()`);
    assert.strictEqual(spCombined.total, spCombined.expected); assert.strictEqual(spCombined.diet, 'rice'); assert.ok(spCombined.text.includes('不能加进来')); assert.ok(spCombined.unit.includes('gha/人·年'));
    await evaluate(`document.querySelector('[data-role=classroom-lab-combined] [data-period=day]').click(); true`);
    assert.strictEqual(await evaluate(`EF.app.results().classroomLab.result.combined.dailyGha * 365`), await evaluate(`EF.app.results().classroomLab.result.combined.annualGha`));
    assert.ok((await evaluate(`document.querySelector('[data-role=classroom-lab-combined] .clab-total').textContent`)).includes('gha/人·日'));
    const custom = await evaluate(`(() => { const d = document.querySelector('[data-role=classroom-lab-teacher]'); d.open = true; const f = d.querySelector('[data-role=classroom-lab-custom-energy]'), i = f.querySelector('input'); i.value = '2300'; f.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); const r = EF.app.results().classroomLab.result; return { energy: r.energyKcalPerDay, custom: r.profile.custom, equal: r.diets.every((diet) => diet.dailyEnergyKcal === 2300), open: d.open, saved: EF.app.store.get('classroomLab').customEnergyKcal }; })()`);
    assert.deepStrictEqual(custom, { energy: 2300, custom: true, equal: true, open: true, saved: 2300 });
    await evaluate(`(() => { const f = document.querySelector('[data-role=classroom-lab-custom-energy]'); [...f.querySelectorAll('button')].find((b) => b.textContent.includes('恢复默认能量')).click(); return true; })()`);
    assert.strictEqual(await evaluate(`EF.app.results().classroomLab.result.energyKcalPerDay`), 2200);
    pass('简略课堂：统一高中生能量、三步介绍、点选吃法直接出足迹、三类饮食与足球场、独立用电、综合比较和教师自定义能量', { diets: spReport.values, football: spReport.football, power: spPower.expected, combined: spCombined.total });

    // 5. 简略课堂导出与打印：脚本接口仍读同一快照，重新开始清空实验
    const spExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then((d) => { window.print = () => {}; EF.app.printResult(); const p = document.getElementById('print-area').innerText; return { name: d.name, keys: Object.keys(d.data).length, kind: d.data.result.kind, total: d.data.result.total_gha, appVersion: d.data.appVersion, printed: p.includes('生态足迹计算结果 · 课堂') && p.includes('高中课堂探究') && p.includes('三种等能量饮食') && p.includes('足球场') && p.includes('105 m×68 m') && p.includes('年度生态足迹（gha/人·年）') && p.includes('森林吸收面积') && p.includes('数据来源与适用边界') && !p.includes('undefined') }; })`);
    assert.strictEqual(spExport.name, 'ecological-footprint-classroomLab.json'); assert.strictEqual(spExport.keys, 8); assert.strictEqual(spExport.kind, 'simple-classroom-lab'); assert.strictEqual(spExport.appVersion, APP_VERSION); assert.ok(spExport.printed);
    await evaluate(`document.querySelector('[data-role=classroom-lab-retake]').click(); true`); await sleep(100);
    const spRetake = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=simple]'); return { pressed: v.querySelectorAll('.clab-option[aria-pressed=true]').length, charts: v.querySelectorAll('.clab-result').length, result: !!EF.app.results().classroomLab, input: EF.core.classroomLab.normalizeInput(EF.app.store.get('classroomLab')) }; })()`);
    assert.strictEqual(spRetake.pressed, 0); assert.strictEqual(spRetake.charts, 0); assert.strictEqual(spRetake.result, false); assert.deepStrictEqual(spRetake.input, { ...ClassroomLab.DEFAULT_INPUT });
    pass('简略课堂导出与打印：同一快照、八个顶层字段、重新开始清空', spExport);

    // 6. 简略个人（独立恢复）：入口 → 三步选项问卷 → 建议置顶的紧凑报告 → 重新填写清空
    {
    await load('#/personal', { clear: true });
    const spIntro = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'); return { intro: !!v.querySelector('[data-role=simple-personal-intro]'), start: v.querySelector('[data-role=simple-personal-start]').textContent.trim(), text: v.innerText }; })()`);
    assert.ok(spIntro.intro && spIntro.start.includes('进入问卷') && spIntro.text.includes('测测你的年度生态足迹'));
    await evaluate(`document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-start]').click(); true`);
    const spStep1 = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'); const g = [...v.querySelectorAll('[data-field]')]; return { step: v.querySelector('.sp-quiz-card').dataset.step, keys: g.map((x) => x.dataset.field), opts: g.map((x) => x.querySelectorAll('button').length) }; })()`);
    assert.deepStrictEqual(spStep1.keys, ['grain', 'vegetables', 'fruit', 'meat', 'fish']); assert.deepStrictEqual(spStep1.opts, [5, 5, 5, 5, 5]);
    await evaluate(`document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-next]').click(); true`); await sleep(100);
    assert.ok(await evaluate(`document.querySelector('.toast') && document.querySelector('.toast').innerText.includes('请先完成本页选项')`), '未选完不能进入下一步');
    await evaluate(`__efTest.closeToasts(); document.querySelectorAll('#tab-personal [data-edition-view=simple] [data-field]').forEach((g) => { const pick = g.dataset.field === 'meat' ? 3 : g.dataset.field === 'fish' ? 4 : 2; g.querySelectorAll('button')[pick].click(); }); document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-next]').click(); true`); await sleep(100);
    const spStep2 = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'); const g = [...v.querySelectorAll('[data-field]')]; return { keys: g.map((x) => x.dataset.field), opts: g.map((x) => x.querySelectorAll('button').length), step: v.querySelector('.sp-quiz-card').dataset.step }; })()`);
    assert.deepStrictEqual(spStep2.keys, ['commute', 'longMode']); assert.deepStrictEqual(spStep2.opts, [5, 4]); assert.strictEqual(spStep2.step, 'commute');
    await evaluate(`document.querySelector('#tab-personal [data-edition-view=simple] [data-field=commute] [data-option-value=gasoline]').click(); document.querySelector('#tab-personal [data-edition-view=simple] [data-field=longMode] [data-option-value=air]').click(); document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-next]').click(); true`); await sleep(100);
    const spStep3 = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'); const g = [...v.querySelectorAll('[data-field]')]; return { keys: g.map((x) => x.dataset.field), opts: g.map((x) => x.querySelectorAll('button').length), step: v.querySelector('.sp-quiz-card').dataset.step }; })()`);
    assert.deepStrictEqual(spStep3.keys, ['monthlyKWh', 'monthlyWaterM3']); assert.deepStrictEqual(spStep3.opts, [5, 5]); assert.strictEqual(spStep3.step, 'energy');
    await evaluate(`document.querySelectorAll('#tab-personal [data-edition-view=simple] [data-field]').forEach((g) => g.querySelectorAll('button')[3].click()); document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-submit]').click(); true`); await sleep(300);
    const spReport = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'), p = v.querySelector('#simple-personal-result'), r = EF.app.results().simplePersonal.result; return { pane: !!p, adviceFirst: !!p && p.firstElementChild.className.includes('sp-advice-top'), main: !!v.querySelector('.sp-report-main'), total: Number(v.querySelector('[data-metric=total]').textContent), expected: Number(r.total_gha.toFixed(3)), kind: r.kind, diagram: v.querySelectorAll('[data-footprint-diagram]').length, advice: v.innerText.includes('个性化改进建议'), retake: !!v.querySelector('[data-role=simple-personal-retake]') }; })()`);
    assert.ok(spReport.pane && spReport.adviceFirst && spReport.main && spReport.advice && spReport.retake); assert.strictEqual(spReport.total, spReport.expected); assert.strictEqual(spReport.kind, 'simple-personal'); assert.strictEqual(spReport.diagram, 1);
    assert.strictEqual(await evaluate(`!!JSON.parse(localStorage.getItem('ef-calculator/v1')).simplePersonal`), true);
    await sleep(300);
    await shotFull('16-simple-personal');
    await viewport(390, 844, true); await shotFull('18-simple-personal-mobile'); await viewport(1440, 1000, false);
    const spApply = await evaluate(`(() => {
      const v = document.querySelector('#tab-personal [data-edition-view=simple]');
      const beforeEntry = EF.app.results().simplePersonal;
      const cards = [...v.querySelectorAll('[data-role=simple-personal-advice] [data-advice-id]')].map((item) => ({ id: item.dataset.adviceId, action: !!item.querySelector('button') }));
      v.querySelector('[data-role=simple-personal-advice] [data-advice-id=meat] button').click();
      const afterEntry = EF.app.results().simplePersonal;
      EF.app.store.flush();
      const toast = document.querySelector('#toast-region .toast:last-child');
      const saved = JSON.parse(localStorage.getItem('ef-calculator/v1')).simplePersonal;
      return { cards, before: beforeEntry.result.total_gha, after: afterEntry.result.total_gha, beforeMeat: beforeEntry.input.meat, afterMeat: afterEntry.input.meat, storedMeat: saved.meat, toast: toast ? toast.innerText : '', live: v.querySelector('[data-role=simple-personal-live]').textContent };
    })()`);
    assert.ok(spApply.cards.some((card) => card.id === 'meat' && card.action));
    assert.ok(spApply.cards.some((card) => card.id === 'ref' && card.action));
    assert.ok(spApply.after < spApply.before, '点击建议后估算足迹应立即下降');
    assert.deepStrictEqual([spApply.beforeMeat, spApply.afterMeat, spApply.storedMeat], [1.5, 1, 1]);
    assert.match(spApply.toast, /已应用.*适当减少畜肉频率/);
    assert.match(spApply.live, /已应用.*适当减少畜肉频率/);
    const spAdviceUndo = await evaluate(`(() => {
      const v = document.querySelector('#tab-personal [data-edition-view=simple]');
      const beforeEntry = EF.app.results().simplePersonal;
      const fishButton = v.querySelector('[data-role=simple-personal-advice] [data-advice-id=fish] button');
      if (!fishButton) return { missingFish: true };
      fishButton.click();
      const appliedEntry = EF.app.results().simplePersonal;
      const pending = [...document.querySelectorAll('#toast-region .toast-action')];
      const pendingState = { count: pending.length, text: pending.length ? pending[0].closest('.toast').innerText : '' };
      pending[0].click();
      EF.app.store.flush();
      const restoredEntry = EF.app.results().simplePersonal;
      const saved = JSON.parse(localStorage.getItem('ef-calculator/v1')).simplePersonal;
      return {
        before: beforeEntry.result.total_gha, applied: appliedEntry.result.total_gha, restored: restoredEntry.result.total_gha,
        beforeFish: beforeEntry.input.fish, appliedFish: appliedEntry.input.fish, restoredFish: restoredEntry.input.fish,
        appliedMeat: appliedEntry.input.meat, restoredMeat: restoredEntry.input.meat, savedFish: saved.fish, savedMeat: saved.meat,
        pending: pendingState, toast: document.querySelector('#toast-region .toast:last-child').innerText,
        focusAdvice: document.activeElement.closest('[data-advice-id]') ? document.activeElement.closest('[data-advice-id]').dataset.adviceId : ''
      };
    })()`);
    assert.ok(!spAdviceUndo.missingFish, '应用畜肉建议后仍应能应用海鲜建议');
    assert.ok(spAdviceUndo.applied < spAdviceUndo.before, '再次应用建议后足迹应继续下降');
    assert.strictEqual(spAdviceUndo.restored, spAdviceUndo.before, '撤销只恢复本次应用前的状态');
    assert.deepStrictEqual([spAdviceUndo.beforeFish, spAdviceUndo.appliedFish, spAdviceUndo.restoredFish], [2, 1, 2]);
    assert.deepStrictEqual([spAdviceUndo.appliedMeat, spAdviceUndo.restoredMeat, spAdviceUndo.savedMeat, spAdviceUndo.savedFish], [1, 1, 1, 2]);
    assert.strictEqual(spAdviceUndo.pending.count, 1, '连续应用建议时只保留最新一次撤销入口');
    assert.match(spAdviceUndo.pending.text, /已应用.*合理搭配水产品/);
    assert.match(spAdviceUndo.toast, /已撤销.*合理搭配水产品/);
    assert.strictEqual(spAdviceUndo.focusAdvice, 'fish', '撤销后焦点回到恢复的建议卡');
    const spApplyAll = await evaluate(`(() => {
      const v = document.querySelector('#tab-personal [data-edition-view=simple]');
      const beforeEntry = EF.app.results().simplePersonal;
      const button = v.querySelector('[data-role=simple-personal-advice] [data-advice-id=ref] button');
      if (!button) return { missing: true };
      button.click();
      const after = EF.app.results().simplePersonal;
      return { before: beforeEntry.result.total_gha, after: after.result.total_gha, commute: after.input.commute, longMode: after.input.longMode, fish: after.input.fish, power: after.input.monthlyKWh, water: after.input.monthlyWaterM3, undoActions: document.querySelectorAll('#toast-region .toast-action').length };
    })()`);
    assert.ok(!spApplyAll.missing, '对比建议应提供一次应用入口');
    assert.ok(spApplyAll.after < spApplyAll.before, '应用全部建议后足迹应继续下降');
    assert.deepStrictEqual([spApplyAll.commute, spApplyAll.longMode, spApplyAll.fish, spApplyAll.power, spApplyAll.water], ['bus', 'hsr', 1, ClassroomCore.ELECTRICITY_LEVELS[2].monthlyKWh, SimpleCore.WATER_LEVELS[2].monthlyWaterM3]);
    assert.strictEqual(spApplyAll.undoActions, 1, '应用全部建议后只提供一个最新撤销入口');
    pass('简略个人：入口、三步选项问卷、缺项拦截、建议置顶报告、整卡点击直接应用与独立存档', { total: spReport.total, applied: spApplyAll.after, kind: spReport.kind });

    // 7. 简略个人导出与打印：脚本接口仍读同一快照
    const spExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then((d) => { window.print = () => {}; EF.app.printResult(); const p = document.getElementById('print-area').innerText; return { name: d.name, keys: Object.keys(d.data).length, kind: d.data.result.kind, total: d.data.result.total_gha, appVersion: d.data.appVersion, printed: p.includes('生态足迹计算结果 · 个人') && p.length > 100 && p.includes('gha') && !p.includes('undefined') }; })`);
    assert.strictEqual(spExport.name, 'ecological-footprint-simplePersonal.json'); assert.strictEqual(spExport.keys, 8); assert.strictEqual(spExport.kind, 'simple-personal'); assert.strictEqual(spExport.appVersion, APP_VERSION); assert.ok(spExport.printed);
    await go('classroom');
    await evaluate(`document.querySelector('#tab-classroom [data-edition-view=simple] [data-role=classroom-lab-start]').click(); document.querySelector('#tab-classroom [data-edition-view=simple] [data-field=viewedDiet] [data-option-value=pork]').click(); true`);
    const isolated = await evaluate(`({ personalKind: EF.app.results().simplePersonal?.result.kind, personalTotal: EF.app.results().simplePersonal?.result.total_gha, classroomKind: EF.app.results().classroomLab?.result.kind })`);
    assert.deepStrictEqual(isolated, { personalKind: 'simple-personal', personalTotal: spExport.total, classroomKind: 'simple-classroom-lab' });
    const duplicateIds = await evaluate(`(() => { const ids = [...document.querySelectorAll('[id^=simple-personal], [id^=classroom-lab]')].map((n) => n.id); return ids.filter((id, i) => ids.indexOf(id) !== i); })()`);
    assert.deepStrictEqual(duplicateIds, [], '个人和课堂同时挂载时不得复用 DOM id');
    await go('personal'); await evaluate(`__efTest.edition('详细版'); true`);
    assert.strictEqual(await evaluate(`document.querySelector('#tab-personal [data-edition-view=detailed]').hidden`), false);
    await evaluate(`__efTest.edition('简略版'); true`);
    assert.strictEqual(await evaluate(`document.querySelector('#tab-personal [data-edition-view=simple] #simple-personal-result') !== null`), true);
    assert.deepStrictEqual(await evaluate(`({ personal: EF.app.results().simplePersonal.result.kind, classroom: EF.app.results().classroomLab.result.kind })`), { personal: 'simple-personal', classroom: 'simple-classroom-lab' });
    await evaluate(`document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-retake]').click(); true`); await sleep(100);
    const spRetake = await evaluate(`(() => { const v = document.querySelector('#tab-personal [data-edition-view=simple]'); return { step: v.querySelector('.sp-quiz-card').dataset.step, pressed: v.querySelectorAll('.sp-opt-btn[aria-pressed=true]').length, undoActions: document.querySelectorAll('#toast-region .toast-action').length }; })()`);
    assert.deepStrictEqual(spRetake, { step: 'food', pressed: 0, undoActions: 0 }, '重新填写清空全部原答案并关闭旧撤销入口');
    await evaluate(`EF.app.store.flush(); const s = JSON.parse(localStorage.getItem('ef-calculator/v1')); s.simplePersonal = { schema: 2, profileId: 'female', prediction: 'pork', revealed: true }; delete s.classroomLab; localStorage.setItem('ef-calculator/v1', JSON.stringify(s)); true`);
    await load('#/personal');
    const migrated = await evaluate(`({ classroom: EF.app.store.get('classroomLab')?.profileId, schema: EF.app.store.get('classroomLab')?.schema, personalKeys: Object.keys(EF.app.store.get('simplePersonal') || {}).length, oldReport: !!document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-view-last]') })`);
    assert.deepStrictEqual(migrated, { classroom: 'reference', schema: 4, personalKeys: 0, oldReport: false });
    await evaluate(`EF.app.store.flush(); const s = JSON.parse(localStorage.getItem('ef-calculator/v1')); s.simplePersonal = { input: { schema: 2, profileId: 'male', prediction: 'rice', revealed: true } }; delete s.classroomLab; localStorage.setItem('ef-calculator/v1', JSON.stringify(s)); true`);
    await load('#/personal');
    const wrappedMigrated = await evaluate(`({ classroom: EF.app.store.get('classroomLab')?.profileId, schema: EF.app.store.get('classroomLab')?.schema, personalKeys: Object.keys(EF.app.store.get('simplePersonal') || {}).length, oldReport: !!document.querySelector('#tab-personal [data-edition-view=simple] [data-role=simple-personal-view-last]') })`);
    assert.deepStrictEqual(wrappedMigrated, { classroom: 'reference', schema: 4, personalKeys: 0, oldReport: false }, '包装的旧课堂存档同样迁入并升级为统一参考');
    pass('简略个人导出与打印：同一快照、课堂结果隔离、双模式路由、存档迁移与重新填写清空', { ...spExport, isolated, migrated });
    }

    // 8. 简略区域：城市年度、三组图、人数保护与政策情景
    await load('#/regional', { clear: true });
    const sr0 = await evaluate(`(() => { const v = document.querySelector('#tab-regional [data-edition-view=simple]'), r = EF.app.results().regional.result; return { fields: [...v.querySelectorAll('[data-field]')].map((x) => x.dataset.field), charts: [...v.querySelectorAll('[data-chart]')].map((x) => x.dataset.chart), year: r.year, residents: r.residents, kind: r.kind, ef: r.ef.gha, text: v.innerText }; })()`);
    assert.deepStrictEqual(sr0.fields, ['city', 'year', 'residents', 'grain', 'vegetables', 'fruit', 'meat', 'fish', 'commute', 'longMode', 'monthlyKWh', 'monthlyWaterM3', 'cleanEnergyPct', 'industrySavePct', 'landRecyclePct', 'ecoRestorePct']);
    assert.deepStrictEqual(sr0.charts, ['footprint-composition', 'supply-demand', 'energy', 'deficit-pie']); assert.strictEqual(sr0.kind, 'simple-regional');
    assert.ok(sr0.text.includes('三明 2020 · 论文原表人均生态足迹构成（约 2.534 gha/人·年）') && sr0.text.indexOf('人均生态足迹构成') < sr0.text.indexOf('居民生活调整'), '城市年份下方应先展示人均生态足迹构成，再进入居民生活调整');
    const srColorFallbacks = await evaluate(`(() => { const bars = [...document.querySelectorAll('#tab-regional [data-edition-view=simple] .srg-comp-bar')].filter((n) => n.offsetParent !== null).map((n) => getComputedStyle(n).backgroundColor); const probe = document.createElement('span'); probe.style.transition = 'none'; probe.className = 'fd-seg'; document.body.appendChild(probe); const plain = getComputedStyle(probe).backgroundColor; probe.className = 'fd-seg is-done'; const done = getComputedStyle(probe).backgroundColor; probe.remove(); return { bars, plain, done }; })()`);
    assert.ok(srColorFallbacks.bars.length >= 3 && srColorFallbacks.bars.every((color) => color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent'), '区域构成条形图所有行都必须有非透明颜色：' + JSON.stringify(srColorFallbacks.bars));
    assert.notStrictEqual(srColorFallbacks.done, srColorFallbacks.plain, '进度条已完成分段颜色必须区别于未完成分段');
    assert.ok(['六类土地供需对照（EF vs BC · 教学情景）', '能源足迹 · 全市分项构成（教学情景）', '生态赤字来源占比（教学情景）', '城市基础转型（政策情景）', '不可直接相减', '不是当地当年实测或历史重建', '生态足迹 EF 构成（不是承载力）', '城市基础 EF', '个人可调 EF'].every((s) => sr0.text.includes(s)));
    assert.ok(sr0.text.includes('不随核算人数或个人、政策参数变化') && /总 EF = 人均 EF 3\.378 gha\/人·年 × 核算人数 2,490,000 人 = 841\.2 万 gha\/年/.test(sr0.text), '论文图须标人均且不随人数变化，结果卡须展示总 EF 与人均 EF、人数的关系');
    const regionSlot = await evaluate(`(() => { const simple = EF.app.store.get('simpleRegional'); EF.app.store.save('regional', { ...simple, year: 2023 }); EF.app.store.flush(); return { year: simple.year }; })()`);
    await load('#/regional');
    const regionRestored = await evaluate(`({ year: EF.app.results().regional.result.year })`);
    assert.strictEqual(regionRestored.year, regionSlot.year, '简略区域只恢复 simpleRegional，不读取详细版 regional');
    await evaluate(`EF.app.store.save('regional', {}); EF.app.store.flush(); true`);
    await evaluate(`(() => { const s = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=year] select'); s.value = '2023'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(500);
    assert.strictEqual(await evaluate(`EF.app.results().regional.result.year`), 2023);
    assert.strictEqual(await evaluate(`(() => { const s = document.querySelector('#tab-regional [data-edition-view=simple] [data-role=simple-footprint-composition]'); return !s.querySelector('[data-chart]') && s.innerText.includes('暂无文献刊载的分项人均足迹'); })()`), true, '三明 2023 无刊载分项时显示缺项，不补值');
    await evaluate(`window.__srBefore = JSON.stringify(EF.app.results().regional); (() => { const i = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=residents] input'); i.value = '0'; i.dispatchEvent(new Event('input', { bubbles: true })); })(); true`); await sleep(300);
    assert.strictEqual(await evaluate(`window.__srBefore === JSON.stringify(EF.app.results().regional)`), true, '无效人数不得发布新快照');
    await evaluate(`(() => { const i = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=residents] input'); i.value = '1000000'; i.dispatchEvent(new Event('input', { bubbles: true })); const f = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=grain] input'); f.value = '2'; f.dispatchEvent(new Event('input', { bubbles: true })); f.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(500);
    const srAdj = await evaluate(`({ residents: EF.app.results().regional.result.residents, grain: EF.app.results().regional.input.personal.grain })`);
    assert.strictEqual(srAdj.residents, 1000000); assert.strictEqual(srAdj.grain, 2);
    const srScenario = await evaluate(`(() => { const v = document.querySelector('#tab-regional [data-edition-view=simple]'); const b = [...v.querySelectorAll('button')].find((x) => x.textContent.trim() === '个人 + 城市综合转型'); b.click(); return v.innerText.includes('综合转型'); })()`); assert.ok(srScenario);
    await evaluate(`document.querySelector('[data-role=simple-regional-reset]').click(); true`); await sleep(200); assert.strictEqual(await evaluate(`EF.app.results().regional.result.year`), 2020);
    await evaluate(`(() => { const i = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=residents] input'); i.value = '0'; i.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`); await sleep(350);
    await evaluate(`(() => { const s = document.querySelector('#tab-regional [data-edition-view=simple] [data-field=city] select'); s.value = 'changting'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`); await sleep(400);
    const srPaper = await evaluate(`(() => { const v = document.querySelector('#tab-regional [data-edition-view=simple]'), r = EF.app.results().regional.result, p = EF.core.simple.publishedFootprint('changting', 2003), s = EF.core.simple.regional({ city: r.city, year: r.year }); return { resultKind: r.kind, snapshotTotal: r.total, year: r.year, city: r.city, scenarioEf: s.ef.per_capita, paper: p.total, hero: Number(v.querySelector('[data-role=simple-ef-hero] [data-metric=primary-ef]').textContent), heroText: v.querySelector('[data-role=simple-ef-hero]').innerText, displayBasis: v.querySelector('[data-role=simple-ef-hero]').dataset.displayBasis, fields: [...v.querySelectorAll('[data-field]')].map((x) => x.dataset.field), pressed: [...v.querySelectorAll('.srg-basis-btn')].map((x) => x.getAttribute('aria-pressed')), resultHidden: v.querySelector('.srg-result').hidden, localCard: !!v.querySelector('.srg-local-evidence'), chartBasis: v.querySelector('[data-role=simple-footprint-composition]').dataset.accountingBasis, text: v.innerText }; })()`);
    assert.deepStrictEqual([srPaper.resultKind, srPaper.snapshotTotal, srPaper.year, srPaper.city, srPaper.scenarioEf, srPaper.paper, srPaper.hero, srPaper.displayBasis, srPaper.resultHidden, srPaper.localCard], ['simple-regional-paper', 1.318, 2003, 'changting', 1.0333, 1.318, 1.318, 'paper', true, false], '长汀默认发布并只展示论文原表，隐藏会随输入变化的教学情景结果');
    assert.deepStrictEqual(srPaper.fields, ['city', 'year']); assert.deepStrictEqual(srPaper.pressed, ['true', 'false']); assert.strictEqual(srPaper.chartBasis, 'published-paper-table');
    assert.ok(srPaper.heroText.includes('生态足迹 EF') && srPaper.heroText.includes('1.318') && srPaper.heroText.includes('gha/人·年'));
    assert.ok(srPaper.text.includes('长汀 2003 · 论文原表人均生态足迹构成（约 1.318 gha/人·年）') && srPaper.text.includes('不随核算人数或个人、政策参数变化') && srPaper.text.includes('不可直接相减'));
    assert.ok(!srPaper.text.includes('总 EF = 人均 EF') && !srPaper.text.includes('BC 使用所选地区土地底表'));
    assert.ok(!/低可信度估算|当地数据与覆盖缺口/.test(srPaper.text), '界面不出现旧可信度标签，也不显示已移除的证据缺口卡');
    const srPaperExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => { window.print = () => {}; EF.app.printResult(); const p = document.getElementById('print-area').innerText; return { kind: data.result.kind, total: data.result.total, basis: data.input.displayBasis, items: data.result.items.map((x) => x.value), printed: p.includes('区域（简略版 · 论文原表）') && p.includes('1.318') && p.includes('gha/人·年') && p.includes('牧草地') && p.includes('独立口径') && !p.includes('undefined') && !p.includes('1.033') }; })`);
    assert.deepStrictEqual(srPaperExport, { kind: 'simple-regional-paper', total: 1.318, basis: 'paper', items: [0.559, 0.403, 0.17, 0.141, 0.044, 0.003], printed: true }, '论文视图导出和打印同一份静态快照，不夹带教学情景结果');
    await evaluate(`document.querySelector('[data-role=simple-basis-scenario]').click(); true`); await sleep(500);
    const srBasis = await evaluate(`(() => { const v = document.querySelector('#tab-regional [data-edition-view=simple]'), r = EF.app.results().regional.result, p = EF.core.simple.publishedFootprint('changting', 2003), pane = v.querySelector('.srg-result'), css = getComputedStyle(pane); window.__publishedBefore = JSON.stringify(p); window.__scenarioBefore = r.ef.per_capita; return { year: r.year, ef: r.ef.per_capita, paper: p.total, basis: r.accounting.basis, paperBasis: p.accounting.basis, displayBasis: v.querySelector('[data-role=simple-ef-hero]').dataset.displayBasis, heroText: v.querySelector('[data-role=simple-ef-hero]').innerText, fields: [...v.querySelectorAll('[data-field]')].map((x) => x.dataset.field), pressed: [...v.querySelectorAll('.srg-basis-btn')].map((x) => x.getAttribute('aria-pressed')), resultHidden: pane.hidden, localCard: !!v.querySelector('.srg-local-evidence'), overflowY: css.overflowY, resultScroll: pane.scrollHeight, resultClient: pane.clientHeight, pageScroll: document.documentElement.scrollHeight > innerHeight, summaryBasis: v.querySelector('.srg-summary [data-accounting-basis]').dataset.accountingBasis, chartBasis: v.querySelector('[data-role=simple-footprint-composition]').dataset.accountingBasis, text: v.innerText }; })()`);
    assert.deepStrictEqual([srBasis.year, srBasis.ef, srBasis.paper, srBasis.basis, srBasis.paperBasis, srBasis.displayBasis, srBasis.resultHidden, srBasis.localCard, srBasis.summaryBasis, srBasis.chartBasis], [2003, 1.0333, 1.318, 'national-account-local-adjusted', 'published-paper-table', 'scenario', false, false, 'national-account-local-adjusted', 'published-paper-table']);
    assert.deepStrictEqual(srBasis.fields, ['city', 'year', 'residents', 'grain', 'vegetables', 'fruit', 'meat', 'fish', 'commute', 'longMode', 'monthlyKWh', 'monthlyWaterM3', 'cleanEnergyPct', 'industrySavePct', 'landRecyclePct', 'ecoRestorePct']); assert.deepStrictEqual(srBasis.pressed, ['false', 'true']);
    assert.ok(srBasis.heroText.includes('互动估算 · 全市') && srBasis.heroText.includes('50.9 万') && srBasis.heroText.includes('gha/年'));
    assert.ok(srBasis.text.includes('长汀 2003 · 论文原表人均生态足迹构成（约 1.318 gha/人·年）') && srBasis.text.includes('不可直接相减') && srBasis.text.includes('BC 使用所选地区土地底表与中国 2003 年账户综合系数'));
    assert.match(srBasis.text, /总 EF = 人均 EF 1\.033 gha\/人·年 × 核算人数 492,370 人 = 50\.9 万 gha\/年/); assert.ok(srBasis.text.includes("全国人均为 1.922"));
    assert.ok(srBasis.text.includes('按当地活动量校正的总 EF（估算，非实测）') && !/低可信度估算|当地数据与覆盖缺口/.test(srBasis.text));
    assert.deepStrictEqual([srBasis.overflowY, srBasis.resultScroll, srBasis.resultClient, srBasis.pageScroll], ['visible', srBasis.resultClient, srBasis.resultClient, true], '简略区域只保留页面外层滚动条');
    const srScenarioExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ kind: data.result.kind, ef: data.result.ef.per_capita, basis: data.input.displayBasis }))`);
    assert.deepStrictEqual(srScenarioExport, { kind: 'simple-regional', ef: 1.0333, basis: 'scenario' }, '切回互动估算后导出同一份教学情景快照');
    await evaluate(`(() => { const v = document.querySelector('#tab-regional [data-edition-view=simple]'); const b = [...v.querySelectorAll('button')].find((x) => x.textContent.trim() === '个人 + 城市综合转型'); b.click(); return true; })()`); await sleep(400);
    assert.strictEqual(await evaluate(`JSON.stringify(EF.core.simple.publishedFootprint('changting', 2003)) === window.__publishedBefore && EF.app.results().regional.result.ef.per_capita !== window.__scenarioBefore`), true, '政策和个人输入只改变教学情景，不改变论文原表');
    pass('简略区域：城市年度、三组图、人数缩放与无效保护、政策情景、恢复默认', { start: [sr0.year, sr0.residents, sr0.ef], adjusted: srAdj });

    // 7. 详细版个人（高中课堂）：入口 → 三步选项问卷 → 完整报告
    await load('#/classroom', { clear: true }); await evaluate(`__efTest.edition('详细版')`); await sleep(200);
    const dcIntro = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=detailed]'); return { intro: !!v.querySelector('[data-role=classroom-intro]'), start: !!v.querySelector('[data-role=classroom-start]'), text: v.innerText }; })()`);
    assert.ok(dcIntro.intro && dcIntro.start && dcIntro.text.includes('高中课堂详细版生态足迹问卷'));
    await evaluate(`document.querySelector('[data-role=classroom-start]').click(); true`); await sleep(200);
    const dc1 = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=detailed]'); return { fields: [...v.querySelectorAll('[data-field]')].map((x) => x.dataset.field), text: v.innerText.slice(0, 1000) }; })()`);
    assert.deepStrictEqual(dc1.fields, ['area', 'grain', 'vegetables', 'fruit', 'meat', 'poultry', 'eggs', 'milk', 'fish', 'oilSugar']); assert.ok(dc1.text.includes('第 1 步'));
    const dcNext = () => evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=detailed]'); const b = [...v.querySelectorAll('button')].find((x) => x.textContent.trim() === '下一步'); b.click(); return true; })()`);
    await dcNext(); await sleep(150); assert.ok((await evaluate(`document.querySelector('#tab-classroom [data-edition-view=detailed]').innerText`)).includes('第 2 步'));
    await dcNext(); await sleep(150); assert.ok((await evaluate(`document.querySelector('#tab-classroom [data-edition-view=detailed]').innerText`)).includes('第 3 步'));
    await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=detailed]'); [...v.querySelectorAll('button')].find((x) => x.textContent.includes('提交并生成详细报告')).click(); return true; })()`); await sleep(500);
    const dcReport = await evaluate(`(() => { const v = document.querySelector('#tab-classroom [data-edition-view=detailed]'), r = EF.app.results().classroom.result; return { text: v.innerText, direct: Number(v.querySelector('[data-metric=direct]').textContent), expected: Number(r.direct_gha.toFixed(3)), kind: r.kind, diagram: v.querySelectorAll('[data-footprint-diagram]').length, reset: !!v.querySelector('[data-role=classroom-reset]') }; })()`);
    assert.ok(dcReport.text.includes('我的可核算足迹') && dcReport.text.includes('按教材六类看') && dcReport.text.includes('生态足迹示意图') && dcReport.text.includes('试一试：有限行动')); assert.strictEqual(dcReport.direct, dcReport.expected); assert.strictEqual(dcReport.kind, 'classroom'); assert.ok(dcReport.diagram >= 1 && dcReport.reset);
    pass('详细版个人（高中课堂）：入口、三步选项问卷、可核算足迹与教材六类完整报告', { direct: dcReport.direct, diagram: dcReport.diagram });

    // 8. 经济页：长汀案例、探究器滑杆与结论块
    await go('economy'); await sleep(300);
    const ec0 = await evaluate(`(() => { const v = document.querySelector('#tab-economy [data-edition-view=detailed]'); return { text: v.innerText, chapters: [...v.querySelectorAll('.econ-chapter-title')].map((n) => n.textContent.trim()), caseCell: v.querySelector('.econ-matrix .is-case').textContent, cells: v.querySelectorAll('.econ-matrix td').length, topCards: [...v.querySelector('.econ-chapter').querySelectorAll('.card-head h3')].map((n) => n.textContent.trim()), ranges: [...v.querySelectorAll('input[type=range]')].filter((x) => x.offsetParent !== null).length, svg: v.querySelectorAll('svg').length, highlightFull: (() => { const h = v.querySelector('.econ-highlight-card').getBoundingClientRect(); return h.width >= v.getBoundingClientRect().width - 24; })() }; })()`);
    assert.ok(['万元 GDP 生态足迹主要影响因素探究', '生态盈亏 × 生态效率', '长汀“过去 vs. 现在”方式与效率对比'].every((s) => ec0.text.includes(s)));
    assert.deepStrictEqual(ec0.chapters, ['生态承载力有限，2000—2005 年生态足迹上升', '生态足迹从哪里来？', '哪些因素影响万元 GDP 生态足迹？', '长汀怎么做，2025 年取得了什么成果？'], '承载力 → 构成 → 影响因素 → 措施成果');
    assert.deepStrictEqual(ec0.topCards, ['生态盈亏 × 生态效率']);
    assert.ok(ec0.cells === 4 && ec0.caseCell.includes('长汀 · 2003') && ec0.text.includes('长汀在 2000—2005 年均为赤字'));
    assert.ok(!ec0.text.includes('生态足迹提高不可避免') && ec0.text.includes('劳动力向二、三产业转移'));
    assert.ok(!ec0.text.includes('仅凭足迹表不能判定') && !ec0.text.includes('肉蛋吃得更多'));
    assert.ok(ec0.text.includes('人均 GDP · 当年价'));
    assert.ok(ec0.text.includes('推断：模拟中，足迹占比最高的产业从一产（57.3%）变为二产（59.1%）。') && ec0.text.includes('生态赤字过大')); assert.strictEqual(ec0.ranges, 5); assert.ok(ec0.svg > 0);
    const presentations = await evaluate(`Array.from(document.querySelectorAll("#tab-economy .econ-page"), (v) => ({
      edition: v.dataset.editionView,
      goal: v.querySelector('.econ-goal').textContent,
      chapters: Array.from(v.querySelectorAll('.econ-chapter-title'), (n) => n.textContent),
      parts: Array.from(v.querySelectorAll('.econ-composition .econ-leg-name'), (n) => n.textContent),
      measures: v.querySelector('.econ-chapter[aria-label="长汀怎么做，2025 年取得了什么成果？"]').querySelectorAll('.econ-rec').length,
      results: v.querySelectorAll('.econ-result').length,
      tags: v.querySelectorAll(".econ-period-head .econ-tag").length,
      rows: Array.from(v.querySelectorAll(".econ-pastnow-card tbody tr"), (r) => r.textContent),
      sectorIntro: Array.from(v.querySelector('.econ-chapter[aria-label="生态足迹从哪里来？"] .econ-sector-intro').querySelectorAll("strong"), (n) => n.textContent.trim()),
      sectorPies: Array.from(v.querySelectorAll(".econ-sector-card .econ-pie-svg, .econ-sector-pair .econ-pie-svg"), (n) => n.getAttribute("aria-label")),
      text: v.textContent
    }))`);
    assert.strictEqual(presentations.length, 2);
    for (const view of presentations) {
      assert.strictEqual(view.tags, 0);
      const detailed = view.edition === 'detailed';
      assert.ok(view.goal.includes('如何保护生态环境的同时保障经济的发展？') && view.goal.includes('人口、资源、环境与发展的平衡'));
      assert.deepStrictEqual(view.chapters, detailed ? ec0.chapters : ec0.chapters.slice(1), '两版章节符合详细版四章与简略版省去承载力空章后的三章');
      assert.deepStrictEqual([view.parts.length, view.measures, view.results], [6, 4, 4]);
      assert.ok(view.text.includes('万元 GDP 生态足迹主要影响因素探究'));
      assert.deepStrictEqual(view.sectorIntro, ['第一产业', '第二产业', '第三产业'], '两版都恢复三次产业说明');
      assert.deepStrictEqual(view.sectorPies, detailed ? ['第一产业 37.0%，第二产业 27.4%，第三产业 35.6%', '第一产业 11.7%，第二产业 39.4%，第三产业 48.9%', '第一产业 57.3%，第二产业 31.4%，第三产业 11.4%', '第一产业 20.4%，第二产业 59.1%，第三产业 20.5%'] : ['第一产业 37.0%，第二产业 27.4%，第三产业 35.6%', '第一产业 57.3%，第二产业 31.4%，第三产业 11.4%'], '三产 GDP 占比与教学模拟足迹占比按正确年份和口径展示');
      assert.ok((detailed ? view.text.includes('推断：模拟中，足迹占比最高的产业从一产（57.3%）变为二产（59.1%）。') : view.text.includes('推断：第一产业占足迹的 57.3%，第二产业占 31.4%，第三产业只占 11.4%。')), '足迹占比必须明确标为推断/模拟');
      assert.ok(['37.0%', '57.3%', '农、林、牧、渔业提供食物和原料', '而能源占比较低，所以产业转型也是不可缺少的。', '13.5万亩', '101.2亿元', '改进措施（2000—2025 年）', '改进成果（2025 年）', '如今，长汀的山更绿了，水土流失更少了，林下经济和生态旅游也发展起来了。', '这二十多年，长汀一边封山育林、治理水土，一边发展林下经济与生态文旅，把生态修复和产业发展结合起来。'].every((s) => view.text.includes(s)));
      for (const removed of ['2000—2005 年 · 长汀足迹与承载力', '提高生态承载力，同时发展经济', '什么是万元 GDP 生态足迹？', '未来的发展计划（2027—2030 年）', '生态承载力：这片土地能供给多少？', '2001—2005 年增长了多少？', '万元 GDP 足迹下降，赤字为什么还在扩大？', '平衡发展要同时做两件事', '各因素单独提高 20 个单位的降幅', '基准与模拟结果', '四项一起做，模拟中的 2003 年赤字会转为盈余']) {
        assert.ok(!view.text.includes(removed), '经济页应移除：' + removed);
      }
      assert.doesNotMatch(view.text, /肉蛋吃得更多|用能增加，人均化石燃料足迹|为民办实事项目|生态环境明显变好|山上越来越绿|当地经济也跟着发展起来了/);
      assert.strictEqual(view.rows.length > 0, detailed, '今昔对比表只在详细版出现');
      if (detailed) {
        assert.ok(view.rows.some((r) => r.includes('人均 GDP2003 年为 5,105 元')) && view.rows.some((r) => r.includes('万元 GDP 足迹2003 年 2.58 gha/万元2025 年 1.00 gha/万元') && !r.includes('（模拟）')));
      }
      for (const phrase of ['以一片林地为例', '把规模和效率分开看']) {
        assert.strictEqual(view.text.includes(phrase), detailed, phrase);
      }
      assert.doesNotMatch(view.text, /四象限定位：|反推(?:为|成)?实测|箭头不代表当地实测轨迹|水土流失减少了|两组图的统计对象|教学模拟参考基准|作教学分界|论文实测基准/);
    }
    assert.ok(ec0.highlightFull);
    const comparison = await evaluate(`(() => {
      const v = document.querySelector('#tab-economy [data-edition-view=detailed]');
      const pairs = [...v.querySelectorAll('.econ-sector-pair')].map((row) => {
        const periods = [...row.querySelectorAll('.econ-period')];
        const [a, b] = periods.map((p) => p.getBoundingClientRect());
        return a.right <= b.left && Math.abs(a.top - b.top) < 2 && periods.every((p, i) => {
          const pie = p.querySelector('.econ-pie-svg');
          const labels = [...p.querySelectorAll('.econ-leg-name')].map((n) => n.textContent);
          return p.innerText.includes(i ? '2025' : '2003') && labels.join() === '第一产业,第二产业,第三产业' &&
            pie.querySelectorAll('path').length === 3 && pie.getBoundingClientRect().width <= 144;
        });
      });
      const charts = [...v.querySelectorAll('.econ-chapter:nth-of-type(-n+2) .econ-bar-svg')];
      const bars = charts.map((svg) => {
        const rects = [...svg.querySelectorAll('rect')].map((n) => n.getBBox());
        const groups = [];
        rects.forEach((r, i) => {
          if (!i || r.x - rects[i - 1].x - rects[i - 1].width > 4.2) groups.push(0);
          groups[groups.length - 1]++;
        });
        return groups;
      });
      return { pairs, bars, missing: charts.some((chart) => chart.textContent.includes('—')) };
    })()`);
    assert.deepStrictEqual(comparison, { pairs: [true, true], bars: [], missing: false });
    const pathDemo = await evaluate(`(() => {
      const v = document.querySelector('#tab-economy [data-edition-view=detailed]');
      const input = v.querySelector('input[aria-label="GDP 规模扩张"]');
      const position = () => v.querySelector('.econ-deficit-bar').innerText;
      const initial = position();
      [...v.querySelectorAll('button')].find((b) => b.textContent === '长汀综合治理').click();
      const saved = position();
      input.value = '20'; input.dispatchEvent(new Event('input', { bubbles: true }));
      const reading = v.querySelector('.econ-growth-reading').innerText;
      return { initial, saved, expanded: position(), connected: input.isConnected, reading };
    })()`);
    assert.ok(pathDemo.reading.includes('14.3%') && pathDemo.reading.includes('0.663') && pathDemo.reading.includes('0.795'));

    assert.ok(pathDemo.connected && pathDemo.initial.includes('低效率 · 赤字') && pathDemo.saved.includes('低效率 · 盈余') && pathDemo.expanded.includes('低效率 · 赤字'));
    const ecChange = await evaluate(`(() => { const v = document.querySelector('#tab-economy [data-edition-view=detailed]'), before = v.querySelector('.econ-sim-results').innerText; const i = [...v.querySelectorAll('input[type=range]')].find((x) => x.getAttribute('aria-label') === '产业结构升级'); i.value = '20'; i.dispatchEvent(new Event('input', { bubbles: true })); const after = v.querySelector('.econ-sim-results').innerText; return { changed: before !== after, after, badge: i.closest('label').innerText }; })()`);
    assert.ok(ecChange.changed && ecChange.after.includes('20') && ecChange.badge.includes('+20'));
    await evaluate(`(() => { const v = document.querySelector('#tab-economy [data-edition-view=detailed]'); [...v.querySelectorAll('button')].find((x) => x.textContent.trim() === '恢复基准').click(); return true; })()`); await sleep(100);
    pass('经济页：详细版四章与简略版三章、三次产业占比及模拟标识、四象限定位、探究器 5 个滑杆与盈亏联动', { chapters: ec0.chapters, topCards: ec0.topCards, ranges: ec0.ranges });

    // 9. 移动端 390px：简略版四页与详细版七页均无横向溢出
    await viewport(390, 844, true); const mobileAll = {};
    for (const tab of ['classroom', 'personal', 'regional', 'economy', 'cases', 'params', 'about']) {
      await go(tab);
      mobileAll['detailed-' + tab] = await evaluate(`__efTest.overflow()`);
      assert.ok(mobileAll['detailed-' + tab].sw <= mobileAll['detailed-' + tab].vw, tab + ' 详细版 390px 横向溢出');
      if (tab === 'economy') {
        const width = await evaluate(`document.querySelector('#tab-economy [data-edition-view=detailed] .econ-sim-results').getBoundingClientRect().right`);
        assert.ok(width <= 390, '宽表只能在表内滚动，不能撑宽探究器');
        const legendMin = await evaluate(`(() => { const widths = [...document.querySelectorAll('#tab-economy .econ-period .econ-pie-legend')].filter((n) => n.offsetParent !== null).map((n) => n.getBoundingClientRect().width); return widths.length ? Math.min(...widths) : 0; })()`);
        assert.ok(legendMin >= 60, '390px 下经济饼图图例不能被压缩成 0 宽（容器查询降级）：' + legendMin);
        mobileAll.economyDetailedLegendMin = legendMin;
      }
    }
    await evaluate(`__efTest.edition('简略版')`); await sleep(250);
    for (const tab of ['classroom', 'personal', 'regional', 'economy']) { await go(tab); mobileAll['simple-' + tab] = await evaluate(`__efTest.overflow()`); assert.ok(mobileAll['simple-' + tab].sw <= mobileAll['simple-' + tab].vw, tab + ' 简略版 390px 横向溢出'); }
    await viewport(1440, 1000); await load('#/classroom', { clear: true });
    await evaluate(`__efTest.edition('详细版')`);
    pass('移动端 390px：简略版四页与详细版七页无横向溢出', mobileAll);


    // 9. 个人研究版（原第 4—6 条路径）
    await go('personal');
    const pText = await evaluate(`__efTest.text('#personal-result')`);
    const pFormText = await evaluate(`document.querySelector('#personal-form').textContent`);
    assert.ok(pText.includes('人均生态足迹') && pText.includes('需要几个地球') && pText.includes('清单法覆盖率'));
    assert.ok(pFormText.includes('2024 年全国居民人均肉类 38.1 千克/年'), '个人研究版快速问卷应写明肉类参考量');
    for (const amount of ['12.5', '15.1', '14.1', '12.6']) assert.ok(pFormText.includes(amount + ' kg/年'), '个人禽鱼蛋奶应各有参考量');
    assert.ok(pText.includes('本人可追溯覆盖率') && pText.includes('渔业用地'));
    assert.ok(pFormText.includes('2024 年全国居民人均主食、蔬果和油糖合计 305.4 千克/年'), '个人研究版快速问卷应写明主食蔬果参考量');
    assert.ok(pFormText.includes('997 kWh/人·年'), '个人研究版用电参考应给出具体量');
    assert.ok(pFormText.includes('42.47 gCO₂/人公里') && pFormText.includes('30.48 gCO₂/人公里'), '个人研究版交通提示应给出具体系数');
    assert.ok(pFormText.includes('约 12718 元/人·年') && pFormText.includes('约 6359 元/人·年'), '商品与私人服务档位应给出具体消费支出金额');
    const pTotal = await evaluate(`__efTest.kpi('#personal-result')`);
    assert.strictEqual(pTotal, 3.57, '全国平均应还原账户人均值');
    assert.ok((await evaluate(`__efTest.text('#personal-result')`)).includes('按全国人均用量估算'));
    await evaluate(`['管道天然气','液化石油气','生活用煤'].forEach(k => __efTest.set(k, 0)); true`); await sleep(300);
    assert.ok((await evaluate(`__efTest.kpi('#personal-result')`)) < pTotal, '填零不回填燃料');
    await evaluate(`__efTest.click('恢复默认输入'); true`); await sleep(300);
    assert.strictEqual(await evaluate(`__efTest.kpi('#personal-result')`), 3.57);
    await evaluate('__efTest.closeToasts()');
    await shot('01-personal-default');
    pass('个人默认快速问卷', { total_gha: pTotal });
    const independent = await evaluate(`(() => {
      const read = () => window.EF.app.results().personal.result;
      const before = read(); __efTest.set('水产品', 0); const fish = read();
      __efTest.set('共同居住人数', 3); __efTest.set('家庭用电（相对全国居民人均 997 kWh/年）', 2);
      __efTest.set('木材原木当量', 0.35); const wood = read();
      __efTest.set('实际占地面积', 120); const incomplete = read();
      __efTest.set('占地共享人数', 6); const both = read();
      __efTest.set('纸品用量', 1); const paper = read();
      return { fish: fish.by_land.fishing.direct_gha, grazingBefore: before.by_land.grazing.direct_gha, grazingAfter: fish.by_land.grazing.direct_gha,
        carbon: wood.by_land.carbon.direct_gha, builtBefore: wood.by_land.built.direct_gha, missingUsers: incomplete.by_land.built.direct_gha,
        wood: both.by_land.forest.direct_gha, built: both.by_land.built.direct_gha, allocation: both.by_land.built.allocation_gha,
        incomplete: [paper.by_land.forest.direct_gha, paper.by_land.forest.total_gha, paper.direct.gha, paper.total_gha,
          paper.pressure.pressure_ratio, paper.planets, paper.traceable_coverage],
        knownWood: paper.activity.by_land.forest.known_gha, paperMissing: paper.activity.missing.includes('paper_kg'),
        coverage: both.traceable_coverage, initial: before.traceable_coverage };
    })()`);
    assert.strictEqual(independent.fish, 0); assert.strictEqual(independent.grazingBefore, independent.grazingAfter);
    assert.strictEqual(independent.carbon, 0.40811104); assert.strictEqual(independent.builtBefore, 0.148975);
    assert.strictEqual(independent.missingUsers, null); assert.strictEqual(independent.wood, 0.22560807);
    assert.strictEqual(independent.built, 0.00661805); assert.strictEqual(independent.allocation, 0);
    assert.ok(independent.paperMissing && independent.coverage > 0 && independent.initial === 0);
    assert.deepStrictEqual(independent.incomplete, Array(7).fill(null));
    assert.strictEqual(Number(independent.knownWood.toFixed(8)), independent.wood);
    assert.ok((await evaluate(`__efTest.text('#personal-result')`)).includes('完整合计待补'));
    await shot('personal-paper-missing');
    await evaluate(`__efTest.set('纸品用量', 0); window.EF.app.store.flush(); true`);
    await load('#/personal');
    const restoredPhysical = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{input:i,result:r}}) => [i.food.answers.fish,i.builtUsers,i.paper_kg,r.by_land.built.direct_gha,r.activity.records.find(x => x.id === 'paper_kg').gha])`);
    assert.deepStrictEqual(restoredPhysical, [0, 6, 0, independent.built, 0]);
    const physicalPrint = await evaluate(`window.print = () => {}; EF.app.printResult(); __efTest.text('#print-area')`);
    assert.ok(physicalPrint.includes(independent.wood.toFixed(4)) && physicalPrint.includes(independent.built.toFixed(4)));
    const partial = await evaluate(`(() => {
      __efTest.choose('食物数据来源', 'detailed');
      const r = window.EF.app.results().personal.result;
      __efTest.choose('食物数据来源', 'quick');
      return [r.total_gha, r.by_land.forest.total_gha, r.by_land.built.total_gha];
    })()`);
    assert.deepStrictEqual(partial, [null, independent.wood, independent.built]);
    await evaluate(`document.querySelector('#personal-form [data-section=materials]').scrollIntoView({block:'start'}); true`);
    await shot('personal-materials');
    pass('个人分项档位、原木与实际占地、纸品缺项和刷新恢复', independent);
    await evaluate(`__efTest.click('恢复默认输入'); __efTest.closeToasts(); true`);
    await evaluate(`__efTest.set('共同居住人数', '-1'); true`); await sleep(250);
    const pStale = await evaluate(`({ banner: __efTest.text('#personal-result').includes('结果未更新'), total: __efTest.kpi('#personal-result') })`);
    assert.deepStrictEqual(pStale, { banner: true, total: pTotal });
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const invalidPersonalDay = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ period: data.result.presentation.period, householdSize: data.input.householdSize, total: data.result.total_gha }))`);
    assert.deepStrictEqual(invalidPersonalDay, { period: 'day', householdSize: 2.52, total: pTotal });
    const invalidPersonalPrint = await evaluate(`(() => { const r = window.EF.app.results().personal.result; window.print = () => {}; EF.app.printResult(); return { text: __efTest.text('#print-area'), expected: (r.total_gha / 365).toFixed(8) }; })()`);
    assert.ok(invalidPersonalPrint.text.includes(invalidPersonalPrint.expected) && invalidPersonalPrint.text.includes('展示周期：年平均日'));
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    await evaluate(`__efTest.set('共同居住人数', '2.52'); true`); await sleep(250);
    await evaluate(`__efTest.set('畜肉（猪牛羊）食用频率', 1.8); true`); await sleep(200);
    const pHigh = await evaluate(`__efTest.kpi('#personal-result')`);
    assert.ok(pHigh > pTotal, '提高肉类消费应提高足迹');
    await evaluate(`__efTest.choose('家庭用电口径', 'actual'); true`); await sleep(200);
    const emptyMeter = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => [r.by_module.housing.electricity_kWh, r.missing.includes('electricity'), r.by_module.housing.assumed_fuels.length, r.planets, r.overshoot_day_of_year, r.total_gha, r.direct.gha, r.allocation.applied_gha, r.pressure.pressure_ratio])`);
    assert.deepStrictEqual(emptyMeter, [null, true, 3, null, null, null, null, null, null]);
    const missingMeterPrint = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return document.querySelector('#print-area .kpi-v').textContent; })()`);
    assert.strictEqual(missingMeterPrint, '—');
    assert.ok((await evaluate(`__efTest.text('#personal-result')`)).includes('待补数据'), '居住能源缺项时地球当量和超载日应待补');
    await evaluate(`__efTest.set('家庭年用电量', 6000); __efTest.choose('食物数据来源', 'detailed'); true`); await sleep(200);
    await evaluate(`(() => { ['粮食（原粮）', '肉类'].forEach((name, i) => { const row = document.querySelector('#personal-form tr[data-product="' + name + '"]'); if (!row) throw new Error('找不到食品：' + name); const el = row.querySelector('input'); el.value = String([100, 20][i]); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('blur')); }); return true; })()`); await sleep(300);
    const triState = await evaluate(`(() => {
      const item = () => window.EF.app.results().personal.result.by_module.food.items.find(row => row.product === 'fish');
      const blank = item(); __efTest.set('水产品', 0); const zero = item(); __efTest.set('水产品', ''); const cleared = item();
      __efTest.click('空白项采用全国参照'); const national = item();
      return [blank.amount, zero.amount, cleared.amount, national.amount, national.source, window.EF.app.results().personal.result.by_module.food.items[0].amount];
    })()`);
    assert.deepStrictEqual(triState, [null, 0, null, 15.1, 'national', 100]);
    const missingTransit = await evaluate(`(() => {
      const read = () => window.EF.app.results().personal.result;
      for (const label of ['小汽车里程', '轨道交通', '高铁', '民航']) __efTest.set(label, 0);
      const partial = read(); __efTest.set('公交', 0);
      __efTest.set('小汽车里程', ''); const missingCar = read();
      __efTest.set('小汽车里程', 0); const complete = read();
      return [partial.total_gha, partial.missing.includes('transport.bus_pkm'), partial.pressure.pressure_ratio,
        missingCar.total_gha, missingCar.missing.includes('transport.car_km'), missingCar.pressure.status, complete.total_gha > 0, complete.options.oceanMode];
    })()`);
    assert.deepStrictEqual(missingTransit, [null, true, null, null, true, 'missing-demand', true, 'account']);
    const pDetailed = await evaluate(`({ text: __efTest.text('#personal-result'), total: __efTest.kpi('#personal-result') })`);
    assert.ok(pDetailed.text.includes('食物（清单法）') && pDetailed.text.includes('参数快照'));
    assert.ok(pDetailed.total > 0);
    pass('个人详细清单、实际能源与无效输入保护', { quick_high_total: pHigh, detailed_total: pDetailed.total, invalid_keeps: pStale.total });
    await shot('02-personal-detailed');
    await evaluate(`(() => { const row = document.querySelector('#personal-form tr[data-product="粮食（原粮）"]'), input = row.querySelector('input'); input.value = 'abc'; input.dispatchEvent(new Event('input', { bubbles: true })); })(); __efTest.choose('常住地区与城乡', 'rural'); true`); await sleep(250);
    const foodAreaError = await evaluate(`({ value: document.querySelector('#personal-form tr[data-product="粮食（原粮）"] input').value, error: document.querySelector('#personal-form tr[data-product="粮食（原粮）"] .field').classList.contains('has-error') })`);
    assert.deepStrictEqual(foodAreaError, { value: 'abc', error: true });
    await evaluate(`__efTest.choose('食物数据来源', 'quick'); true`); await sleep(250);
    const quickWithHiddenFoodError = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ mode: data.input.food.mode, area: data.input.area }))`);
    assert.deepStrictEqual(quickWithHiddenFoodError, { mode: 'quick', area: 'rural' });
    await evaluate(`__efTest.choose('食物数据来源', 'detailed'); true`); await sleep(200);
    assert.strictEqual(await evaluate(`document.querySelector('#personal-form tr[data-product="粮食（原粮）"] .field').classList.contains('has-error')`), true);
    await evaluate(`(() => { const input = document.querySelector('#personal-form tr[data-product="粮食（原粮）"] input'); input.value = '100'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('blur')); })(); true`); await sleep(250);
    await evaluate(`__efTest.set('共同居住人数', '-1'); __efTest.set('管道天然气', 50); true`); await sleep(250);
    await evaluate(`__efTest.click('恢复默认输入'); true`); await sleep(300);
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(350);
    const personalUndo = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ householdSize: data.input.householdSize, gas: data.input.housing.naturalGas_m3, electricity: data.input.housing.electricity_kWh, mode: data.input.food.mode, area: data.input.area }))`);
    assert.deepStrictEqual(personalUndo, { householdSize: 2.52, gas: null, electricity: 6000, mode: 'detailed', area: 'rural' });
    const pExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then((d) => ({ name: d.name, kind: d.data.kind, version: d.data.paramsVersion, hasInput: !!d.data.input, hasParams: Array.isArray(d.data.result.params), missing: d.data.result.missing }))`);
    assert.deepStrictEqual(pExport, { name: 'ecological-footprint-personal.json', kind: 'personal', version: PARAMS_VERSION, hasInput: true, hasParams: true, missing: ['食物碳系数：sugar'] });
    const printed = await evaluate(`window.__printed = 0; window.print = () => { window.__printed += 1; }; EF.app.printResult(); ({ printed: window.__printed, length: document.getElementById('print-area').innerText.length })`);
    assert.strictEqual(printed.printed, 1);
    assert.ok(printed.length > 100);
    const legacyPrint = await evaluate(`(() => { const old = JSON.parse(JSON.stringify(window.EF.app.results().personal.result)); delete old.presentation; window.print = () => {}; const printer = window.EF.printService.create({ P: window.EF.params, C: window.EF.calc, Cases: window.EF.cases, Classroom: window.EF.classroom, U: window.EF.ui, Scale: window.EF.core.scale }); printer.print({ kind: 'personal', entry: { result: old, input: {} }, appVersion: '${APP_VERSION}' }); return __efTest.text('#print-area'); })()`);
    assert.ok(legacyPrint.includes('gha/人·年') && !legacyPrint.includes('展示周期：年平均日'), '无 presentation 的旧快照应按年度打印');

    for (const set of ['legacy-1990s', 'fao-2024']) {
      await evaluate(`__efTest.set('世界单产集', '${set}', '#personal-form'); true`);
      const sugar = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => [r.yieldSet, r.params.find(p => p.id === 'yield.' + r.yieldSet + '.sugar').value, r.by_module.food.items.find(i => i.product === 'sugar').yield])`);
      assert.strictEqual(sugar[0], set);
      assert.strictEqual(sugar[1], sugar[2]);
    }
    await evaluate(`__efTest.set('世界单产集', 'personal-mixed-2024-legacy', '#personal-form'); true`); await sleep(200);
    pass('个人 JSON 导出与打印', { exported: pExport, printed });

    // 10a. 个人完整六类、年平均日和压力快照
    await evaluate(`__efTest.set('公交', 1000); true`); await sleep(250);
    const sixPersonal = await evaluate(`(() => { const r = window.EF.app.results().personal.result; return { lands: Object.keys(r.by_land), total: r.total_gha, sum: Object.values(r.by_land).reduce((s, x) => s + x.total_gha, 0), allocation: Object.values(r.by_land).reduce((s, x) => s + x.allocation_gha, 0), applied: r.allocation.applied_gha, pressure: r.pressure.pressure_ratio, text: __efTest.text('#personal-result') }; })()`);
    assert.deepStrictEqual(sixPersonal.lands, ['crop', 'forest', 'grazing', 'fishing', 'built', 'carbon']);
    assert.ok(Math.abs(sixPersonal.sum - sixPersonal.total) < 0.0001);
    assert.ok(Math.abs(sixPersonal.allocation - sixPersonal.applied) < 0.0001);
    assert.ok(sixPersonal.pressure > 0 && sixPersonal.text.includes('六类生态足迹') && sixPersonal.text.includes('估算分摊'));
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const personalDay = await evaluate(`(() => { const r = window.EF.app.results().personal.result; return { period: r.presentation.period, text: __efTest.text('#personal-result'), total: r.total_gha }; })()`);
    assert.strictEqual(personalDay.period, 'day'); assert.ok(personalDay.text.includes('年平均日') && personalDay.text.includes('gha/人·日'));
    const personalDayExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ period: data.result.presentation.period, total: data.result.total_gha }))`);
    assert.strictEqual(personalDayExport.period, 'day'); assert.strictEqual(personalDayExport.total, sixPersonal.total);
    const personalDayPrint = await evaluate(`(() => { const r = window.EF.app.results().personal.result; window.print = () => {}; EF.app.printResult(); return { text: __efTest.text('#print-area'), expected: (r.total_gha / 365).toFixed(8) }; })()`);
    assert.ok(personalDayPrint.text.includes(personalDayPrint.expected) && personalDayPrint.text.includes('gha/人·日') && personalDayPrint.text.includes('年平均日'), '个人打印应使用同一日值快照');
    const personalDetailDay = await evaluate(`(() => { document.querySelectorAll('#personal-result details').forEach((d) => { d.open = true; }); const r = window.EF.app.results().personal.result; return { text: document.getElementById('personal-result').textContent, food: (r.by_module.food.items[0].gha / 365).toFixed(8), transport: (r.by_module.transport.items[0].co2_t / 365).toFixed(8) }; })()`);
    assert.ok(personalDetailDay.text.includes(personalDetailDay.food) && personalDetailDay.text.includes(personalDetailDay.transport) && personalDetailDay.text.includes('tCO₂/日') && personalDetailDay.text.includes('年活动量'));
   await shot('10-personal-six-lands-day');
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    pass('个人完整六类、年平均日与压力快照', { lands: sixPersonal.lands.length, total: sixPersonal.total, day_period: personalDay.period });

    // 10. 区域（原第 7—8 条路径）+ 预置撤销
    await go('regional');
    const blank = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => [r.bc.gha, r.deficit_per_capita_deducted, r.coverage.missing.includes('areas.forest')])`);
    assert.deepStrictEqual(blank, [null, null, true]);
    assert.ok(!(await evaluate(`__efTest.text('#regional-result')`)).includes('生态赤字'));
    const blankView = await evaluate(`({ pressure: window.EF.app.results().regional.result.pressure, kpis: __efTest.kpis('#regional-result') })`);
    assert.strictEqual(blankView.pressure.status, 'missing-demand');
    assert.strictEqual(blankView.pressure.deficit_per_capita, null);
    for (const label of ['人均赤字（扣 12%）', '供需差额（待补数据）']) assert.strictEqual(blankView.kpis[label], '—', label + ' 应保持缺项');
    for (const label of ['承载力（不扣 12%）', '承载力（扣 12%）', '赤字/盈余（扣 12%）']) { const cells = await evaluate(`__efTest.row('#regional-result .scale-table', '${label}')`); assert.deepStrictEqual(cells.slice(1, 3), ['—', '—'], label + ' 的全市总量与城市人均应保持缺项'); }
    const blankLandSupply = await evaluate(`(() => { const table = [...document.querySelectorAll('#regional-result table')].find((t) => t.querySelector('thead') && t.querySelector('thead').textContent.includes('承载力')); const row = table && [...table.tBodies[0].rows].find((r) => r.textContent.includes('耕地')); return row ? row.cells[row.cells.length - 1].textContent : null; })()`);
    assert.strictEqual(blankLandSupply, '—', '分地类数值表的缺失承载力不应显示为 0');
    await evaluate(`__efTest.click('载入三明 2023 土地底表'); true`); await sleep(300);
    assert.ok(!(await evaluate(`__efTest.text('#regional-result')`)).includes('缺少渔场/内陆水域面积'));
    const landPrint = await evaluate(`(() => { EF.app.printResult(); return document.getElementById('print-area').innerText; })()`);
    assert.ok(landPrint.includes('2,429,000 人') && landPrint.includes('1.6270') && !landPrint.includes('缺少渔场/内陆水域面积'));
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const landDay = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; EF.app.printResult(); return { page: __efTest.text('#regional-result'), print: __efTest.text('#print-area'), expected: (r.bc.known_gha / 365).toFixed(2), printExpected: Math.round(r.bc.known_gha / 365).toLocaleString('en-US') }; })()`);
    assert.ok(landDay.page.includes(landDay.expected) && landDay.page.includes('gha/日'), '页面已知小计应转换为日值');
    assert.ok(landDay.print.includes(landDay.printExpected) && landDay.print.includes('gha/日'), '打印已知小计应使用同一日值');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    await evaluate(`__efTest.set('水域（渔场/内陆水域）', '0'); true`); await sleep(300);
    const supplied = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => [r.bc.per_capita, r.bc.missing, r.deficit_per_capita_deducted, r.ef_production.missing])`);
    assert.deepStrictEqual(supplied, [1.6197, [], null, ['electricity', 'bio']]);
    assert.ok((await evaluate(`__efTest.text('#regional-result')`)).includes('需求待补'));
    const partialCity = await evaluate(`({ pressure: window.EF.app.results().regional.result.pressure, kpis: __efTest.kpis('#regional-result') })`);
    assert.strictEqual(partialCity.pressure.status, 'missing-demand');
    assert.strictEqual(partialCity.pressure.pressure_ratio, null);
    assert.strictEqual(partialCity.pressure.deficit_per_capita, null);
    assert.strictEqual(partialCity.pressure.carbon_share, null);
    assert.strictEqual(partialCity.kpis['供需差额（待补数据）'], '—');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市人均').click(); true`); await sleep(300);
    const partialPerson = await evaluate(`({ pressure: window.EF.app.results().regional.result.pressure, kpis: __efTest.kpis('#regional-result') })`);
    assert.strictEqual(partialPerson.pressure.status, 'missing-demand');
    assert.strictEqual(partialPerson.pressure.deficit_per_capita, null);
    assert.strictEqual(partialPerson.kpis['供需差额（待补数据）'], '—');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); true`); await sleep(300);
    await evaluate('__efTest.closeToasts(); __efTest.click("清空"); true'); await sleep(300);
    await evaluate('__efTest.closeToasts(); __efTest.click("载入三明 2023 土地底表"); true'); await sleep(300);
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(300);
    await evaluate(`__efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    let rText = await evaluate(`__efTest.text('#regional-result')`);
    assert.ok(rText.includes('三明市') && rText.includes('2020 年'));
    assert.ok(rText.includes('未提供贸易数据'));
    assert.ok(rText.includes('敏感性分析'));
    assert.ok(rText.includes('原煤、洗精煤、焦炭同时列入'));
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.field('区域名称').value`), '', '撤销预置后恢复原输入');
    await evaluate(`__efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    await shot('03-regional-production');
    pass('区域生产口径（三明 2020 预置）与撤销', { has_sensitivity: true, has_duplicate_warning: true, undo: true });
    await evaluate(`document.querySelector('#regional-form [data-section=trade]').open = true; __efTest.click('添加调入行'); true`); await sleep(200);
    const blankTrade = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data: { result: r } }) => ({ consumption: r.ef_consumption, missing: r.coverage.missing.filter((k) => k.startsWith('bioImports.')), econ: r.economic.consumption.missing, six: r.six_classes.records.filter((row) => row.side === 'bioImports').map((row) => row.status), text: __efTest.text('#regional-result') }))`);
    assert.deepStrictEqual([blankTrade.consumption, blankTrade.missing, blankTrade.six], [null, ['bioImports.grain'], ['missing']], '数量留空的调入行应进入缺项并暂停消费口径');
    assert.ok(blankTrade.econ.includes('ef') && blankTrade.text.includes('消费口径暂不可用') && blankTrade.text.includes('调入粮食（原粮）数量未填') && blankTrade.text.includes('完整消费账户未形成'), '留空调入行应阻断消费口径强度并给出提示');
    await evaluate(`__efTest.set('数量（kg 或 m³）', 0, '#regional-form [data-list=imports]'); true`); await sleep(300);
    const zeroTrade = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => r.trade_adjusted && !r.ef_consumption)`);
    assert.ok(zeroTrade, '显式填 0 应保留生物贸易调整结果，但不冒充完整消费');
    await evaluate(`__efTest.set('数量（kg 或 m³）', 100000000, '#regional-form [data-list=imports]'); true`); await sleep(300);
    rText = await evaluate(`__efTest.text('#regional-result')`);
    assert.ok(rText.includes('生物贸易调整已知项（非完整合计）'), '负地类不得再标为调整后完整合计');
    assert.ok(rText.includes('负地类或缺项，完整混合合计暂停'));
    assert.ok(!rText.includes('生物贸易调整后合计（混合口径）'));
    await evaluate(`__efTest.set('其他石油制品', 0); true`);
    await evaluate(`document.querySelectorAll('#regional-form [data-section=trade] input[type=checkbox]').forEach((box) => { if (!box.checked) box.click(); }); true`);
    await evaluate(`(() => {
      for (const key of ['electricityImports', 'electricityExports', 'fuelUpstreamCarbonImports', 'fuelUpstreamCarbonExports', 'embodiedCarbonImports', 'embodiedCarbonExports']) {
        const box = document.querySelector('#regional-form [data-flow=' + key + ']');
        const fields = box.querySelectorAll('input');
        const amount = key === 'fuelUpstreamCarbonImports' ? 3 : 0;
        fields[0].value = String(amount); fields[0].dispatchEvent(new Event('input', { bubbles: true }));
        if (key.startsWith('electricity')) { fields[1].value = '0'; fields[1].dispatchEvent(new Event('input', { bubbles: true })); }
        const source = fields[key.startsWith('electricity') ? 2 : 1]; source.value = amount > 0 ? '浏览器合成完整贸易覆盖' : ''; source.dispatchEvent(new Event('input', { bubbles: true }));
        const year = fields[key.startsWith('electricity') ? 3 : 2]; year.value = amount > 0 ? '2023' : ''; year.dispatchEvent(new Event('input', { bubbles: true }));
        const coverage = box.querySelector('input[type=checkbox]'); if (!coverage.checked) coverage.click();
      }
    })()`); await sleep(500);
    const fullTrade = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({data:{result:r}}) => ({ complete: !!r.ef_consumption, missing: r.ef_consumption_missing, productionCarbon: r.ef_production.known_gha_by_land.carbon, consumptionCarbon: r.ef_consumption?.known_gha_by_land.carbon, K: r.carbon.K, boundary: r.boundary }))`);
    assert.ok(fullTrade.complete, '一次能源与全部贸易覆盖确认后应生成完整消费：' + JSON.stringify(fullTrade));
    assert.strictEqual(fullTrade.boundary, 'production+consumption'); assert.ok(Math.abs(fullTrade.consumptionCarbon - fullTrade.productionCarbon - 3 * fullTrade.K) < 0.001, '上游净调入只增加 3 tCO₂ 对应足迹');
    pass('区域消费口径与调入调出', { mixed: true, complete: fullTrade.complete, carbonDelta: fullTrade.consumptionCarbon - fullTrade.productionCarbon });
    await evaluate(`document.querySelector('#regional-form [data-section=trade]').scrollIntoView({ block: 'start' }); true`);
    await shot('04-regional-consumption');
    await evaluate(`window.scrollTo(0, 0); true`);

    await evaluate(`__efTest.set('人口', 100000); __efTest.set('用电量', 10000); true`); await sleep(450);
    await evaluate(`__efTest.set('人口', '-1'); (() => { const el = __efTest.field('用电量'); el.value = '50000'; el.dispatchEvent(new Event('input', { bubbles: true })); })(); __efTest.set('世界单产集', 'fao-2024'); true`);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '国家（中国 2023）').click(); true`); await sleep(450);
    const independentCountry = await evaluate(`({ scale: window.EF.app.results().regional.result.scale, input: window.EF.app.results().regional.input })`);
    assert.strictEqual(independentCountry.scale, 'country'); assert.strictEqual(independentCountry.input.scale, 'country');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市人均').click(); true`); await sleep(350);
    const protectedCity = await evaluate(`(() => { const snapshot = window.EF.app.results().regional, saved = window.EF.app.store.get('regional'); return { scale: snapshot.result.scale, population: snapshot.input.population, electricity: snapshot.input.energy.electricity_kWh, yieldSet: snapshot.result.yieldSet, savedElectricity: saved.electricity_kWh, savedYieldSet: saved.opts.yieldSet, rawPopulation: __efTest.field('人口').value, hasError: __efTest.fieldNode('人口').classList.contains('has-error') }; })()`);
    assert.deepStrictEqual(protectedCity, { scale: 'person', population: 100000, electricity: 10000, yieldSet: 'legacy-1990s', savedElectricity: 10000, savedYieldSet: 'legacy-1990s', rawPopulation: '-1', hasError: true });
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const protectedDay = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ period: data.result.presentation.period, population: data.input.population, electricity: data.input.energy.electricity_kWh, annual: data.result.ef_production.per_capita }))`);
    assert.strictEqual(protectedDay.period, 'day'); assert.strictEqual(protectedDay.population, 100000); assert.strictEqual(protectedDay.electricity, 10000);
    const protectedPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; EF.app.printResult(); return { text: __efTest.text('#print-area'), expected: (r.ef_production.per_capita / 365).toFixed(8) }; })()`);
    assert.ok(protectedPrint.text.includes(protectedPrint.expected) && protectedPrint.text.includes('展示周期：年平均日'));
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); true`); await sleep(300);
    const protectedCityView = await evaluate(`({ scale: window.EF.app.results().regional.result.scale, population: window.EF.app.results().regional.input.population, electricity: window.EF.app.results().regional.input.energy.electricity_kWh, hasError: __efTest.fieldNode('人口').classList.contains('has-error') })`);
    assert.deepStrictEqual(protectedCityView, { scale: 'city', population: 100000, electricity: 10000, hasError: true });
    await evaluate(`__efTest.set('人口', 100000); true`); await sleep(450);
    const correctedCity = await evaluate(`(() => { const snapshot = window.EF.app.results().regional, saved = window.EF.app.store.get('regional'); return { population: snapshot.input.population, electricity: snapshot.input.energy.electricity_kWh, yieldSet: snapshot.result.yieldSet, savedElectricity: saved.electricity_kWh, savedYieldSet: saved.opts.yieldSet }; })()`);
    assert.deepStrictEqual(correctedCity, { population: 100000, electricity: 50000, yieldSet: 'fao-2024', savedElectricity: 50000, savedYieldSet: 'fao-2024' });
    await evaluate(`__efTest.set('人口', '-1'); __efTest.set('用电量', 60000); true`); await sleep(300);
    await evaluate(`__efTest.click('清空'); true`); await sleep(300);
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(350);
    const regionalUndo = await evaluate(`(() => { const snapshot = window.EF.app.results().regional, saved = window.EF.app.store.get('regional'); return { population: snapshot.input.population, electricity: snapshot.input.energy.electricity_kWh, yieldSet: snapshot.result.yieldSet, savedElectricity: saved.electricity_kWh, savedYieldSet: saved.opts.yieldSet }; })()`);
    assert.deepStrictEqual(regionalUndo, { population: 100000, electricity: 50000, yieldSet: 'fao-2024', savedElectricity: 50000, savedYieldSet: 'fao-2024' });
    await evaluate(`__efTest.set('人口', 654321); true`); await sleep(350);
    await evaluate(`__efTest.set('人口', '-1'); __efTest.set('用电量', 60000); true`); await sleep(300);
    await evaluate(`__efTest.click('清空'); true`); await sleep(300);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '国家（中国 2023）').click(); true`); await sleep(300);
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(350);
    const countryUndo = await evaluate(`({ scale: window.EF.app.results().regional.result.scale, savedPopulation: window.EF.app.store.get('regional').population, savedElectricity: window.EF.app.store.get('regional').electricity_kWh })`);
    assert.deepStrictEqual(countryUndo, { scale: 'country', savedPopulation: 654321, savedElectricity: 50000 });
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); true`); await sleep(300);
    const crossScaleUndo = await evaluate(`({ scale: window.EF.app.results().regional.result.scale, population: window.EF.app.results().regional.input.population, electricity: window.EF.app.results().regional.input.energy.electricity_kWh, rawPopulation: __efTest.field('人口').value })`);
    assert.deepStrictEqual(crossScaleUndo, { scale: 'city', population: 654321, electricity: 50000, rawPopulation: '654321' });
    const regionalDetailDay = await evaluate(`(() => { document.querySelectorAll('#regional-result details').forEach((d) => { d.open = true; }); const r = window.EF.app.results().regional.result, values = [r.ef_production.per_capita, r.bc.per_capita, r.bc.per_capita_deducted, r.carbon.co2_t, r.carbon.gha_low, r.carbon.gha_high, r.energy_detail.byFuel[0].co2_t, r.bio_items[0].gha]; return { period: r.presentation.period, deficit: r.deficit_per_capita_deducted, kpis: __efTest.kpis('#regional-result'), text: document.getElementById('regional-result').textContent, expected: values.filter((v) => typeof v === 'number').map((v) => (v / 365).toFixed(8)), hasMissing: values.some((v) => v === null), k: r.carbon.K.toFixed(4) }; })()`);
    assert.strictEqual(regionalDetailDay.period, 'day'); assert.strictEqual(regionalDetailDay.deficit, null); assert.strictEqual(regionalDetailDay.kpis['人均赤字（扣 12%）'], '—');
    for (const expected of regionalDetailDay.expected) assert.ok(regionalDetailDay.text.includes(expected), '区域日值明细缺少 ' + expected);
    assert.ok(!regionalDetailDay.hasMissing || regionalDetailDay.text.includes('待补'), '缺项应显示待补而不是 0');
    assert.ok(regionalDetailDay.text.includes(regionalDetailDay.k) && regionalDetailDay.text.includes('敏感性分析（人均 gha/人·日）') && regionalDetailDay.text.includes('活动量为年度'));
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);

    // 10b. 国家账户、个人尺度、年平均日与导出打印一致性
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '国家（中国 2023）').click(); true`); await sleep(350);
    const country = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { scale: r.scale, name: r.name, consumption: r.ef_consumption.per_capita, bc: r.bc.per_capita, carbonBc: r.bc.gha_by_land.carbon, ratio: r.pressure.pressure_ratio, carbonShare: r.pressure.carbon_share, text: __efTest.text('#regional-result') }; })()`);
    assert.strictEqual(country.scale, 'country'); assert.strictEqual(country.name, '中国');
    assert.ok(Math.abs(country.consumption - 3.5678) < 0.0001 && Math.abs(country.bc - 0.7903) < 0.0001);
    assert.strictEqual(country.carbonBc, null); assert.ok(country.ratio > 4 && country.carbonShare > 0.7 && country.carbonShare < 0.8);
    assert.ok(country.text.includes('国家结果：中国') && country.text.includes('不适用') && country.text.includes('消费口径'));
    const countryEcon = await evaluate(`(() => { const r = window.EF.app.results().regional.result, core = window.EF.core.footprintIntensity.attachEconomic(window.EF.core.national.nationalAccount({ country: 'china', year: 2023 }), window.EF.economicAccounts).economic; return { econ: r.economic, core, ef: { production: r.ef_production.gha, consumption: r.ef_consumption.gha }, bc: r.bc.gha, text: __efTest.text('#regional-result') }; })()`);
    for (const basis of ['production', 'consumption']) {
      const side = countryEcon.econ[basis], gdp10k = side.inputs.gdp_亿元 * 10000;
      assert.strictEqual(side.inputs.gdp_亿元, 1294272); assert.strictEqual(side.gdpReleaseId, 'nbs-gdp-2023-revised-20241227'); assert.deepStrictEqual(side.missing, []);
      for (const metric of ['footprintIntensity', 'deficitIntensity', 'economicOutputPerGha']) { assert.strictEqual(side.metrics[metric].value, countryEcon.core[basis].metrics[metric].value, basis + '.' + metric + ' 应与核心一致'); assert.ok(countryEcon.text.includes(side.metrics[metric].value.toFixed(4)), '国家页应显示 ' + basis + '.' + metric); }
      assert.ok(Math.abs(side.metrics.footprintIntensity.value - countryEcon.ef[basis] / gdp10k) < 1e-12 && Math.abs(side.metrics.deficitIntensity.value - (countryEcon.ef[basis] - countryEcon.bc) / gdp10k) < 1e-12 && Math.abs(side.metrics.economicOutputPerGha.value - gdp10k / countryEcon.ef[basis]) < 1e-9);
    }
    assert.ok(countryEcon.text.includes('经济强度（GDP）') && countryEcon.text.includes('消费口径生态赤字/盈余强度') && countryEcon.text.includes('生产压力与区域供给差额强度') && countryEcon.text.includes('国家统计局关于修订2023年国内生产总值数据的公告') && countryEcon.text.includes('修订 · nbs-gdp-2023-revised-20241227') && countryEcon.text.includes('官方发布值') && countryEcon.text.includes('gha/万元') && countryEcon.text.includes('万元/gha'));
    assert.ok(!countryEcon.text.includes('后续经济扩展接口'), '国家页不应保留经济占位卡');
    await evaluate(`document.querySelector('#regional-result .econ-card').scrollIntoView({ block: 'start' }); true`);
    await shot('14-country-economic');
    await evaluate(`window.scrollTo(0, 0); true`);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const countryDay = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { period: r.presentation.period, population: r.population, annual: r.ef_consumption.per_capita, text: __efTest.text('#regional-result') }; })()`);
    assert.strictEqual(countryDay.period, 'day'); assert.strictEqual(countryDay.population, 1454060000); assert.ok(countryDay.text.includes('年平均日') && countryDay.text.includes('gha/人·日'));
    const countryExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ scale: data.result.scale, period: data.result.presentation.period, annual: data.result.ef_consumption.per_capita }))`);
    assert.deepStrictEqual(countryExport, { scale: 'country', period: 'day', annual: countryDay.annual });
    const countryEconDay = await evaluate(`(() => { const r = window.EF.app.results().regional.result, d = window.EF.core.scale.present(r, 'day').display.economic.consumption; return { gdpDay: d.inputs.gdp_亿元, efDay: d.inputs.ef_gha, ratioDay: d.metrics.footprintIntensity.value, ratio: r.economic.consumption.metrics.footprintIntensity.value, gdp: r.economic.consumption.inputs.gdp_亿元, ef: r.economic.consumption.inputs.ef_gha, inputs: document.querySelector('#regional-result [data-econ-inputs=consumption]').textContent, text: __efTest.text('#regional-result') }; })()`);
    assert.strictEqual(countryEconDay.gdp, 1294272, '年度 canonical GDP 不应被日值覆盖'); assert.ok(Math.abs(countryEconDay.gdpDay - countryEconDay.gdp / 365) < 1e-9 && Math.abs(countryEconDay.efDay - countryEconDay.ef / 365) < 1e-6);
    assert.strictEqual(countryEconDay.ratioDay, countryEconDay.ratio, '日值视图比率不变');
    assert.ok(countryEconDay.inputs.includes((countryEconDay.gdp / 365).toFixed(2) + ' 亿元/日') && countryEconDay.inputs.includes((countryEconDay.ef / 365).toFixed(2) + ' gha/日') && !countryEconDay.inputs.includes((countryEconDay.gdp / 365 / 365).toFixed(2)), '日值输入流量只换算一次：' + countryEconDay.inputs);
    assert.ok(countryEconDay.text.includes(countryEconDay.ratio.toFixed(4)));
    const countryEconExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ period: data.result.presentation.period, gdp: data.result.economic.consumption.inputs.gdp_亿元, intensity: data.result.economic.consumption.metrics.footprintIntensity.value, production: data.result.economic.production.metrics.deficitIntensity.value, releaseId: data.result.economic.consumption.gdpReleaseId }))`);
    assert.deepStrictEqual(countryEconExport, { period: 'day', gdp: 1294272, intensity: countryEcon.econ.consumption.metrics.footprintIntensity.value, production: countryEcon.econ.production.metrics.deficitIntensity.value, releaseId: 'nbs-gdp-2023-revised-20241227' });
    const countryPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result, d = window.EF.core.scale.present(r, 'day').display.economic.consumption; window.print = () => {}; EF.app.printResult(); return { text: __efTest.text('#print-area'), expected: (r.ef_consumption.per_capita / 365).toFixed(8), gdp: d.inputs.gdp_亿元.toFixed(8), intensity: d.metrics.footprintIntensity.value.toFixed(8), deficit: d.metrics.deficitIntensity.value.toFixed(8), output: d.metrics.economicOutputPerGha.value.toFixed(4), source: r.economic.consumption.sources.gdp.title, cutoff: r.economic.consumption.dataCutoffAt }; })()`);
    assert.ok(countryPrint.text.includes('区域：中国') && countryPrint.text.includes(countryPrint.expected) && countryPrint.text.includes('消费足迹') && countryPrint.text.includes('不适用'), '国家打印应包含消费日值和碳供给不适用');
    assert.ok(countryPrint.text.includes('经济协同（强度与差额）') && countryPrint.text.includes(countryPrint.gdp) && countryPrint.text.includes(countryPrint.intensity) && countryPrint.text.includes(countryPrint.deficit) && countryPrint.text.includes(countryPrint.output) && countryPrint.text.includes(countryPrint.source) && countryPrint.text.includes('截止日 ' + countryPrint.cutoff), '国家打印应包含经济日值、三个比率、来源和截止日');
    await go('personal');
    const syncedPersonal = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ selected: __efTest.chosen('时间尺度'), period: data.result.presentation.period }))`);
    assert.deepStrictEqual(syncedPersonal, { selected: 'day', period: 'day' });
    await go('regional');
    await shot('11-country-six-lands-day');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市人均').click(); true`); await sleep(300);
    const person = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { scale: r.scale, reference: r.pressure.reference, text: __efTest.text('#regional-result') }; })()`);
   assert.strictEqual(person.scale, 'person'); assert.ok(person.reference.includes('世界人均') && person.text.includes('城市人均边界'));
    assert.deepStrictEqual(await evaluate(`({ economic: 'economic' in window.EF.app.results().regional.result, card: !!document.querySelector('#regional-result .econ-card') })`), { economic: false, card: false }, '个人尺度不显示经济卡');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    pass('国家账户、个人区域尺度、年平均日与导出打印', { consumption: country.consumption, biocapacity: country.bc, carbon_bc: country.carbonBc, day_period: countryDay.period });
    pass('国家经济强度：数值与核心一致、日值输入流量只换算一次、比率不变、导出快照与个人尺度不附加', { consumption: countryEcon.econ.consumption.metrics, production: countryEcon.econ.production.metrics, day_gdp: countryEconDay.gdpDay });
    // 10b2. 国家时间序列脱钩：快照与核心一致、2023 缺口、口径与方案键盘切换、导出快照、城市不附加、390px
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '国家（中国 2023）').click(); true`); await sleep(350);
    const decRead = `(() => { const r = window.EF.app.results().regional.result, card = document.querySelector('#regional-result .decoupling-card'), body = card && card.querySelector('.decoupling-body'), rows = (sel) => [...card.querySelectorAll(sel + ' tbody tr')].map((tr) => [...tr.cells].map((td) => td.textContent.trim())); return { snapshot: r.economic && r.economic.decoupling, basis: body && body.dataset.basis, scheme: body && body.dataset.scheme, title: card && card.querySelector('h3').textContent, series: card ? rows('.decoupling-series') : [], pairs: card ? rows('.decoupling-pairs') : [], links: card ? rows('.decoupling-links') : [], gap: card && card.querySelector('[data-decoupling-gap]') ? card.querySelector('[data-decoupling-gap]').dataset.decouplingGap : null, text: card ? card.textContent : '' }; })()`;
    const decCore = await evaluate(`(() => { const D = window.EF.core.decoupling, run = (efBasis, classificationScheme) => D.forNational(window.EF.economicAccounts, window.EF.core.national.nationalAccount, { efBasis, classificationScheme }); return { config: window.EF.economicAccounts.decoupling, directional: { production: run('production', 'directional'), consumption: run('consumption', 'directional') }, 'tapio-2005': { production: run('production', 'tapio-2005'), consumption: run('consumption', 'tapio-2005') } }; })()`);
    const decLabels = { 'absolute-decoupling': '绝对脱钩', 'relative-decoupling': '相对脱钩', 'strong-decoupling': '强脱钩', 'weak-decoupling': '弱脱钩', 'expansive-coupling': '扩张耦合', 'expansive-negative-decoupling': '扩张负脱钩', 'strong-negative-decoupling': '强负脱钩', 'weak-negative-decoupling': '弱负脱钩', 'recessive-coupling': '衰退耦合', 'recessive-decoupling': '衰退脱钩', 'stable-pressure': '压力零增长' };
    const decPct = (x) => typeof x === 'number' ? (x * 100).toFixed(2) + '%' : '—', decFix = (x, n) => typeof x === 'number' ? x.toFixed(n) : '—';
    const decExpectPairs = (result) => result.pairs.map((p) => [p.fromYear + '→' + p.toYear, decPct(p.gEF), decPct(p.gGDP), decFix(p.elasticity, 3), decLabels[p.classification] || '—']);
    const decShownPairs = (view) => view.pairs.map((cells) => [cells[0], cells[2], cells[3], cells[4], cells[5]]);
    const decDefault = await evaluate(decRead);
    assert.deepStrictEqual(decDefault.snapshot, decCore, '发布快照中的 decoupling 应与核心四项结果完全一致');
    assert.strictEqual(decDefault.title, '时间序列脱钩（2018–2022）');
    assert.deepStrictEqual([decDefault.basis, decDefault.scheme], ['consumption', 'directional'], '默认应为消费口径 + 方向方案');
    assert.deepStrictEqual(decShownPairs(decDefault), decExpectPairs(decCore.directional.consumption), '默认年度对应显示核心消费/方向结果');
    assert.deepStrictEqual(decDefault.pairs.map((c) => c[0]), ['2018→2019', '2019→2020', '2020→2021', '2021→2022'], '不应生成 2022→2023 配对');
    const decLast = decCore.directional.consumption.series[decCore.directional.consumption.series.length - 1];
    assert.strictEqual(decLast.year, 2023); assert.strictEqual(decLast.realGdpIndex, null); assert.ok(typeof decLast.ef_gha === 'number', '2023 EF 应保留');
    assert.ok(!decCore.directional.consumption.pairs.some((p) => p.toYear === 2023) && !decCore['tapio-2005'].production.pairs.some((p) => p.toYear === 2023), '核心不应生成 2023 配对');
    const decRow2023 = decDefault.series.find((c) => c[0] === '2023');
    assert.ok(decRow2023 && decRow2023[1] === Math.round(decLast.ef_gha).toLocaleString('zh-CN') && decRow2023[2] === '—（缺失）' && decRow2023[3].includes('2023修订公告未发布对应实际增速'), '2023 行 EF 保留、实量指数缺失并说明原因：' + JSON.stringify(decRow2023));
    assert.deepStrictEqual(decDefault.series.map((c) => c[2]), decCore.directional.consumption.series.map((s) => typeof s.realGdpIndex === 'number' ? s.realGdpIndex.toFixed(4) : '—（缺失）'));
    assert.strictEqual(decDefault.gap, '2023'); assert.ok(decDefault.text.includes('不生成 2022→2023 配对') && decDefault.text.includes('未沿用初步核算5.2%'));
    for (const link of decCore.directional.consumption.gdpGrowthLinks) assert.ok(decDefault.links.some((c) => c[0] === link.fromYear + '→' + link.toYear && c[1].includes(link.releaseId) && c[2].includes(String(link.baseYear)) && c[3] === link.publishedAt && c[5] === link.dataCutoffAt), '应列出链接版本、基期与截止日：' + link.releaseId);
    assert.ok(decDefault.text.includes('不是不变价 GDP 金额') && decDefault.text.includes('不替代压力判断'), '应说明实量指数与压力判断边界');
    const decKey = (label) => evaluate(`(async () => { const field = __efTest.fieldNode('${label}', '#regional-result'); field.querySelector('[role=radio][aria-checked=true]').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await new Promise((r) => setTimeout(r, 150)); return { chosen: __efTest.chosen('${label}', '#regional-result'), focused: document.activeElement.dataset.value, inField: field.contains(document.activeElement) }; })()`);
    const decSchemeKey = await decKey('分类方案');
    assert.deepStrictEqual(decSchemeKey, { chosen: 'tapio-2005', focused: 'tapio-2005', inField: true }, '分类方案应可用方向键切换且焦点保留');
    const decTapio = await evaluate(decRead);
    assert.deepStrictEqual([decTapio.basis, decTapio.scheme], ['consumption', 'tapio-2005']);
    assert.deepStrictEqual(decShownPairs(decTapio), decExpectPairs(decCore['tapio-2005'].consumption), 'Tapio 消费口径应显示核心值');
    const decBasisKey = await decKey('足迹口径');
    assert.deepStrictEqual(decBasisKey, { chosen: 'production', focused: 'production', inField: true }, '足迹口径应可用方向键切换');
    const decProd = await evaluate(decRead);
    assert.deepStrictEqual([decProd.basis, decProd.scheme], ['production', 'tapio-2005']);
    assert.deepStrictEqual(decShownPairs(decProd), decExpectPairs(decCore['tapio-2005'].production), 'Tapio 生产口径应显示核心值');
    assert.deepStrictEqual(decProd.series.map((c) => c[1]), decCore['tapio-2005'].production.series.map((s) => typeof s.ef_gha === 'number' ? Math.round(s.ef_gha).toLocaleString('zh-CN') : '—'), '生产口径序列 EF 应来自核心');
    assert.ok(decProd.pairs.some((c) => c[5] === '扩张耦合'), '生产口径 Tapio 应出现扩张耦合');
    await evaluate(`__efTest.choose('分类方案', 'directional', '#regional-result'); true`); await sleep(120);
    const decProdDirectional = await evaluate(decRead);
    assert.deepStrictEqual(decShownPairs(decProdDirectional), decExpectPairs(decCore.directional.production), '方向方案生产口径应显示核心值');
    await evaluate(`document.querySelector('#regional-result .decoupling-card').scrollIntoView({ block: 'start' }); true`);
    await shot('15-country-decoupling-production');
    await evaluate(`__efTest.choose('足迹口径', 'consumption', '#regional-result'); true`); await sleep(120);
    const decExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ scale: data.result.scale, decoupling: data.result.economic.decoupling }))`);
    assert.strictEqual(decExport.scale, 'country'); assert.deepStrictEqual(decExport.decoupling, decCore, '导出 regional 快照应包含 decoupling 对象');
    const decPrint = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return __efTest.text('#print-area'); })()`);
    assert.ok(decPrint.includes('时间序列脱钩（2018–2022，方向方案）') && decPrint.includes('2021→2022') && decPrint.includes('绝对脱钩') && decPrint.includes('2022→2023'), '打印应包含脱钩期间、分类与 2023 缺口');
    await evaluate(`document.querySelector('#regional-result .decoupling-card').scrollIntoView({ block: 'start' }); true`);
    await shot('15-country-decoupling');
    await viewport(390, 844, true);
    const decMobile = {};
    for (const scheme of ['directional', 'tapio-2005']) {
      await evaluate(`__efTest.choose('分类方案', '${scheme}', '#regional-result'); document.querySelectorAll('#regional-result .decoupling-card details').forEach((d) => { d.open = true; }); true`); await sleep(200);
      decMobile[scheme] = await evaluate(`(() => { const card = document.querySelector('#regional-result .decoupling-card'); card.scrollIntoView({ block: 'start' }); const vw = window.innerWidth, wide = [...card.querySelectorAll('*')].filter((n) => !n.closest('.sr-only') && n.getClientRects().length > 0).filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length, scrollers = [...card.querySelectorAll('.table-wrap')].filter((n) => n.scrollWidth > n.clientWidth + 1).length; return { ...__efTest.overflow(), wide, scrollers, cardFits: card.scrollWidth <= card.clientWidth + 1 }; })()`);
      assert.ok(decMobile[scheme].sw <= decMobile[scheme].vw && decMobile[scheme].wide === 0 && decMobile[scheme].scrollers === 0 && decMobile[scheme].cardFits, '脱钩卡 390px 不应横向溢出：' + scheme + ' ' + JSON.stringify(decMobile[scheme]));
    }
    await evaluate(`document.querySelector('#regional-result .decoupling-card').scrollIntoView({ block: 'start' }); true`);
    await shot('15-country-decoupling-mobile');
    await evaluate(`__efTest.choose('分类方案', 'directional', '#regional-result'); window.scrollTo(0, 0); true`); await sleep(120);
    await viewport(1440, 1000);
    // 国家总量情景只使用已应用的年度消费口径结果。
    const scenarioState = `(() => {
      const entry = window.EF.app.results().regional;
      const card = document.querySelector("#regional-result .scenario-card");
      const read = (key) => card.querySelector("[data-scenario=" + key + "]");
      return { applied: entry.result.economic.scenario || null, assumptions: entry.input.scenario || null,
        status: read("status").dataset.state, period: entry.result.presentation.period,
        invalid: read("gdp").getAttribute("aria-invalid"), text: card.textContent,
        ordered: !!card.querySelector(".scenario-violations ~ .table-wrap"),
        rows: [...card.querySelectorAll("tbody tr")].map((r) => r.textContent) };
    })()`;
    const setScenario = (fields) => evaluate(`(() => {
      for (const [key, value] of Object.entries(${JSON.stringify(fields)})) {
        const field = document.querySelector("[data-scenario=" + key + "]");
        field.value = value; field.dispatchEvent(new Event("input", { bubbles: true }));
      } return true;
    })()`);
    const applyScenario = () => evaluate('document.querySelector("[data-scenario=apply]").click(); true');
    const scenarioPeriod = (label) => evaluate(`[...document.querySelectorAll('#tab-regional button')].find((b) => b.textContent.trim() === '${label}').click(); true`);
    assert.equal((await evaluate(scenarioState)).status, 'idle');
    await setScenario({ gdp: 5, ef: 2, limit: 1 });
    const draft = await evaluate(scenarioState);
    assert.equal(draft.status, 'pending'); assert.equal(draft.applied, null); assert.equal(draft.assumptions, null);
    await applyScenario();
    const applied = await evaluate(scenarioState);
    assert.equal(applied.applied.validationStatus, 'unverified');
    assert.deepStrictEqual(applied.assumptions, { gdpDeltaPct: 5, efDeltaPct: 2, maxTotalEfIncreasePct: 1 });
    assert.ok(applied.ordered && applied.applied.violations.length === 1 && applied.text.includes('超出设定上限'));
    assert.ok(applied.rows.length === 4 && applied.rows[2].includes('2.86%') && !applied.rows[3].includes('%'));
    await setScenario({ gdp: -100 }); await applyScenario();
    const badDraft = await evaluate(scenarioState);
    assert.equal(badDraft.invalid, 'true'); assert.equal(badDraft.status, 'invalid');
    assert.deepStrictEqual(badDraft.applied, applied.applied);
    await scenarioPeriod('年平均日');
    const daily = await evaluate(scenarioState);
    assert.equal(daily.period, 'day'); assert.ok(daily.text.includes('仍按年度'));
    assert.deepStrictEqual(daily.rows, applied.rows);
    const exportedScenario = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ input: data.input.scenario, run: data.result.economic.scenario }))`);
    assert.deepStrictEqual(exportedScenario, { input: applied.assumptions, run: applied.applied });
    const printScenario = await evaluate(`EF.app.printResult(); __efTest.text('#print-area')`);
    assert.ok(printScenario.includes('国家总量情景（2023 年度') && printScenario.includes('未独立验证') && printScenario.includes(applied.applied.violations[0]) && printScenario.includes('2.86%'));
    await scenarioPeriod('年度');
    await setScenario({ gdp: 5 });
    await viewport(390, 844, true);
    const scenarioMobile = await evaluate(`(() => { const card = document.querySelector('.scenario-card'); card.scrollIntoView({ block: 'start' }); return { ...__efTest.overflow(), fits: [...card.querySelectorAll('.table-wrap, .scenario-result')].every((x) => x.scrollWidth <= x.clientWidth + 1) }; })()`);
    assert.ok(scenarioMobile.fits && scenarioMobile.sw <= scenarioMobile.vw);
    await shot('16-country-scenario-mobile');
    await viewport(1440, 1000);
    await evaluate(`document.querySelector('.scenario-card').scrollIntoView({ block: 'start' }); true`);
    await shot('16-country-scenario');
    await setScenario({ ef: -100, limit: "" }); await applyScenario();
    const surplus = await evaluate(scenarioState);
    assert.equal(surplus.applied.scenario.deficitStatus, 'surplus'); assert.ok(surplus.rows[3].includes('盈余'));
    assert.equal(surplus.applied.constraints.maxTotalEfIncreasePct, null);
    await evaluate(`document.querySelector('[data-scenario=reset]').click(); true`);
    const resetScenario = await evaluate(scenarioState);
    assert.equal(resetScenario.status, 'idle'); assert.equal(resetScenario.applied, null); assert.equal(resetScenario.assumptions, null);
    pass('国家总量情景：超限前置、无效草稿、年度快照、打印导出、赤字变号、清除与 390px', { violations: applied.applied.violations, mobile: scenarioMobile });

    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); true`); await sleep(350);
    const decCity = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { scale: r.scale, decoupling: !!(r.economic && 'decoupling' in r.economic), card: !!document.querySelector('#regional-result .decoupling-card') }; })()`);
    assert.deepStrictEqual(decCity, { scale: 'city', decoupling: false, card: false }, '城市尺度不附加脱钩');
    pass('国家时间序列脱钩：快照与核心一致、2023 缺口无配对、口径与方案键盘切换、导出快照、城市不附加、390px', { consumption_directional: decDefault.pairs, production_tapio: decProd.pairs, index_2023: decLast.realGdpIndex, mobile: decMobile, keyboard: [decSchemeKey, decBasisKey] });

    // 10c. 城市经济数据：缺项 → 无效输入保护 → 有效 GDP 来源 → 计算 → 刷新保存；键盘与 390px
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); true`); await sleep(300);
    await evaluate(`__efTest.closeToasts(); __efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    await evaluate(`__efTest.set('其他石油制品', '0'); true`); await sleep(400);
    const cityEconMissing = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { scale: r.scale, production: r.economic.production, consumption: r.economic.consumption, savedGdp: window.EF.app.store.get('regional').economic.gdpValue_亿元, gdpField: __efTest.field('GDP').value, text: __efTest.text('#regional-result') }; })()`);
    assert.strictEqual(cityEconMissing.scale, 'city'); assert.strictEqual(cityEconMissing.savedGdp, null); assert.strictEqual(cityEconMissing.gdpField, '', '预置不应沿用旧 GDP');
    assert.strictEqual(cityEconMissing.production.inputs.gdp_亿元, null); assert.ok(['footprintIntensity', 'deficitIntensity', 'economicOutputPerGha'].every((m) => cityEconMissing.production.metrics[m].value === null && cityEconMissing.consumption.metrics[m].value === null), '缺 GDP 时不应计算经济强度');
    assert.ok(['economic.gdpValue_亿元', 'economic.releaseStage', 'economic.releaseId', 'economic.publishedAt', 'economic.sourceTitle', 'economic.sourceUrl', 'gdp'].every((k) => cityEconMissing.production.missing.includes(k)), JSON.stringify(cityEconMissing.production.missing));
    assert.ok(cityEconMissing.consumption.missing.includes('ef_consumption'));
    assert.ok(cityEconMissing.text.includes('经济缺项（未用 0 或旧值填充）') && cityEconMissing.text.includes('GDP 数值') && cityEconMissing.text.includes('来源 URL（HTTPS）') && cityEconMissing.text.includes('未提供调入调出，消费口径不可用；不回退生产口径'));
    await evaluate(`document.querySelector('#regional-form [data-section=economic]').open = true; true`);
    const econKeys = await evaluate(`(async () => { const k = (key) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return new Promise((r) => setTimeout(r, 150)); }; __efTest.fieldNode('价格口径').querySelector('[role=radio][aria-checked=true]').focus(); await k('ArrowRight'); const a = [__efTest.chosen('价格口径'), document.activeElement.dataset.value, __efTest.fieldNode('不变价基期').hidden]; await k('ArrowLeft'); const b = [__efTest.chosen('价格口径'), __efTest.fieldNode('不变价基期').hidden]; const tabbable = ['GDP', '发布阶段', '发布版本号', '发布日期', '来源标题', '来源 URL'].every((label) => __efTest.field(label).tabIndex >= 0 && !__efTest.field(label).disabled); return { a, b, tabbable }; })()`);
    assert.deepStrictEqual(econKeys, { a: ['constant', 'constant', false], b: ['current', true], tabbable: true }, '价格口径应可用方向键切换并联动基期字段');
    await evaluate(`__efTest.set('GDP', '-5'); __efTest.set('来源 URL', 'http://example.com/report'); __efTest.set('发布日期', '2021-02-30'); true`); await sleep(400);
    const cityEconInvalid = await evaluate(`({ gdp: __efTest.field('GDP').getAttribute('aria-invalid'), url: __efTest.fieldNode('来源 URL').querySelector('.field-error').textContent, date: __efTest.fieldNode('发布日期').querySelector('.field-error').textContent, stale: __efTest.text('#regional-result').includes('结果未更新'), saved: window.EF.app.store.get('regional').economic, resultGdp: window.EF.app.results().regional.result.economic.production.inputs.gdp_亿元 })`);
    assert.strictEqual(cityEconInvalid.gdp, 'true'); assert.ok(cityEconInvalid.url.includes('https://') && cityEconInvalid.date.includes('YYYY-MM-DD') && cityEconInvalid.stale);
    assert.strictEqual(cityEconInvalid.saved.gdpValue_亿元, null); assert.strictEqual(cityEconInvalid.saved.sourceUrl, ''); assert.strictEqual(cityEconInvalid.resultGdp, null, '无效经济输入不应进入结果或存档');
    const cityEconInput = { gdpValue_亿元: 2702.19, priceMode: 'current', baseYear: null, releaseStage: 'initial', releaseId: 'browser-check-sm-2020', publishedAt: '2021-03-30', sourceTitle: '浏览器检查用城市 GDP 来源（测试数据）', sourceUrl: 'https://example.org/sanming-2020-gdp', sourceRegionName: '三明市', sourceYear: 2020, sourceConfirmed: true };
    await evaluate(`__efTest.set('GDP', '2702.19'); __efTest.set('发布阶段', 'initial'); __efTest.set('发布版本号', 'browser-check-sm-2020'); __efTest.set('发布日期', '2021-03-30'); __efTest.set('来源标题', '浏览器检查用城市 GDP 来源（测试数据）'); __efTest.set('来源 URL', 'https://example.org/sanming-2020-gdp'); true`); await sleep(500);
    const cityEconRead = `(() => { const r = window.EF.app.results().regional.result; return { production: r.economic.production, consumption: r.economic.consumption, ef: r.ef_production.gha, bc: r.bc.gha, saved: window.EF.app.store.get('regional').economic, input: window.EF.app.results().regional.input.economic, text: __efTest.text('#regional-result'), fields: ['GDP', '发布阶段', '发布版本号', '发布日期', '来源标题', '来源 URL'].map((label) => __efTest.field(label).value), price: __efTest.chosen('价格口径') }; })()`;
    const cityEcon = await evaluate(cityEconRead), cityGdp10k = 2702.19 * 10000;
    assert.deepStrictEqual(cityEcon.saved, cityEconInput); assert.deepStrictEqual(cityEcon.input, cityEconInput);
    assert.deepStrictEqual(cityEcon.production.missing, [], JSON.stringify(cityEcon.production.missing));
    assert.ok(Math.abs(cityEcon.production.metrics.footprintIntensity.value - cityEcon.ef / cityGdp10k) < 1e-12 && Math.abs(cityEcon.production.metrics.deficitIntensity.value - (cityEcon.ef - cityEcon.bc) / cityGdp10k) < 1e-12 && Math.abs(cityEcon.production.metrics.economicOutputPerGha.value - cityGdp10k / cityEcon.ef) < 1e-9);
    assert.ok(cityEcon.consumption.missing.includes('ef_consumption') && cityEcon.consumption.metrics.footprintIntensity.value === null, '消费口径不可用时不得回退生产口径');
    assert.ok(cityEcon.text.includes(cityEcon.production.metrics.footprintIntensity.value.toFixed(4)) && cityEcon.text.includes(cityEcon.production.metrics.economicOutputPerGha.value.toFixed(4)) && cityEcon.text.includes('用户提供，未经本项目独立复核') && cityEcon.text.includes('初步核算 · browser-check-sm-2020') && cityEcon.text.includes('2021-03-30') && cityEcon.text.includes('生产压力与区域供给差额强度') && cityEcon.text.includes('未经本项目独立官方复核'));
    assert.ok(!cityEcon.text.includes('经济缺项（未用 0 或旧值填充）'));
    const cityPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; EF.app.printResult(); return { text: __efTest.text('#print-area'), source: r.economic.production.sources.gdp.title, cutoff: '截止日 不适用（用户提供数据）' }; })()`);
    assert.ok(cityPrint.text.includes('经济协同（强度与差额）') && cityPrint.text.includes(cityPrint.source) && cityPrint.text.includes(cityPrint.cutoff), '城市打印应显示经济来源与不适用截止日');
    await evaluate(`document.querySelector('#regional-result .econ-card').scrollIntoView({ block: 'start' }); true`);
    await shot('12-city-economic');
    await load('#/regional');
    const cityEconReload = await evaluate(cityEconRead);
    assert.deepStrictEqual(cityEconReload.fields, ['2702.19', 'initial', 'browser-check-sm-2020', '2021-03-30', '浏览器检查用城市 GDP 来源（测试数据）', 'https://example.org/sanming-2020-gdp'], '刷新后应恢复经济字段');
    assert.strictEqual(cityEconReload.price, 'current'); assert.deepStrictEqual(cityEconReload.saved, cityEconInput);
    assert.strictEqual(cityEconReload.production.metrics.footprintIntensity.value, cityEcon.production.metrics.footprintIntensity.value, '刷新后经济强度应一致');
    await evaluate(`__efTest.set('区域名称', '厦门市'); true`); await sleep(400);
    const cityEconNameChanged = await evaluate(`EF.app.results().regional.result.economic.production`);
    assert.ok(Object.values(cityEconNameChanged.metrics).every((metric) => metric.value === null), '已确认状态下直接改名也必须暂停经济强度');
    assert.strictEqual(cityEconNameChanged.sources.gdp.regionName, '三明市'); assert.strictEqual(cityEconNameChanged.sources.gdp.dataYear, 2020);
    await evaluate(`__efTest.set('区域名称', '三明市'); true`); await sleep(400);
    const cityEconNameReturned = await evaluate(`EF.app.results().regional.input.economic`);
    assert.strictEqual(cityEconNameReturned.sourceConfirmed, false, '直接改名后切回原名也不能自动确认');
    await evaluate(`__efTest.set('核算年份', '2023'); true`); await sleep(400);
    const cityEconYearChanged = await evaluate(`(() => { const entry = EF.app.results().regional, saved = EF.app.store.get('regional'); return { input: entry.input, production: entry.result.economic.production, saved, context: __efTest.text('[data-economic-source-context]') }; })()`);
    assert.strictEqual(cityEconYearChanged.input.year, 2023); assert.strictEqual(cityEconYearChanged.input.economic.sourceYear, 2020); assert.strictEqual(cityEconYearChanged.input.economic.sourceConfirmed, false);
    assert.ok(Object.values(cityEconYearChanged.production.metrics).every((metric) => metric.value === null), '改年后确认前不得保留任何经济强度');
    assert.ok(cityEconYearChanged.production.missing.includes('economic.sourceConfirmation') && cityEconYearChanged.production.missing.includes('yearMismatch'));
    assert.strictEqual(cityEconYearChanged.production.sources.gdp.dataYear, 2020); assert.strictEqual(cityEconYearChanged.saved.economic.sourceYear, 2020);
    assert.ok(cityEconYearChanged.context.includes('来源录入时地区与数据年：三明市 · 2020 年') && cityEconYearChanged.context.includes('当前：三明市 · 2023 年'));
    await evaluate(`__efTest.set('核算年份', '2020'); true`); await sleep(400);
    const cityEconReturned = await evaluate(`EF.app.results().regional.result.economic.production`);
    assert.ok(Object.values(cityEconReturned.metrics).every((metric) => metric.value === null), '切回原年份也不能自动重新确认');
    await evaluate(`__efTest.set('核算年份', '2023'); true`); await sleep(400);
    await evaluate(`__efTest.set('区域名称', '厦门市'); true`); await sleep(400);
    const cityEconMisboundOutput = await evaluate(`(async () => { const { data } = await __efTest.download(() => EF.app.exportResult()); window.print = () => {}; EF.app.printResult(); return { input: data.input, production: data.result.economic.production, print: __efTest.text('#print-area') }; })()`);
    assert.strictEqual(cityEconMisboundOutput.input.name, '厦门市'); assert.strictEqual(cityEconMisboundOutput.input.year, 2023);
    assert.strictEqual(cityEconMisboundOutput.input.economic.sourceRegionName, '三明市'); assert.strictEqual(cityEconMisboundOutput.input.economic.sourceYear, 2020);
    assert.ok(Object.values(cityEconMisboundOutput.production.metrics).every((metric) => metric.value === null), '导出不得把旧来源标为厦门 2023 并计算');
    assert.ok(cityEconMisboundOutput.print.includes('GDP 来源地区：三明市；来源数据年：2020 年'), '打印必须保留来源自身地区与数据年');
    await load('#/regional');
    const cityEconPendingReload = await evaluate(cityEconRead);
    assert.strictEqual(cityEconPendingReload.input.sourceRegionName, '三明市'); assert.strictEqual(cityEconPendingReload.input.sourceYear, 2020); assert.strictEqual(cityEconPendingReload.input.sourceConfirmed, false);
    assert.ok(Object.values(cityEconPendingReload.production.metrics).every((metric) => metric.value === null), '重开后不得自动确认旧来源');
    await evaluate(`document.querySelector('#regional-form [data-section=economic]').open = true; document.querySelector('[data-action=confirm-economic-source]').click(); true`); await sleep(400);
    const cityEconReconfirmed = await evaluate(cityEconRead);
    assert.strictEqual(cityEconReconfirmed.input.sourceRegionName, '厦门市'); assert.strictEqual(cityEconReconfirmed.input.sourceYear, 2023); assert.strictEqual(cityEconReconfirmed.input.sourceConfirmed, true);
    assert.ok(cityEconReconfirmed.production.metrics.footprintIntensity.value > 0 && cityEconReconfirmed.production.metrics.economicOutputPerGha.value > 0 && cityEconReconfirmed.production.metrics.deficitIntensity.value !== null);
    await evaluate(`__efTest.set('区域名称', '三明市'); __efTest.set('核算年份', '2020'); true`); await sleep(400);
    await evaluate(`document.querySelector('[data-action=confirm-economic-source]').click(); true`); await sleep(400);
    const cityEconRestored = await evaluate(cityEconRead);
    assert.deepStrictEqual(cityEconRestored.saved, cityEconInput); assert.deepStrictEqual(cityEconRestored.production.missing, []);
    // 实测日切换空间尺度不会更新年度缓存。退出时须恢复所选尺度，保留无效草稿和最近有效输入。
    await evaluate(`__efTest.choose('时间尺度', 'year'); __efTest.set('GDP', '-5'); true`);
    const scaleTransitions = [];
    for (const [scale, period] of [['person', 'year'], ['city', 'year'], ['person', 'day'], ['city', 'day']]) {
      const actual = await evaluate(`(async () => {
        __efTest.choose('时间尺度', 'observed'); __efTest.choose('空间尺度', '${scale}'); __efTest.choose('时间尺度', '${period}');
        const entry = EF.app.results().regional;
        const { data } = await __efTest.download(() => EF.app.exportResult());
        window.print = () => {}; EF.app.printResult();
        const print = document.getElementById('print-area').textContent;
        return { scale: entry.result.scale, selected: __efTest.chosen('空间尺度'), period: entry.result.presentation.period,
          same: JSON.stringify(data.result) === JSON.stringify(entry.result) && JSON.stringify(data.input) === JSON.stringify(entry.input),
          gdp: data.result.economic?.production.inputs.gdp_亿元 ?? null, hasEconomic: !!data.result.economic,
          card: !!document.querySelector('#regional-result .econ-card'), printed: print.includes('经济协同（强度与差额）'),
          stale: __efTest.text('#regional-result').includes('结果未更新') && __efTest.field('GDP').value === '-5',
          savedGdp: EF.app.store.get('regional').economic.gdpValue_亿元 };
      })()`);
      const city = scale === 'city';
      assert.deepStrictEqual(actual, { scale, selected: scale, period, same: true, gdp: city ? 2702.19 : null, hasEconomic: city, card: city, printed: city, stale: true, savedGdp: 2702.19 });
      scaleTransitions.push(actual);
    }
    await evaluate(`__efTest.set('GDP', '2702.19'); true`);
    pass('实测日退出后城市与城市人均双向切换，保留有效年度输入、打印与导出', scaleTransitions);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const cityEconDay = await evaluate(`({ inputs: document.querySelector('#regional-result [data-econ-inputs=production]').textContent, ratio: window.EF.app.results().regional.result.economic.production.metrics.footprintIntensity.value, text: __efTest.text('#regional-result') })`);
    assert.ok(cityEconDay.inputs.includes((2702.19 / 365).toFixed(2) + ' 亿元/日') && cityEconDay.inputs.includes((cityEcon.ef / 365).toFixed(2) + ' gha/日'), cityEconDay.inputs);
    assert.strictEqual(cityEconDay.ratio, cityEcon.production.metrics.footprintIntensity.value); assert.ok(cityEconDay.text.includes(cityEconDay.ratio.toFixed(4)));
    const cityEconExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ period: data.result.presentation.period, input: data.input.economic, intensity: data.result.economic.production.metrics.footprintIntensity.value, gdp: data.result.economic.production.inputs.gdp_亿元 }))`);
    assert.deepStrictEqual(cityEconExport, { period: 'day', input: cityEconInput, intensity: cityEcon.production.metrics.footprintIntensity.value, gdp: 2702.19 });
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(150);
    await viewport(390, 844, true);
    const econMobile = {};
    for (const scale of ['城市', '国家（中国 2023）']) {
      await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '${scale}').click(); true`); await sleep(350);
      econMobile[scale] = await evaluate(`(() => { const card = document.querySelector('#regional-result .econ-card'); card.scrollIntoView({ block: 'start' }); const vw = window.innerWidth, wide = [...card.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > vw + 1).length, form = document.querySelector('#regional-form [data-section=economic]'); return { ...__efTest.overflow(), wide, formWide: form && !form.closest('[hidden]') ? [...form.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > vw + 1).length : 0 }; })()`);
      assert.ok(econMobile[scale].sw <= econMobile[scale].vw && econMobile[scale].wide === 0 && econMobile[scale].formWide === 0, scale + ' 经济卡 390px 不应横向溢出：' + JSON.stringify(econMobile[scale]));
      await shot(scale === '城市' ? '13-city-economic-mobile' : '13-country-economic-mobile');
    }
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '城市').click(); document.querySelector('#regional-form [data-section=economic]').scrollIntoView({ block: 'start' }); true`); await sleep(300);
    await shot('13-city-economic-form-mobile');
    await viewport(1440, 1000);
    await evaluate(`window.scrollTo(0, 0); __efTest.closeToasts(); __efTest.click('清空'); true`); await sleep(400);
    const cityEconCleared = await evaluate(`({ saved: window.EF.app.store.get('regional').economic, gdp: __efTest.field('GDP').value, resultGdp: window.EF.app.results().regional.result.economic.production.inputs.gdp_亿元 })`);
    assert.deepStrictEqual(cityEconCleared, { saved: { gdpValue_亿元: null, priceMode: 'current', baseYear: null, releaseStage: '', releaseId: '', publishedAt: '', sourceTitle: '', sourceUrl: '', sourceRegionName: '', sourceYear: null, sourceConfirmed: false }, gdp: '', resultGdp: null }, '清空不应沿用旧 GDP');
    pass('城市经济数据：缺项、无效输入保护、有效 GDP 来源计算、刷新保存、日值与导出、键盘与 390px', { intensity: cityEcon.production.metrics.footprintIntensity.value, deficit_intensity: cityEcon.production.metrics.deficitIntensity.value, mobile: econMobile, keyboard: econKeys });

    // 10d. T04 区域六类与跨尺度对照：缺个人入口、同城两份个人答案、同一快照导出打印、无效输入、刷新恢复、旧存档、键盘与 390px
    await load('#/regional', { clear: true });
    await evaluate(`__efTest.edition('详细版')`); await sleep(200);
    const t04Read = `(() => { const entry = window.EF.app.results().regional; return { cmp: entry.result.comparison, six: entry.result.six_classes, input: entry.input, scale: entry.result.scale, missing: entry.result.ef_production.missing, text: __efTest.text('#regional-result') }; })()`;
    const t04Empty = await evaluate(t04Read);
    assert.strictEqual(t04Empty.cmp.columns.person.status, 'missing'); assert.ok(t04Empty.text.includes('还没有本人问卷结果') && t04Empty.text.includes('填写个人问卷'));
    assert.deepStrictEqual(t04Empty.missing.filter((key) => ['grain', 'vegetables', 'meat'].includes(key)), ['grain', 'vegetables', 'meat'], '默认的三行空白生物资源应列为缺项');
    assert.ok(t04Empty.text.includes('粮食（原粮）数量（该行未填）') && t04Empty.text.includes('不需要的行请删除'));
    assert.strictEqual(await evaluate(`__efTest.chosen('空间尺度')`), 'city');
    assert.deepStrictEqual(await evaluate(`[...__efTest.fieldNode('空间尺度').querySelectorAll('[role=radio]')].map((b) => b.textContent.trim())`), ['城市人均', '城市', '国家（中国 2023）']);
    const t04Tags = await evaluate(`(async () => { const tags = () => [...document.querySelectorAll('#regional-form [data-list=bio] .land-tag')].map((t) => t.textContent); const first = tags(); const select = document.querySelector('#regional-form [data-list=bio] select'); select.value = 'timber'; select.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 100)); const changed = tags()[0]; select.value = 'grain'; select.dispatchEvent(new Event('change', { bubbles: true })); return { first, changed, described: document.getElementById(select.getAttribute('aria-describedby')).textContent }; })()`);
    assert.deepStrictEqual(t04Tags, { first: ['耕地 · 生产', '耕地 · 生产', '草地 · 生产'], changed: '林地 · 生产', described: '耕地 · 生产' }, '生物资源行应标示产品地类与生产口径');
    await evaluate(`document.querySelector('#regional-form [data-section=trade]').open = true; __efTest.click('添加调入行'); true`); await sleep(200);
    assert.strictEqual(await evaluate(`document.querySelector('#regional-form [data-list=imports] .land-tag').textContent`), '耕地 · 调入');
    await evaluate(`[...document.querySelectorAll('#regional-form [data-list=imports] button')].find((b) => b.getAttribute('aria-label') === '删除第 1 行').click(); true`); await sleep(200);
    const t04Guide = await evaluate(`(() => { const rows = [...document.querySelectorAll('#regional-form .guide-table tbody tr')].map((r) => [...r.cells].map((c) => c.textContent)); return { count: rows.length, carbon: rows[5] }; })()`);
    assert.strictEqual(t04Guide.count, 6); assert.ok(t04Guide.carbon[2].includes('不适用'), '录入指引中碳供给应为不适用');
    await evaluate(`__efTest.closeToasts(); __efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    await evaluate(`__efTest.set('其他石油制品', '0'); true`); await sleep(400);
    const t04City = await evaluate(t04Read);
    assert.deepStrictEqual(t04City.missing, []); assert.strictEqual(t04City.cmp.columns.city.status, 'complete');
    assert.deepStrictEqual(t04City.six.rows.map((row) => row.production.status), ['known', 'known', 'known', 'known', 'known', 'known']);
    assert.strictEqual(t04City.six.rows[5].supply.status, 'not_applicable');
    const t04EconRead = `(() => { const r = window.EF.app.results().regional.result; return { missing: r.ef_production.missing, deficit: r.deficit_per_capita_deducted, ratio: r.pressure.pressure_ratio, econ: r.economic.production.missing, intensity: r.economic.production.metrics.footprintIntensity.value, city: r.comparison.columns.city.status, diff: r.comparison.differences[0].status, six: r.six_classes.rows[0].missing.map((item) => item.id), text: __efTest.text('#regional-result') }; })()`;
    assert.ok(!(await evaluate(t04EconRead)).econ.includes('ef'), '完整城市足迹不应列为经济缺项');
    await evaluate(`__efTest.closeToasts(); __efTest.click('添加一行'); true`); await sleep(400);
    const t04BlankRow = await evaluate(t04EconRead);
    assert.deepStrictEqual([t04BlankRow.missing, t04BlankRow.deficit, t04BlankRow.ratio, t04BlankRow.intensity, t04BlankRow.city, t04BlankRow.diff], [['grain'], null, null, null, 'partial', 'blocked'], '数量留空的生产行应阻断压力、赤字与对照差值');
    assert.ok(t04BlankRow.econ.includes('ef') && t04BlankRow.six.some((id) => /^bio\.\d+\.grain$/.test(id)) && t04BlankRow.text.includes('粮食（原粮）数量（该行未填）'), '留空生产行应进入经济缺项、六类缺项与提示');
    await evaluate(`(() => { const rows = [...document.querySelectorAll('#regional-form [data-list=bio] button')].filter((b) => (b.getAttribute('aria-label') || '').startsWith('删除第')); rows[rows.length - 1].click(); return true; })()`); await sleep(400);
    assert.deepStrictEqual((await evaluate(t04Read)).missing, [], '删除空白行后恢复完整结果');
    const t04Main = await evaluate(`({ ef: __efTest.row('#regional-result .scale-table', '生态足迹（生产口径）'), bc: __efTest.row('#regional-result .scale-table', '承载力（扣 12%）'), def: __efTest.row('#regional-result .scale-table', '赤字/盈余（扣 12%）'), r: window.EF.app.results().regional.result, six: __efTest.row('#regional-result .six-class-table', '森林碳吸收') })`);
    assert.strictEqual(t04Main.ef[1], Math.round(t04Main.r.ef_production.gha).toLocaleString('zh-CN')); assert.strictEqual(t04Main.ef[2], t04Main.r.ef_production.per_capita.toFixed(4));
    assert.strictEqual(t04Main.bc[2], t04Main.r.bc.per_capita_deducted.toFixed(4)); assert.strictEqual(t04Main.def[2], t04Main.r.deficit_per_capita_deducted.toFixed(4)); assert.strictEqual(t04Main.def[3], '生态赤字');
    assert.ok(Math.abs(t04Main.r.ef_production.gha / t04Main.r.population - t04Main.r.ef_production.per_capita) < 1e-4, '城市人均 = 全市总量 ÷ 人口');
    assert.ok(t04Main.six[2] === '不适用' && t04Main.six[3] === '无' && t04Main.six[4].includes('电力') === false && t04Main.six[4].includes('燃料'), '碳供给不适用并列来源：' + JSON.stringify(t04Main.six));
    await evaluate(`document.querySelector('#regional-result .six-class-card').scrollIntoView({ block: 'start' }); true`);
    await shot('17-regional-six-classes');
    await evaluate(`document.getElementById('regional-result').scrollTop = 0; window.scrollTo(0, 0); true`);
    await evaluate(`document.querySelector('#regional-result [data-role=fill-personal]').focus(); true`);
    await press('Enter', 'Enter', 13); await sleep(500);
    assert.strictEqual(await evaluate('location.hash'), '#/personal', '键盘 Enter 应从区域页进入个人问卷');
    await evaluate(`__efTest.set('公交', 1000); true`); await sleep(400);
    const t04PersonA = await evaluate(`({ total: window.EF.app.results().personal.result.total_gha, input: window.EF.app.results().personal.input })`);
    await go('regional');
    const t04A = await evaluate(t04Read);
    assert.strictEqual(t04A.cmp.columns.person.per_capita, t04PersonA.total); assert.strictEqual(t04A.cmp.columns.person.snapshot.source, 'personal-page'); assert.deepStrictEqual(t04A.cmp.columns.person.snapshot.input, t04PersonA.input);
    assert.deepStrictEqual(t04A.cmp.columns.city, t04City.cmp.columns.city); assert.deepStrictEqual(t04A.cmp.columns.country, t04City.cmp.columns.country);
    await go('personal'); await evaluate(`__efTest.set('公交', 20000); __efTest.set('海洋吸收份额口径', 'anthro', '#tab-personal'); true`); await sleep(400);
    const t04PersonB = await evaluate(`({ total: window.EF.app.results().personal.result.total_gha, input: window.EF.app.results().personal.input })`);
    assert.notStrictEqual(t04PersonB.total, t04PersonA.total, '两份个人答案应不同');
    await go('regional');
    const t04B = await evaluate(t04Read);
    assert.strictEqual(t04B.cmp.columns.person.per_capita, t04PersonB.total); assert.strictEqual(t04B.cmp.columns.person.snapshot.input.transport.bus_pkm, 20000);
    assert.strictEqual(t04B.cmp.columns.person.snapshot.options.oceanMode, 'anthro', '本人列快照应记录个人页所选海洋吸收口径'); assert.ok(t04B.cmp.columns.person.parameters.includes('人为排放口径'));
    assert.deepStrictEqual(t04B.cmp.columns.city, t04A.cmp.columns.city, '个人答案变化不应改变城市列'); assert.deepStrictEqual(t04B.cmp.columns.country, t04A.cmp.columns.country, '个人答案变化不应改变国家列');
    assert.deepStrictEqual(t04B.input, t04A.input, '区域快照的城市输入不应随个人答案变化'); assert.deepStrictEqual(t04B.cmp.differences[0], t04A.cmp.differences[0]);
    const t04Cells = await evaluate(`__efTest.row('#regional-result .compare-table', '合计')`);
    assert.deepStrictEqual(t04Cells.slice(1), [t04PersonB.total.toFixed(4), t04B.cmp.columns.city.per_capita.toFixed(4), t04B.cmp.columns.country.per_capita.toFixed(4)]);
    assert.ok(t04B.text.includes('个人研究版最近有效快照 #') && t04B.text.includes('不排名') && t04B.text.includes('相对消费基准') && t04B.text.includes('不相减'));
    const t04Export = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ kind: data.kind, keys: Object.keys(data), cmp: data.result.comparison, input: data.input, six: data.result.six_classes.rows.length, options: data.result.options }))`);
    assert.strictEqual(t04Export.kind, 'regional'); assert.strictEqual(t04Export.keys.length, 8); assert.deepStrictEqual(t04Export.cmp, t04B.cmp, '导出应使用同一 regional 快照'); assert.deepStrictEqual(t04Export.input, t04B.input); assert.strictEqual(t04Export.six, 6);
    assert.strictEqual(t04Export.cmp.columns.person.snapshot.options.oceanMode, 'anthro', '区域导出应包含本人参数选择');
    assert.strictEqual(await evaluate(`(() => { const snap = window.EF.app.results().regional.result.comparison.columns.person.snapshot; return window.EF.calc.personalFootprint(snap.input, snap.options).total_gha; })()`), t04Export.cmp.columns.person.per_capita, '用导出的本人输入与参数复算应得到本人列'); assert.deepStrictEqual(t04Export.options, { eqfSet: 'legacy-1999', yfSet: 'sanming-2020-paper', yieldSet: 'legacy-1990s', oceanMode: 'account' }, '区域导出应包含城市参数选择');
    const t04Print = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return __efTest.text('#print-area'); })()`);
    assert.ok(t04Print.includes('跨尺度对照') && t04Print.includes(t04PersonB.total.toFixed(4)) && t04Print.includes(t04B.cmp.columns.city.per_capita.toFixed(4)) && t04Print.includes('全市总量与城市人均') && t04Print.includes('六类需求与五类供给') && t04Print.includes('不适用') && t04Print.includes('个人研究版最近有效快照 #' + t04B.cmp.columns.person.snapshot.sequence) && t04Print.includes('参数选择') && t04Print.includes('人为排放口径'), '打印应读取同一快照的对照、总量、六类与参数选择');
    await evaluate(`__efTest.set('人口', '-1'); true`); await sleep(350);
    await go('personal'); await evaluate(`__efTest.set('公交', 'abc'); true`); await sleep(300);
    assert.ok((await evaluate(`__efTest.text('#personal-result')`)).includes('结果未更新'));
    await go('regional');
    const t04Invalid = await evaluate(t04Read);
    assert.strictEqual(t04Invalid.cmp.columns.person.per_capita, t04PersonB.total, '个人无效草稿不进入对照'); assert.deepStrictEqual(t04Invalid.cmp.columns.city, t04B.cmp.columns.city, '城市无效输入不进入对照');
    assert.ok(t04Invalid.text.includes('结果未更新') && (await evaluate(`__efTest.fieldNode('人口').classList.contains('has-error')`)));
    await evaluate(`__efTest.set('人口', 2490000); true`); await sleep(400);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(200);
    const t04Day = await evaluate(`(() => { const r = window.EF.app.results().regional.result; return { period: r.presentation.period, cell: __efTest.row('#regional-result .compare-table', '合计'), annual: r.comparison.columns.city.per_capita, person: r.comparison.columns.person.per_capita }; })()`);
    assert.strictEqual(t04Day.period, 'day'); assert.strictEqual(t04Day.annual, t04B.cmp.columns.city.per_capita, '年度 canonical 值不变');
    assert.deepStrictEqual(t04Day.cell.slice(1, 3), [(t04Day.person / 365).toFixed(8), (t04Day.annual / 365).toFixed(8)], '日值只换算一次');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(150);
    const t04ScaleKey = await evaluate(`(async () => { const field = __efTest.fieldNode('空间尺度'); field.querySelector('[role=radio][aria-checked=true]').focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); await new Promise((r) => setTimeout(r, 400)); const r = window.EF.app.results().regional.result; return { chosen: __efTest.chosen('空间尺度'), focused: document.activeElement.textContent.trim(), scale: r.scale, title: document.querySelector('#regional-result .city-main-card h3').textContent, city: r.comparison.columns.city, reference: r.pressure.reference }; })()`);
    assert.deepStrictEqual([t04ScaleKey.chosen, t04ScaleKey.focused, t04ScaleKey.scale], ['person', '城市人均', 'person'], '方向键应切换到城市人均');
    assert.ok(t04ScaleKey.title.startsWith('城市人均：三明市') && t04ScaleKey.reference.includes('世界人均')); assert.deepStrictEqual(t04ScaleKey.city, t04B.cmp.columns.city, '城市人均视图引用同一城市列');
    await shot('18-regional-compare-person');
    await viewport(390, 844, true);
    const t04Mobile = await evaluate(`(() => { const vw = window.innerWidth, cards = ['.city-main-card', '.compare-card', '.six-class-card'].map((s) => document.querySelector('#regional-result ' + s)); document.querySelectorAll('#regional-result details').forEach((d) => { d.open = true; }); const wide = cards.flatMap((card) => [...card.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); })).length, scrollers = cards.flatMap((card) => [...card.querySelectorAll('.table-wrap')].filter((n) => n.scrollWidth > n.clientWidth + 1)).length; const form = [...document.querySelectorAll('#regional-form [data-section=bio] *, #regional-form [data-section=guide] *')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.right > vw + 1; }).length; return { ...__efTest.overflow(), wide, scrollers, form }; })()`);
    assert.ok(t04Mobile.sw <= t04Mobile.vw && t04Mobile.wide === 0 && t04Mobile.scrollers === 0 && t04Mobile.form === 0, '区域对照 390px 应以卡片显示且不横向溢出：' + JSON.stringify(t04Mobile));
    await evaluate(`document.querySelector('#regional-result .compare-card').scrollIntoView({ block: 'start' }); true`);
    await shot('18-regional-compare-mobile');
    await evaluate(`document.querySelector('#regional-form [data-section=bio]').scrollIntoView({ block: 'start' }); true`);
    await shot('17-regional-bio-tags-mobile');
    await viewport(1440, 1000);
    await load('#/regional');
    const t04Reload = await evaluate(t04Read);
    assert.strictEqual(t04Reload.scale, 'person'); assert.strictEqual(t04Reload.cmp.columns.person.snapshot.source, 'saved-draft'); assert.strictEqual(t04Reload.cmp.columns.person.per_capita, t04PersonB.total, '刷新后用本机最近有效问卷');
    assert.strictEqual(t04Reload.cmp.columns.person.snapshot.options.oceanMode, 'anthro', '刷新后本人列仍带个人参数选择');
    assert.deepStrictEqual(t04Reload.cmp.columns.city, t04B.cmp.columns.city); assert.ok(t04Reload.text.includes('本机保存的最近有效问卷'));
    const t04LegacyStore = { schema: 1, savedAt: '2026-01-01T00:00:00.000Z', prefs: { tab: 'regional', regionalScale: 'person', period: 'year' }, personal: { householdSize: 2, answers: { meat: 1.5, animal: 1, plant: 1 }, quick: { electricity: 1, goods: 1 }, transport: { car_l_per100km: 7.5 } }, regional: { name: '旧存档市', year: 2019, population: 50000, popType: '年末常住人口', bio: [{ product: 'grain', amount: 1000 }, { product: 'unknown', amount: 5 }], imports: [], exports: [], fuels: { rawcoal: 10 }, electricity_kWh: 0, gridFactor: 0.5306, boundary: 'terminal', builtUp_ha: 10, areas: { crop: 10, forest: 10, grazing: 0, fishing: 0, built: 10 }, opts: { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' }, economic: { gdpValue_亿元: 100, priceMode: 'current', baseYear: null, releaseStage: 'final', releaseId: 'legacy-city-2019', publishedAt: '2020-03-30', sourceTitle: '旧存档 GDP 来源', sourceUrl: 'https://example.org/legacy-2019' }, legacyOnly: true } };
    await evaluate(`EF.app.store.flush(); localStorage.setItem('ef-calculator/v1', ${JSON.stringify(JSON.stringify(t04LegacyStore))}); true`);
    await load('#/regional');
    await evaluate(`__efTest.edition('详细版')`); await sleep(200);
    const t04Legacy = await evaluate(`(() => { const entry = window.EF.app.results().regional; return { chosen: __efTest.chosen('空间尺度'), label: __efTest.fieldNode('空间尺度').querySelector('[role=radio][aria-checked=true]').textContent.trim(), name: entry.result.name, missing: entry.result.ef_production.missing, person: entry.result.comparison.columns.person.status, source: entry.result.comparison.columns.person.snapshot && entry.result.comparison.columns.person.snapshot.source, rows: entry.input.bio.length, text: __efTest.text('#regional-result') }; })()`);
    assert.deepStrictEqual([t04Legacy.chosen, t04Legacy.label, t04Legacy.name, t04Legacy.rows], ['person', '城市人均', '旧存档市', 1], '旧存档应保留尺度偏好并过滤未知产品');
    assert.deepStrictEqual(t04Legacy.missing, ['bio.forest', 'bio.grazing', 'bio.fishing']); assert.ok(t04Legacy.text.includes('林地产品（没有数据行）') && t04Legacy.text.includes('确无产量请添加该类产品行并填 0'));
    assert.strictEqual(t04Legacy.source, 'saved-draft'); assert.ok(['complete', 'partial'].includes(t04Legacy.person));
    const t04LegacyPrint = await evaluate(`(() => { const old = JSON.parse(JSON.stringify(window.EF.app.results().regional.result)); delete old.comparison; delete old.six_classes; delete old.deficit_gha; delete old.bc.gha_deducted; delete old.ef_production.percapita_by_land; delete old.bc.percapita_by_land; window.print = () => {}; const printer = window.EF.printService.create({ P: window.EF.params, C: window.EF.calc, Cases: window.EF.cases, Classroom: window.EF.classroom, U: window.EF.ui, Scale: window.EF.core.scale }); printer.print({ kind: 'regional', entry: { result: old, input: {} }, appVersion: '${APP_VERSION}' }); return __efTest.text('#print-area'); })()`);
    assert.ok(t04LegacyPrint.includes('全市总量与城市人均') && !t04LegacyPrint.includes('跨尺度对照') && t04LegacyPrint.includes('林地产品（没有数据行）'), '旧快照打印不应报错或伪造对照');
    await evaluate(`__efTest.choose('空间尺度', 'city'); true`); await sleep(400);
    await evaluate(`__efTest.set('GDP', '101'); true`); await sleep(400);
    const t04LegacyEconomic = await evaluate(`({ saved: EF.app.store.get('regional').economic, production: EF.app.results().regional.result.economic.production })`);
    assert.strictEqual(t04LegacyEconomic.saved.gdpValue_亿元, 101); assert.strictEqual(t04LegacyEconomic.saved.sourceConfirmed, false);
    assert.strictEqual(t04LegacyEconomic.saved.sourceRegionName, ''); assert.strictEqual(t04LegacyEconomic.saved.sourceYear, null, '旧存档编辑 GDP 也不能自动绑定当前地区与年份');
    assert.strictEqual(t04LegacyEconomic.production.regionId, 'city:unconfirmed'); assert.strictEqual(t04LegacyEconomic.production.year, null);
    assert.ok(Object.values(t04LegacyEconomic.production.metrics).every((metric) => metric.value === null));
    pass('区域六类录入、全市总量与城市人均、跨尺度对照（同城两份个人答案、同一快照导出打印、无效输入、刷新、旧存档、键盘与 390px）', { person_a: t04PersonA.total, person_b: t04PersonB.total, city_per_capita: t04B.cmp.columns.city.per_capita, country: t04B.cmp.columns.country.per_capita, city_country: t04B.cmp.differences[0].value, mobile: t04Mobile });

    // 10e. T08–T10 区域扩展：独立环境示例、产业缺证据、合成现金流回本/未回本/无效输入、同一快照导出打印、年平均日与实测日边界、键盘、390px、减少动态效果与旧存档
    await load('#/regional', { clear: true });
    await evaluate(`__efTest.edition('详细版')`); await sleep(200);
    const extTools = `window.__ext = {
      root: () => document.querySelector('#regional-result .ext-card'),
      input(key) { const n = document.querySelector('#regional-result [data-field="transition.' + key + '"] input'); if (!n) throw new Error('找不到扩展字段：' + key); return n; },
      set(key, value) { const n = this.input(key); n.value = String(value); n.dispatchEvent(new Event('input', { bubbles: true })); return n.value; },
      status() { return document.querySelector('#regional-result [data-ext=status]').getAttribute('data-state'); },
      apply() { document.querySelector('#regional-result [data-ext=apply]').click(); return true; },
      snap() { const entry = window.EF.app.results().regional; return entry ? { ext: entry.result.extensions || null, period: entry.result.presentation && entry.result.presentation.period, scale: entry.result.scale, kind: entry.result.kind || null, ef: entry.result.ef_production || null, input: entry.input } : null; },
      visible() { return [...this.root().querySelectorAll('[data-ext-panel]')].filter((p) => !p.hidden).map((p) => p.getAttribute('data-ext-panel')); },
      focusPanels() { __efTest.fieldNode('扩展指标', '#regional-result').querySelector('[role=radio][aria-checked=true]').focus(); return document.activeElement.textContent.trim(); }
    }; true`;
    await evaluate(extTools);
    await evaluate(`__efTest.closeToasts(); __efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    await evaluate(`__efTest.set('其他石油制品', '0'); true`); await sleep(400);
    const extCity = await evaluate('__ext.snap()');
    const envSample = await evaluate('(() => { const e = EF.core.environmental; return e.calculate(e.shenzhen2023()); })()');
    assert.strictEqual(extCity.scale, 'city'); assert.deepStrictEqual(extCity.ef.missing, []);
    assert.strictEqual(extCity.ext.environmental.water.ratio, envSample.water.ratio); assert.strictEqual(extCity.ext.environmental.air.ratio, envSample.air.ratio);
    assert.strictEqual(extCity.ext.environmental.water.ratio, 219396.14 / 209955.02); assert.strictEqual(extCity.ext.environmental.air.ratio, 357 / 365);
    assert.strictEqual(extCity.ext.environmental.addableToGha, false); assert.ok(!JSON.stringify(extCity.ef).includes('219396') && !('extensions' in extCity.input), '独立指标不进入 gha 或城市输入');
    const envView = await evaluate(`({ text: __efTest.text('#regional-result .ext-card [data-ext-panel=environmental]'), links: [...document.querySelectorAll('#regional-result .ext-card [data-ext-panel=environmental] a')].map((a) => a.href), visible: __ext.visible() })`);
    assert.deepStrictEqual(envView.visible, ['environmental']); assert.deepStrictEqual(envView.links, [envSample.water.source, envSample.air.source]);
    for (const text of ['104.50%', '97.8%', '用水量 219,396.14 万立方米', '本地水资源总量 209,955.02 万立方米', 'AQI 优良天数 357 天', '有效监测天数 365 天', '2023 年 · 深圳市（未含深汕）', '不是三明市或个人的值', '不与 gha 相加', '比值可以超过 100%', '跨年比较留缺']) assert.ok(envView.text.includes(text), '环境示例缺少：' + text);
    await evaluate(`document.querySelector('#regional-result .ext-card').scrollIntoView({ block: 'start' }); true`);
    await shot('19-regional-extensions-environment');
    assert.strictEqual(await evaluate('__ext.focusPanels()'), '水与空气');
    await press('ArrowRight', 'ArrowRight', 39);
    const extSectorCity = await evaluate(`(() => { const panel = __ext.root().querySelector('[data-ext-panel=sector]'); return { chosen: __efTest.chosen('扩展指标', '#regional-result'), focused: document.activeElement.textContent.trim(), controls: document.activeElement.getAttribute('aria-controls') === panel.id, visible: __ext.visible(), text: panel.innerText, sector: __ext.snap().ext.sector }; })()`);
    assert.deepStrictEqual([extSectorCity.chosen, extSectorCity.focused, extSectorCity.controls, extSectorCity.visible], ['sector', '产业归属', true, ['sector']], '方向键应切换到产业归属面板');
    assert.deepStrictEqual([extSectorCity.sector.status, extSectorCity.sector.accountSource, extSectorCity.sector.sectors], ['missing-sectors', 'city-input', []]);
    assert.ok(extSectorCity.text.includes('当前账户没有分产业增加值') && extSectorCity.text.includes('三明市 2020（本页城市经济输入）') && extSectorCity.text.includes('缺件：独立分产业六类直接生产 EF') && extSectorCity.text.includes('不排名'));
    await evaluate(`__efTest.choose('空间尺度', 'country'); true`); await sleep(600);
    const gdp2023 = await evaluate(`window.EF.economicAccounts.accounts.find((a) => a.year === 2023)`);
    const extCountry = await evaluate(`({ snap: __ext.snap(), visible: __ext.visible(), rows: ['第一产业', '第二产业', '第三产业'].map((name) => __efTest.row('#regional-result .ext-card .ext-table', name)), env: __efTest.text('#regional-result .ext-card [data-ext-panel=environmental]') })`);
    assert.strictEqual(extCountry.snap.scale, 'country'); assert.deepStrictEqual(extCountry.visible, ['sector'], '重绘后保留所选面板');
    assert.deepStrictEqual([extCountry.snap.ext.sector.status, extCountry.snap.ext.sector.ranked, extCountry.snap.ext.sector.coverage], ['output-share-only', false, null]);
    extCountry.rows.forEach((cells, i) => {
      assert.strictEqual(cells[2], (gdp2023.sectors[i].valueAdded_亿元 / gdp2023.gdp.value * 100).toFixed(1) + '%');
      assert.deepStrictEqual(cells.slice(3, 7), ['待补', '待补', '待补', '待补'], '缺独立 EF/产能时不从占比反推');
      assert.ok(cells[7].includes('独立分产业 EF') && cells[7].includes('产能'));
    });
    assert.ok(extCountry.snap.ext.sector.sectors.every((row) => row.footprint_gha === null && row.intensity_ghaPer10kCny === null && row.productivity_10kCnyPerGha === null && row.capacityUtilization === null && !('rank' in row)));
    assert.ok(extCountry.env.includes('不是中国或个人的值'));
    await evaluate(`document.querySelector('#regional-result .ext-card').scrollIntoView({ block: 'start' }); true`);
    await shot('19-regional-extensions-sector-country');
    assert.strictEqual(await evaluate('__ext.focusPanels()'), '产业归属');
    await press('ArrowRight', 'ArrowRight', 39);
    assert.deepStrictEqual(await evaluate(`[__ext.visible(), __ext.status(), __ext.snap().ext.transition.status]`), [['transition'], 'idle', 'not-applied'], '合成示例未应用前不进入快照');
    await evaluate(`__ext.input('candidate.investment').focus(); true`);
    await press('Enter', 'Enter', 13); await sleep(200);
    const extRecovered = await evaluate(`({ snap: __ext.snap(), state: __ext.status(), kpis: __efTest.kpis('#regional-result [data-ext=output]'), last: __efTest.row('#regional-result [data-ext=output] .ext-table', '第 2 年'), decoupling: !!window.EF.app.results().regional.result.economic.decoupling })`);
    const recoveredEval = extRecovered.snap.ext.transition.evaluation;
    assert.deepStrictEqual([extRecovered.snap.ext.transition.status, recoveredEval.paybackStatus, recoveredEval.paybackYears, recoveredEval.netBenefit, extRecovered.state], ['applied', 'recovered', 2, 0, 'applied'], 'Enter 应用合成示例并回本');
    assert.deepStrictEqual([extRecovered.kpis['候选新增期初投资'], extRecovered.kpis['期末累计净收益'], extRecovered.kpis['回收期'], extRecovered.kpis['投资上限'], extRecovered.kpis['就业变化'], extRecovered.kpis['收入变化']], ['+30', '±0', '第 2 年', '未设', '−6 至 −2', '−600 至 −400']);
    assert.deepStrictEqual(extRecovered.last.slice(-1), ['±0']); assert.ok(extRecovered.decoupling, '扩展不替换国家经济结果');
    for (const key of ['entity', 'region', 'industry', 'currency', 'priceBasis', 'startYear', 'endYear']) assert.strictEqual(extRecovered.snap.ext.transition.input.baseline[key], extRecovered.snap.ext.transition.input.candidate[key]);
    const pendingState = await evaluate(`(() => { __ext.set('discountRatePct', '10'); __ext.set('investmentLimit', '100'); document.querySelector('#regional-result .ext-livelihood').open = true; __ext.set('income.source', ''); return { state: __ext.status(), payback: __ext.snap().ext.transition.evaluation.paybackStatus }; })()`);
    assert.deepStrictEqual(pendingState, { state: 'pending', payback: 'recovered' }, '未应用的修改不进入快照');
    await evaluate('__ext.apply()'); await sleep(200);
    const extStressed = await evaluate(`({ snap: __ext.snap(), state: __ext.status(), kpis: __efTest.kpis('#regional-result [data-ext=output]'), text: __efTest.text('#regional-result [data-ext=output]') })`);
    const stressedEval = extStressed.snap.ext.transition.evaluation;
    assert.deepStrictEqual([stressedEval.paybackStatus, stressedEval.paybackYears, stressedEval.investmentExceeded, stressedEval.income.status, stressedEval.employment.status, extStressed.state], ['notRecovered', null, true, 'unverified', 'estimated', 'applied']);
    assert.ok(stressedEval.netBenefit < 0 && extStressed.kpis['期末净现值'].startsWith('−') && extStressed.kpis['回收期'] === '期内未回本' && extStressed.kpis['投资上限'] === '超出上限' && extStressed.kpis['收入变化'] === '未核验');
    for (const text of ['期内未回本', '不外推回收期', '超出投资上限', '民生影响未核验', '收入：缺来源、口径或区间，未按 0 计', '不构成现实政策结论']) assert.ok(extStressed.text.includes(text), '现金流输出缺少：' + text);
    await evaluate(`document.querySelector('#regional-result [data-ext=output]').scrollIntoView({ block: 'start' }); true`);
    await shot('19-regional-extensions-transition-not-recovered');
    const extInvalid = await evaluate(`(() => { __ext.set('endYear', '2020'); const typing = __ext.status(); __ext.apply(); const after = { typing, state: __ext.status(), attempt: !!document.querySelector('#regional-result .ext-attempt'), error: __ext.input('endYear').closest('.field').classList.contains('has-error'), message: __ext.input('endYear').closest('.field').querySelector('.field-error').textContent, focused: document.activeElement === __ext.input('endYear') }; __ext.set('candidate.investment', 'abc'); __ext.apply(); return { ...after, invalidAmount: __ext.input('candidate.investment').getAttribute('aria-invalid'), snap: __ext.snap() }; })()`);
    assert.deepStrictEqual([extInvalid.typing, extInvalid.state, extInvalid.attempt, extInvalid.error, extInvalid.message, extInvalid.focused, extInvalid.invalidAmount], ['invalid', 'invalid', true, true, '结束年不能早于起始年', true, 'true']);
    assert.deepStrictEqual(extInvalid.snap.ext.transition.evaluation, stressedEval, '无效输入不覆盖最后有效快照'); assert.strictEqual(extInvalid.snap.ext.transition.input.baseline.endYear, 2027);
    const extExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then(({ data }) => ({ kind: data.kind, keys: Object.keys(data).length, ext: data.result.extensions, scale: data.result.scale }))`);
    assert.deepStrictEqual([extExport.kind, extExport.keys, extExport.scale], ['regional', 8, 'country']); assert.deepStrictEqual(extExport.ext, extInvalid.snap.ext, '导出使用同一区域快照');
    const extPrint = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return __efTest.text('#print-area'); })()`);
    for (const text of ['区域扩展（年度独立口径）', '深圳市 2023 年官方示例（不是当前地区或个人的值）', '104.50%', '97.8%', '产业归属：中国 2023（国家官方经济账户）', '第一产业', '待补', '不排名', '转型现金流（合成示例）', '期内未回本', '超出投资上限', '民生影响未核验', '2026–2027 年']) assert.ok(extPrint.includes(text), '打印缺少：' + text);
    await evaluate(`__efTest.click('恢复示例'); true`); await sleep(150);
    assert.strictEqual(await evaluate('__ext.status()'), 'pending');
    await evaluate('__ext.apply()'); await sleep(200);
    assert.deepStrictEqual(await evaluate('__ext.snap().ext.transition.evaluation'), recoveredEval, '恢复示例后可再次回本');
    await evaluate(`__efTest.click('清除现金流'); true`); await sleep(200);
    const extCleared = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return { status: __ext.snap().ext.transition.status, evaluation: __ext.snap().ext.transition.evaluation, state: __ext.status(), print: __efTest.text('#print-area') }; })()`);
    assert.deepStrictEqual([extCleared.status, extCleared.evaluation, extCleared.state], ['not-applied', null, 'idle']);
    assert.ok(extCleared.print.includes('尚未应用合成现金流示例') && !extCleared.print.includes('期末累计净收益') && !extCleared.print.includes('回收期'), '清除后打印只保留未应用状态');
    await evaluate('__ext.apply()'); await sleep(200);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(300);
    const extDay = await evaluate(`(() => { window.print = () => {}; EF.app.printResult(); return { snap: __ext.snap(), card: __efTest.text('#regional-result .ext-card'), print: __efTest.text('#print-area') }; })()`);
    assert.strictEqual(extDay.snap.period, 'day'); assert.deepStrictEqual(extDay.snap.ext.environmental, extCity.ext.environmental, '年平均日不换算年度扩展指标');
    assert.deepStrictEqual(extDay.snap.ext.transition.evaluation, recoveredEval); assert.ok(extDay.card.includes('仍按年度显示') && extDay.print.includes('扩展指标仍按年度显示'));
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(300);
    await evaluate(`__efTest.choose('空间尺度', 'city'); true`); await sleep(600);
    const extBackCity = await evaluate('__ext.snap()');
    assert.deepStrictEqual([extBackCity.scale, extBackCity.ext.sector.status, extBackCity.ext.transition.status], ['city', 'missing-sectors', 'applied'], '回到城市后沿用已应用的合成示例');
    await evaluate(`__efTest.choose('时间尺度', 'observed'); true`); await sleep(400);
    const extObserved = await evaluate(`({ snap: __ext.snap(), card: !!document.querySelector('#regional-result .ext-card') })`);
    assert.ok(!extObserved.card && (!extObserved.snap || extObserved.snap.ext === null), '指定实测日不显示也不导出年度扩展：' + JSON.stringify(extObserved));
    await evaluate(`__efTest.choose('时间尺度', 'year'); true`); await sleep(400);
    const extYear = await evaluate('__ext.snap()');
    assert.strictEqual(extYear.period, 'year'); assert.deepStrictEqual(extYear.ext.transition.evaluation, recoveredEval);
    await evaluate(`__efTest.set('人口', '-1'); true`); await sleep(400);
    const extCityInvalid = await evaluate(`({ snap: __ext.snap(), stale: __efTest.text('#regional-result').includes('结果未更新'), card: !!document.querySelector('#regional-result .ext-card') })`);
    assert.ok(extCityInvalid.stale && extCityInvalid.card); assert.deepStrictEqual(extCityInvalid.snap.ext, extYear.ext, '城市无效输入不覆盖扩展快照'); assert.deepStrictEqual(extCityInvalid.snap.input, extYear.input);
    await evaluate(`__efTest.set('人口', 2490000); true`); await sleep(400);
    await viewport(390, 844, true);
    const extMobile = {};
    for (const panel of ['transition', 'sector', 'environmental']) {
      extMobile[panel] = await evaluate(`(() => { const card = __ext.root(); card.querySelector('[role=radio][data-value=${panel}]').click(); card.querySelectorAll('details').forEach((d) => { d.open = true; }); const vw = window.innerWidth, wide = [...card.querySelectorAll('*')].filter((n) => !n.closest('.sr-only') && n.getClientRects().length > 0).filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length, scrollers = [...card.querySelectorAll('.table-wrap')].filter((n) => n.offsetParent && n.scrollWidth > n.clientWidth + 1).length; card.querySelector('[data-ext-panel=${panel}]').scrollIntoView({ block: 'start' }); return { ...__efTest.overflow(), wide, scrollers }; })()`);
      assert.ok(extMobile[panel].sw <= extMobile[panel].vw && extMobile[panel].wide === 0 && extMobile[panel].scrollers === 0, '扩展面板 390px 不横向溢出：' + panel + JSON.stringify(extMobile[panel]));
      await shot('19-regional-extensions-' + panel + '-mobile');
    }
    await viewport(1440, 1000);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const extReduced = await evaluate(`(() => { const card = __ext.root(), segment = card.querySelector('.segment'), durations = getComputedStyle(segment).transitionDuration.split(',').map(parseFloat); card.querySelector('[role=radio][data-value=transition]').click(); return { reduce: matchMedia('(prefers-reduced-motion: reduce)').matches, durations, visible: __ext.visible(), animationMs: Math.max(0, ...card.getAnimations({ subtree: true }).map((animation) => Number(animation.effect.getComputedTiming().duration) || 0)) }; })()`);
    await send('Emulation.setEmulatedMedia', { features: [] });
    assert.ok(extReduced.reduce && extReduced.durations.every((d) => d <= 0.0001) && extReduced.animationMs <= 0.05, '减少动态效果时扩展面板不做过渡动画：' + JSON.stringify(extReduced));
    assert.deepStrictEqual(extReduced.visible, ['transition']);
    const extLegacyStore = { schema: 1, savedAt: '2026-01-01T00:00:00.000Z', prefs: { tab: 'regional', regionalScale: 'person', period: 'year' }, regional: { name: '旧存档市', year: 2019, population: 50000, popType: '年末常住人口', bio: [{ product: 'grain', amount: 1000 }], imports: [], exports: [], fuels: { rawcoal: 10 }, electricity_kWh: 0, gridFactor: 0.5306, boundary: 'terminal', builtUp_ha: 10, areas: { crop: 10, forest: 10, grazing: 0, fishing: 0, built: 10 }, opts: { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' } } };
    await evaluate(`EF.app.store.flush(); localStorage.setItem('ef-calculator/v1', ${JSON.stringify(JSON.stringify(extLegacyStore))}); true`);
    await load('#/regional'); await evaluate(extTools);
    await evaluate(`__efTest.edition('详细版')`); await sleep(200);
    const extLegacy = await evaluate(`({ snap: __ext.snap(), stored: Object.keys(JSON.parse(localStorage.getItem('ef-calculator/v1'))), card: !!__ext.root() })`);
    assert.deepStrictEqual([extLegacy.snap.scale, extLegacy.snap.ext.sector.status, extLegacy.snap.ext.transition.status, extLegacy.card], ['person', 'missing-sectors', 'not-applied', true], '旧存档照常加载并附上未应用的扩展');
    assert.ok(extLegacy.stored.every((key) => ['schema', 'savedAt', 'prefs', 'classroom', 'personal', 'regional', 'observations', 'simplePersonal', 'classroomLab', 'simpleRegional'].includes(key)), '扩展不新增本地存档分区：' + extLegacy.stored);
    pass('T08–T10 区域扩展：深圳独立水与空气示例、产业缺证据待补、合成现金流回本/未回本/超上限/缺民生、无效输入保留快照、导出打印同源、年平均日与实测日边界、键盘、390px、减少动态效果与旧存档', { water: extCity.ext.environmental.water.ratio, air: extCity.ext.environmental.air.ratio, sectorShares: extCountry.snap.ext.sector.sectors.map((row) => row.valueAddedShare), recovered: recoveredEval.paybackYears, stressedNet: stressedEval.netBenefit, mobile: extMobile, reduced: extReduced });

    // 11. 算例（原第 9—10 条路径）
    await go('cases');
    let caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('三明市 2020 年') && caseText.includes('0.7138') && caseText.includes('已核对期刊原表') && caseText.includes('供给侧补乘均衡因子') && caseText.includes('能源覆盖率 9/10'));
    await evaluate(`document.querySelector('[data-case=fujian2006_2010]').click(); true`); await sleep(250);
    await evaluate(`__efTest.choose('年份', '2010'); true`); await sleep(250);
    caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('替代参数：化石能源与建设用地同步对调') && caseText.includes('4.18%') && caseText.includes('未明确表 3 必须使用哪一种'));
    assert.ok(['足迹分项和', '5.0102', '5.0103', '0.47695', '0.47696', '4.59049'].every(s => caseText.includes(s)));
    pass('福建算例原表复算、替代情景与五年序列', { has_cagr: true, has_full_fix: true });
    await shot('05-cases-fujian');
    await evaluate(`document.querySelector('[data-case=changting2000_2005]').click(); true`); await sleep(250);
    caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('2005 年差 0.035') && caseText.includes('残差自由度为零') && caseText.includes('即使考虑三位小数也不相容'));
    await evaluate(`__efTest.choose('年份', '2003'); true`); await sleep(250);
    caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(['官方生产量分项复算（生产口径）', '0.2535', '0.4177', '0.1652', '生产侧三类已知项小计 0.8364', '不输出完整生产或消费总 EF', '生产量不是消费量'].every(text => caseText.includes(text)));
    await evaluate(`__efTest.choose('年份', '2005'); true`);
    assert.ok((await evaluate(`__efTest.text('#case-result')`)).includes('2005 年可利用承载力为 0.693'));
    await evaluate(`document.querySelector('[data-case=sanming2023_landbase]').click(); true`);
    const casePrint = await evaluate(`(() => { EF.app.printResult(); return document.getElementById('print-area').innerText; })()`);
    assert.ok(casePrint.includes('已知地类承载力小计') && casePrint.includes('同年官方河流、水库、坑塘'));
    pass('长汀算例内部一致性检查', { has_2005_difference: true, has_regression_caveat: true });

    // 12. 参数库（原第 11 条路径）：检索时焦点不丢失
    await go('params');
    const paramSearch = await evaluate(`(async () => { const el = __efTest.field('搜索'); el.focus(); el.value = 'carbon.S'; el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 350)); return { focused: document.activeElement === el, text: __efTest.text('#tab-params') }; })()`);
    assert.ok(paramSearch.focused, '输入检索词后焦点应保留在搜索框');
    assert.ok(paramSearch.text.includes('carbon.S') && paramSearch.text.includes('Mancini'));
    await evaluate(`document.querySelector('[data-confidence=missing]').click(); true`); await sleep(200);
    const missingCount = await evaluate(`document.querySelectorAll('#tab-params tbody tr').length`);
    await evaluate(`document.querySelector('[data-confidence=all]').click(); __efTest.set('搜索', ''); true`); await sleep(300);
    pass('参数库检索、焦点保持与可信度筛选', { focused: true, missing_with_query: missingCount });
    await shot('06-params');

    // 13. 说明（原第 12 条路径）
    await go('about');
    const about = await evaluate(`({ text: __efTest.text('#tab-about'), toc: document.querySelectorAll('#about-toc a').length })`);
    assert.ok(about.text.includes('土壤侵蚀') && about.text.includes('不互相折算'));
    assert.ok(about.text.includes('作者与仓库') && about.text.includes('github.com/bin-bash-dev/ecological-footprint'), '说明页应有作者与仓库信息');
    assert.ok(about.toc >= 8);
    await shot('09-about');
    pass('方法说明、目录与局限', { has_scope_limits: true, toc: about.toc });

    // 14. 参数库与说明页导出最近一次计算结果（保持原语义）
    const lastExport = await evaluate(`__efTest.download(() => EF.app.exportResult()).then((d) => d.data.kind)`);
    assert.strictEqual(lastExport, 'case');
    pass('说明页导出最近一次计算结果', { kind: lastExport });

    async function checkObservedDays() {
      // 实测记录与年度草稿分开，打印和下载读取同一份已保存结果。
      await viewport(1440, 950, false);
      await load('#/personal', { clear: true });
      await evaluate(`__efTest.edition('详细版')`);
      const observedTools = `window.__observed = {
        setDate(date) { const input = __efTest.field('实测日期'); __efTest.set('实测日期', date); input.dispatchEvent(new Event('change')); },
        save() { __efTest.click('保存并核算当日活动'); },
        async verify(kind) {
          const entry = EF.app.results()[kind];
          const data = (await __efTest.download(() => EF.app.exportResult())).data;
          window.print = () => {}; EF.app.printResult();
          const printed = document.getElementById('print-area').textContent;
          const report = document.querySelector('#tab-' + kind + ' .observation-report').textContent;
          return { same: JSON.stringify(entry.result) === JSON.stringify(data.result) && JSON.stringify(entry.input) === JSON.stringify(data.input),
            printed: printed.includes(report) && printed.includes(entry.input.date) && printed.includes(entry.result.known_gha.toFixed(8)),
            date: entry.input.date, known: entry.result.known_gha, source: entry.input.source };
        }
      }; true`;
      await evaluate(observedTools);
      const annual = await evaluate(`EF.app.results().personal.result.total_gha`);
      const emptyObserved = await evaluate(`(() => {
        __efTest.choose('时间尺度', 'observed');
        return !EF.app.results().personal;
      })()`);
      assert.ok(emptyObserved);
      const first = await evaluate(`(async () => {
        __observed.setDate('2024-02-29');
        __efTest.set('当日数据来源', '家庭电表与餐食记录'); __efTest.set('本人用电量', 3.25);
        __efTest.set('公交', 5); __efTest.set('粮食（原粮）', 0.3758); __observed.save();
        return __observed.verify('personal');
      })()`);
      assert.ok(first.same && first.printed && first.date === '2024-02-29');
      await shot('10-personal-observed');
      const invalid = await evaluate(`(() => {
        const before = JSON.stringify(EF.app.results().personal);
        __efTest.set('本人用电量', '-1'); __observed.save();
        __efTest.set('本人用电量', 4); __observed.setDate(''); __observed.save();
        return before === JSON.stringify(EF.app.results().personal) && document.querySelector('#tab-personal .observation-form').textContent.includes('真实的实测日期');
      })()`);
      assert.ok(invalid);
      const second = await evaluate(`(async () => {
        __observed.setDate('2024-03-01'); __efTest.set('本人用电量', 7); __observed.save();
        __efTest.set('本人用电量', 9); __observed.save();
        EF.app.store.flush(); return __observed.verify('personal');
      })()`);
      assert.ok(second.same && second.printed && second.known !== first.known && second.date === '2024-03-01');
      await load('#/personal'); await evaluate(observedTools);
      assert.deepStrictEqual(await evaluate(`__observed.verify('personal')`), second);
      const revisit = await evaluate(`(async () => {
        __efTest.set('已保存日期', '2024-02-29'); const entry = await __observed.verify('personal');
        const grain = __efTest.field('粮食（原粮）').value;
        __efTest.choose('时间尺度', 'day'); __efTest.choose('时间尺度', 'year'); __efTest.choose('时间尺度', 'day');
        const average = __efTest.kpis('#personal-result')['人均生态足迹（年平均日）'];
        __efTest.choose('时间尺度', 'observed'); return { entry, grain, average };
      })()`);
      assert.deepStrictEqual(revisit.entry, first); assert.strictEqual(revisit.grain, '0.3758');
      assert.strictEqual(revisit.average, (annual / 365).toFixed(6));
      pass('实测闰日、两天活动、无效草稿、重开和年度视图隔离', { first, second, annual, average: revisit.average });
      await go('regional');
      const city = await evaluate(`(async () => {
        const comparison = EF.app.results().regional.result.comparison.columns.person;
        __efTest.choose('时间尺度', 'observed'); __observed.setDate('2024-02-29');
        __efTest.set('城市名称', '样例市'); __efTest.set('当日人口', 100); __efTest.set('当日数据来源', '生产日报');
        __efTest.set('粮食（原粮）', 250); __observed.save(); EF.app.store.flush();
        const r = EF.app.results().regional.result;
        return { annual: comparison.per_capita, entry: await __observed.verify('regional'), perCapita: r.known_per_capita,
          missing: r.energy.total_gha === null && r.economic === null && r.pressure === null && r.comparison.status === 'blocked' };
      })()`);
      assert.strictEqual(city.annual, annual); assert.strictEqual(city.perCapita, city.entry.known / 100);
      assert.ok(city.entry.same && city.entry.printed && city.missing);
      await load('#/regional'); await evaluate(observedTools);
      assert.deepStrictEqual(await evaluate(`__observed.verify('regional')`), city.entry);
      await shot('11-regional-observed');
      await viewport(390, 844, true);
      const mobileObserved = await evaluate(`__efTest.overflow()`); assert.ok(mobileObserved.sw <= mobileObserved.vw);
      await shot('11a-regional-observed-mobile');
      const countryPeriod = await evaluate(`(() => { __efTest.choose('空间尺度', 'country'); return EF.app.results().regional.result.presentation.period; })()`);
      assert.strictEqual(countryPeriod, 'day');
      await go('personal');
      assert.deepStrictEqual(await evaluate(`__observed.verify('personal')`), first);
      assert.strictEqual(await evaluate(`EF.app.store.get('observations').personal.records['2024-03-01'].values['housing.electricity_kWh']`), 9);
      pass('城市指定日缺项、年度比较、JSON 与打印同源、窄屏和国家年均参照', { city, mobileObserved, countryPeriod });
    }
    await checkObservedDays();

    assert.deepStrictEqual(errors, [], '浏览器应无脚本异常或 console.error');
    assert.deepStrictEqual(externalRequests, [], '运行与导出不得请求外网资源');
    report.status = 'pass';
  } catch (e) {
    report.status = 'fail';
    report.failure = e.stack || String(e);
    try { report.context = await evaluate(`({ hash: location.hash, text: document.querySelector('.page:not([hidden])').innerText.slice(0, 4000) })`); } catch (_) {}
    try { await shot('failure'); } catch (_) {}
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));
    ws.close();
    console.log(JSON.stringify({ status: report.status, checks: report.checks.map((c) => c.name), errors: report.errors, externalRequests: report.externalRequests, failure: report.failure, context: report.context && report.context.hash }, null, 2));
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
