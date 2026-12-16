'use strict';
// 浏览器验证：通过 Chromium DevTools 协议走完六个页面的关键路径，记录脚本异常与 console.error。
const fs = require('node:fs');
const assert = require('node:assert');
const nodePath = require('node:path');
const OUT = process.env.EF_OUT || nodePath.join(__dirname, '..', 'screenshots');
const REPORT = process.env.EF_REPORT || (OUT + '/browser-report.json');
const BASE = process.env.EF_BASE || 'http://127.0.0.1:8765/index.html';
const PARAMS_VERSION = '2026.12.17.1';
const APP_VERSION = require('../package.json').version;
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
  const errors = [];
  const report = { url: BASE, checks: [], screenshots: [], errors };
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const item = pending.get(msg.id);
      if (item) { pending.delete(msg.id); msg.error ? item.reject(new Error(JSON.stringify(msg.error))) : item.resolve(msg.result); }
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') { errors.push({ type: 'exception', text: msg.params.exceptionDetails.text, detail: msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description }); }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') { errors.push({ type: 'console.error', text: msg.params.args.map((a) => a.value || a.description).join(' ') }); }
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
  async function viewport(width, height, mobile) { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: !!mobile }); await sleep(250); }
  async function load(hash, { clear } = {}) {
    if (clear) { await evaluate('try { localStorage.clear(); } catch (e) {} true'); }
    await send('Page.navigate', { url: 'about:blank' });
    await sleep(200);
    await send('Page.navigate', { url: BASE + (hash || '') });
    await sleep(900);
    await evaluate(HELPERS);
  }
  async function go(tab) { await evaluate('location.hash = "#/' + tab + '"; true'); await sleep(350); }
  async function press(key, code, keyCode) { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, text: key === 'Enter' ? '\r' : undefined }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }); await sleep(150); }
  function pass(name, evidence) { report.checks.push({ name, status: 'pass', evidence }); }

  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    await viewport(1440, 1000);
    await send('Page.navigate', { url: BASE });
    await sleep(600);
    await load('#/classroom', { clear: true });

    // 1. 外壳：标签、键盘与 hash 路由
    const nav = await evaluate(`({ tabs: [...document.querySelectorAll('[role=tab]')].map((t) => t.textContent.trim()), selected: document.querySelector('[role=tab][aria-selected=true]').id, panels: document.querySelectorAll('[role=tabpanel]').length, hash: location.hash, appVersion: document.getElementById('app-version').textContent, paramsVersion: document.getElementById('version2').textContent, footer: document.querySelector('.app-footer').innerText, repo: document.querySelector('.app-footer a[href=\"https://github.com/bin-bash-dev/ecological-footprint\"]').href, author: document.querySelector('.app-footer a[href=\"https://github.com/bin-bash-dev\"]').href })`);
    assert.ok(nav.footer.includes('作者：bin-bash-dev') && nav.footer.includes('github.com/bin-bash-dev/ecological-footprint'));
    assert.strictEqual(nav.repo, 'https://github.com/bin-bash-dev/ecological-footprint');
    assert.strictEqual(nav.author, 'https://github.com/bin-bash-dev');
    assert.deepStrictEqual(nav.tabs, ['高中课堂版', '个人研究版', '区域', '算例复现', '参数库', '说明']);
    assert.strictEqual(nav.selected, 'tab-btn-classroom');
    assert.strictEqual(nav.panels, 6);
    assert.strictEqual(nav.hash, '#/classroom');
    assert.strictEqual(nav.appVersion, APP_VERSION);
    assert.strictEqual(nav.paramsVersion, PARAMS_VERSION);
    const keys = await evaluate(`(async () => {
      const k = (key) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); return new Promise((r) => setTimeout(r, 120)); };
      document.getElementById('tab-btn-classroom').focus();
      await k('ArrowRight'); const a = [location.hash, document.activeElement.id, document.getElementById('tab-personal').hidden];
      await k('End'); const b = [location.hash, document.activeElement.id];
      await k('Home'); const c = [location.hash, document.activeElement.id, document.getElementById('tab-classroom').hidden];
      return { a, b, c };
    })()`);
    assert.deepStrictEqual(keys.a, ['#/personal', 'tab-btn-personal', false]);
    assert.deepStrictEqual(keys.b, ['#/about', 'tab-btn-about']);
    assert.deepStrictEqual(keys.c, ['#/classroom', 'tab-btn-classroom', false]);
    await go('params');
    assert.strictEqual(await evaluate(`document.querySelector('[role=tab][aria-selected=true]').id`), 'tab-btn-params');
    await go('classroom');
    pass('外壳：六个页面标签、方向键与 hash 路由', { tabs: nav.tabs.length, keyboard: keys });

    // 2. 学生向导：开场 → 四步 → 揭晓 → 结果；揭晓前不泄露结果
    await shot('00a-classroom-intro');
    const intro = await evaluate(`({ text: __efTest.text('#tab-classroom'), metrics: document.querySelectorAll('#tab-classroom [data-metric]').length })`);
    assert.ok(intro.text.includes('我的一天，需要多少生态空间？'));
    assert.strictEqual(intro.metrics, 0, '开场页不应出现结果数值');
    assert.strictEqual(await evaluate(`document.querySelectorAll('[data-footprint-diagram]').length`), 0, '开场页不应出现生态足迹示意图');
    const earlyExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then((d) => ({ d, toast: document.querySelector('.toast') ? document.querySelector('.toast').innerText : '' }))`);
    assert.strictEqual(earlyExport.d, null, '揭晓前不应导出课堂结果');
    assert.ok(earlyExport.toast.includes('完成学生向导'));
    await evaluate(`__efTest.role('wizard-start').click(); true`); await sleep(300);
    assert.strictEqual(await evaluate(`document.querySelector('.step-card').dataset.step`), 'food');
    assert.strictEqual(await evaluate(`__efTest.chosen('畜肉（猪牛羊）多久吃一次？')`), '1');
    const foodRefText = await evaluate(`document.querySelector('.step-card').textContent`);
    assert.ok(foodRefText.includes('2024 年全国居民人均肉类 38.1 千克/年'), '食物选项应写明肉类全国人均参考量');
    assert.ok(foodRefText.includes('2024 年全国居民人均禽、蛋、奶合计 39.2 千克/年'), '禽蛋奶应写明全国人均参考量');
    assert.ok(foodRefText.includes('2024 年全国居民人均水产品 15.1 千克/年'), '水产品应单独写明全国人均参考量');
    assert.ok(foodRefText.includes('计入：渔业用地') && foodRefText.includes('计入：草地'), '食物题旁应标明所影响的地类');
    assert.ok(foodRefText.includes('2024 年全国居民人均主食、蔬果和油糖合计 305.4 千克/年'), '主食蔬果应写明全国人均参考量');
    await evaluate(`__efTest.set('食物默认参照人群', 'rural'); true`); await sleep(300);
    const ruralRefText = await evaluate(`document.querySelector('.step-card').textContent`);
    assert.ok(ruralRefText.includes('2024 年农村居民人均肉类 38.6 千克/年'), '切换参照人群后上方文案应改为农村居民量');
    assert.ok(ruralRefText.includes('0.4 倍，约 15.4 千克/年'), '切换参照人群后档位文案应按农村居民基线重算');
    assert.ok(ruralRefText.includes('2024 年农村居民人均禽、蛋、奶合计 35.6 千克/年'), '切换后禽蛋奶提示应同步');
    assert.ok(!ruralRefText.includes('全国居民 38.1、城镇居民 37.9、农村居民 38.6 千克/年'), '切换后不应仍显示三地并列的旧文案');
    await evaluate(`__efTest.set('食物默认参照人群', 'national'); true`); await sleep(300);
    await shot('00b-classroom-step');
    await evaluate(`__efTest.role('wizard-next').click(); true`); await sleep(250);
    const commuteRefText = await evaluate(`document.querySelector('.step-card').textContent`);
    assert.ok(commuteRefText.includes('42.47 gCO₂/人公里'), '公交选项应写明单位排放量');
    assert.ok(commuteRefText.includes('30.48 gCO₂/人公里'), '轨道选项应写明单位排放量');
    assert.ok(commuteRefText.includes('173.7 gCO₂/公里'), '汽油车选项应写明单位排放量');
    assert.ok(commuteRefText.includes('84.9 gCO₂/公里'), '纯电车选项应写明单位排放量');
    assert.ok(commuteRefText.includes('每年用纸量') && commuteRefText.includes('计入：林地') && commuteRefText.includes('不按全国平均补'), '上学步骤应有纸品题且写明缺系数时待补');
    await evaluate(`__efTest.set('单程距离', '500'); true`); await sleep(150);
    const invalid = await evaluate(`({ next: __efTest.role('wizard-next').disabled, msg: __efTest.fieldNode('单程距离').querySelector('.field-error').textContent, aria: __efTest.field('单程距离').getAttribute('aria-invalid') })`);
    assert.deepStrictEqual(invalid, { next: true, msg: '单程距离应在 0—100 公里之间', aria: 'true' });
    await evaluate(`__efTest.set('单程距离', '3'); true`); await sleep(150);
    assert.strictEqual(await evaluate(`__efTest.role('wizard-next').disabled`), false);
    await evaluate(`__efTest.choose('主要通勤方式', 'gasoline'); true`); await sleep(100);
    assert.strictEqual(await evaluate(`__efTest.fieldNode('小汽车同乘人数（含你）').hidden`), false, '小汽车通勤应显示同乘人数');
    await evaluate(`__efTest.choose('主要通勤方式', 'walk'); true`); await sleep(100);
    assert.strictEqual(await evaluate(`document.querySelector('[data-field=occupants]').hidden`), true);
    await evaluate(`__efTest.role('wizard-next').click(); true`); await sleep(250);
    const energyRefText = await evaluate(`document.querySelector('.step-card').textContent`);
    assert.ok(energyRefText.includes('2023 年全国居民人均生活用电 997 kWh/年'), '用电提示应写明全国人均参考量');
    assert.ok(energyRefText.includes('2023 年全国居民人均生活天然气 43.4 m³/年'), '天然气提示应写明全国人均参考量');
    assert.ok(energyRefText.includes('2023 年全国居民人均生活液化石油气 17.3 kg/年'), '液化石油气提示应写明全国人均参考量');
    assert.ok(energyRefText.includes('2023 年全国居民人均生活用煤 31 kg/年'), '煤炭提示应写明全国人均参考量');
    assert.ok(energyRefText.includes('住房实际占地') && energyRefText.includes('共同使用这块地的人数') && energyRefText.includes('计入：建设用地'), '家庭步骤应有实际共享占地题');
    await evaluate(`__efTest.role('wizard-next').click(); true`); await sleep(250);
    assert.strictEqual(await evaluate(`document.querySelector('.step-card').dataset.step`), 'travel');
    const beforeReveal = await evaluate(`({ metrics: document.querySelectorAll('#tab-classroom [data-metric]').length, exportTitle: document.getElementById('btn-export').title })`);
    assert.strictEqual(beforeReveal.metrics, 0, '四步答完前不应渲染结果');
    assert.ok(beforeReveal.exportTitle.includes('完成向导'));
    assert.strictEqual(await evaluate(`document.querySelectorAll('[data-footprint-diagram]').length`), 0, '揭晓前的向导步骤不应出现生态足迹示意图');
    await evaluate(`__efTest.role('wizard-skip').click(); true`); await sleep(1900);
    const reveal = await evaluate(`({ planets: __efTest.metric('planets'), direct: __efTest.metric('direct'), earths: document.querySelectorAll('.reveal .earth').length })`);
    assert.deepStrictEqual(reveal, { planets: 0.55, direct: 0.82, earths: 1 });
    assert.strictEqual(await evaluate(`document.querySelectorAll('[data-footprint-diagram]').length`), 0, '揭晓页不应出现生态足迹示意图');
    await shot('00c-classroom-reveal');
    await evaluate(`__efTest.role('reveal-continue').click(); true`); await sleep(400);
    const results = await evaluate(`({ direct: __efTest.metric('direct'), planets: __efTest.metric('planets'), reference: __efTest.metric('reference-total'), chips: document.querySelectorAll('.answer-chips .chip').length, sources: document.querySelectorAll('#classroom-result .source-card').length, actions: [...document.querySelectorAll('#classroom-result .action-card')].map((x) => x.dataset.card) })`);
    assert.deepStrictEqual(results, { direct: 0.82, planets: 0.55, reference: 3.57, chips: 4, sources: 7, actions: ['meat'] });
    await shot('00-classroom-default');
    const lowPlanets = await evaluate(`(() => { const K = window.EF.classroom; const low = Object.assign({}, K.DEFAULTS, { meat: 0, animal: 0, plant: 0.6, distanceKm: 0, schoolDays: 0, monthlyKWh: 0, householdSize: 1, homeNights: 0, monthlyGasM3: 0, annualLpgKg: 0, annualCoalKg: 0, longTrips: 0 }); return K.calculate(low).planets; })()`);
    assert.ok(lowPlanets < 1, '全选最低应低于 1 个地球当量，实际 ' + lowPlanets);
    assert.ok((await evaluate(`__efTest.text('#classroom-result')`)).includes('没有算的部分（不估算）'));
    pass('学生向导：开场、校验、揭晓与结果（揭晓前不泄露数值）', { reveal, results, lowPlanets });

    // 2b. 结果页生态足迹示意图动画：单个 SVG、总量常显、六类依次高亮、三项构成出场、暂停续播、计时器清理、减少动态效果与 390px 布局
    const fdQ = `const card = document.querySelector('[data-footprint-diagram]'); const q = (r) => card.querySelector('[data-role="' + r + '"]');`;
    // 动画内数据与顶部主卡、构成卡逐项对照；数值不用 data-metric，避免与主卡重复抓取
    const fdResult = `(() => { const svg = q('fd-svg'), top = (m) => document.querySelector('#classroom-result [data-metric=' + m + ']').textContent;
      const rows = [...document.querySelectorAll('#classroom-result .composition .bar-row')].slice(0, 3), ids = ['food', 'housing', 'transport'];
      const txt = (r) => { const n = q(r); return n ? n.textContent.trim() : null; };
      return { total: txt('fd-total'), planets: txt('fd-planets'), largest: txt('fd-largest'),
        modules: ids.map((id) => [q('fd-module-' + id).querySelector('text').textContent.trim(), txt('fd-gha-' + id), txt('fd-share-' + id)]),
        bars: ids.map((id) => { const b = q('fd-bar-' + id); return [b.dataset.share, Number(b.getAttribute('width'))]; }),
        inSvg: q('fd-result').ownerSVGElement === svg, mobile: (() => { const m = q('fd-mobile-result'); return m ? { text: m.textContent, display: getComputedStyle(m).display } : null; })(),
        metric: [top('direct'), top('planets')], largestTop: document.querySelector('#classroom-result .ledger-direct .ledger-foot').textContent,
        composition: rows.map((row) => [row.querySelector('.bar-label span').textContent, row.querySelector('.bar-label strong').textContent, row.querySelector('.bar-share').textContent]),
        compositionWidths: rows.map((row) => parseFloat(row.querySelector('.bar-fill').style.width)), cardMetrics: card.querySelectorAll('[data-metric]').length,
        noReference: !/3\\.57|全国|NEFBA/.test(q('fd-result').textContent + (q('fd-mobile-result') ? q('fd-mobile-result').textContent : '')) }; })()`;
    const checkFdResult = (res, expected, label) => {
      assert.deepStrictEqual({ total: res.total, planets: res.planets, largest: res.largest, modules: res.modules }, expected, label + '：动画内结果数据应为当前 ClassroomResult');
      assert.deepStrictEqual([res.total, res.planets], res.metric, label + '：动画总量应与顶部主卡 data-metric 一致');
      assert.strictEqual(res.largestTop, '最大直接项：' + res.largest, label + '：最大直接项应与主卡一致');
      assert.deepStrictEqual(res.modules, res.composition, label + '：三项构成应与构成卡逐项一致');
      res.bars.forEach(([share, width], i) => { assert.strictEqual(share, res.modules[i][2], label + '：条长标注应等于显示的占比'); assert.ok(Math.abs(width - res.compositionWidths[i] / 100 * 90) < 0.05, label + '：动画条宽应由真实占比计算'); });
      assert.deepStrictEqual([res.inSvg, res.cardMetrics, res.noReference], [true, 0, true], label + '：结果应画在同一 SVG 内，且不含全国参照');
      assert.ok(res.mobile && res.mobile.text.includes(res.total) && res.mobile.display === 'none', label + '：桌面端只显示图内数据，移动端文字替代为隐藏状态');
    };
    const fdState = `({ svg: q('fd-svg').dataset.state, scene: card.dataset.scene, play: q('fd-play').textContent.trim(), replayHidden: q('fd-replay').hidden, playing: card.classList.contains('is-playing'), running: EF.footprintDiagram.running(), ring: (() => { const r = q('fd-svg').querySelector('.fd-ring.is-current'); return r ? r.dataset.land : null; })(), status: q('fd-status').textContent, callouts: getComputedStyle(q('fd-module-food')).opacity, hud: getComputedStyle(q('fd-hud')).opacity })`;
    const fd = await evaluate(`(async () => {
      ${fdQ}
      const cards = [...document.querySelectorAll('#classroom-result > section.card')], at = cards.indexOf(card);
      card.scrollIntoView({ block: 'start' });
      await new Promise((r) => setTimeout(r, 300));
      const svg = q('fd-svg'), img = svg.querySelector('[data-role=fd-illustration]'), sr = svg.getBoundingClientRect(), rings = [...svg.querySelectorAll('.fd-ring')];
      const fit = EF.footprintDiagram.ITEMS.every((it, i) => { const r = rings[i].querySelector('rect').getBoundingClientRect(), [l, t, w, h] = it.box; return r.left <= sr.left + sr.width * l / 100 + 1 && r.right >= sr.left + sr.width * (l + w) / 100 - 1 && r.top <= sr.top + sr.height * t / 100 + 1 && r.bottom >= sr.top + sr.height * (t + h) / 100 - 1; });
      return { total: document.querySelectorAll('[data-footprint-diagram]').length, before: !!cards[at - 1] && cards[at - 1].classList.contains('six-classes') && !!cards[at - 2] && cards[at - 2].classList.contains('composition'), after: !!cards[at + 1] && cards[at + 1].classList.contains('estimation'),
        tags: [...svg.querySelectorAll('.fd-tag')].map((t) => [t.dataset.land, t.dataset.status, t.textContent]), scale: q('fd-scale').textContent,
        single: { svgs: card.querySelectorAll('svg.fd-svg').length, details: card.querySelectorAll('details').length, imgs: card.querySelectorAll('img').length, stepButtons: card.querySelectorAll('.fd-step, [data-role=fd-prev], [data-role=fd-next]').length },
        stage: { viewBox: svg.getAttribute('viewBox'), href: img.getAttribute('href'), box: ['x', 'y', 'width', 'height'].map((a) => img.getAttribute(a)) },
        rings: { count: rings.length, lands: rings.map((r) => r.dataset.land), fit, current: svg.querySelectorAll('.fd-ring.is-current').length },
        caption: q('fd-caption').textContent.trim(), desc: svg.querySelector('desc').textContent, segs: card.querySelectorAll('.fd-seg').length, live: q('fd-status').getAttribute('aria-live'),
        state: ${fdState}, conceptNoValues: EF.footprintDiagram.ITEMS.every((it) => !/%|gha/.test(it.name + it.desc)) && !/%|gha/.test(q('fd-caption').textContent) };
    })()`);
    assert.strictEqual(fd.total, 1, '结果页应只有一张生态足迹示意图');
    assert.ok(fd.before && fd.after, '示意图卡应位于“按活动看”“按教材六类看”之后、“没有算的部分（不估算）”之前');
    assert.deepStrictEqual(fd.tags, [['built', 'missing', '待补'], ['carbon', 'known', '0.238 gha'], ['forest', 'missing', '待补'], ['grazing', 'known', '0.176 gha'], ['crop', 'known', '0.220 gha'], ['fishing', 'known', '0.185 gha']], '图上六类数值标签应来自当前结果，待补不写 0');
    assert.ok(fd.scale.includes('不按比例') && fd.scale.includes('按数值比例绘制'), '图解应注明哪些按比例、哪些不按比例');
    assert.deepStrictEqual(fd.single, { svgs: 1, details: 0, imgs: 0, stepButtons: 0 }, '示意图应精简为单个 SVG 动画，不再有静态结果带、六类按钮组或折叠短片');
    assert.deepStrictEqual(fd.stage, { viewBox: '0 0 960 640', href: 'assets/ecological-footprint-diagram.png', box: ['0', '0', '960', '640'] }, '动画应在同一 SVG 内嵌入冻结的 1536×1024 原图');
    assert.deepStrictEqual(fd.rings, { count: 6, lands: ['built', 'carbon', 'forest', 'grazing', 'crop', 'fishing'], fit: true, current: 0 }, '六个高亮框应罩住原图标签框，默认不高亮');
    assert.strictEqual(fd.caption, FD_SCOPE);
    assert.ok(FD_NAMES.every((n) => fd.desc.includes(n)) && fd.desc.includes('表示支持水产品生产所需的水域面积。') && fd.desc.includes('0.820 gha/年'), 'SVG 描述应写出六类释义与当前结果');
    assert.deepStrictEqual({ segs: fd.segs, live: fd.live }, { segs: 7, live: 'polite' });
    assert.deepStrictEqual({ ...fd.state, status: fd.state.status.startsWith('点“播放动画”') }, { svg: 'complete', scene: 'all', play: '播放动画', replayHidden: true, playing: false, running: 0, ring: null, status: true, callouts: '1', hud: '1' }, '默认显示含当前结果的完整画面，不自动播放');
    assert.ok(fd.conceptNoValues, '六类释义与范围说明不应出现百分比或 gha 数值；数值只在动画结果层');
    const fdData = await evaluate(`(() => { ${fdQ} return ${fdResult}; })()`);
    checkFdResult(fdData, { total: '0.820', planets: '0.55', largest: '食物', modules: [['食物', '0.582 gha', '70.9%'], ['家庭能源', '0.238 gha', '29.1%'], ['出行', '0.000 gha', '0.0%']] }, '默认输入');
    await evaluate(`window.scrollBy(0, -90); true`);
    await shot('00e-classroom-footprint-diagram');
    const fdStepMs = await evaluate(`EF.footprintDiagram.STEP_MS`);
    await evaluate(`(() => { ${fdQ} q('fd-play').click(); return true; })()`); await sleep(900);
    const fdStart = await evaluate(`(() => { ${fdQ} return ${fdState}; })()`);
    assert.deepStrictEqual(fdStart, { svg: 'land', scene: 'built', play: '暂停', replayHidden: false, playing: true, running: 1, ring: 'built', status: '建设用地：表示交通设施、住房、工业建筑物、水电库区等人类基础设施所占用的土地面积。你的这一类：待补（住房实际占地未填写）。', callouts: '0', hud: '1' }, '播放后先高亮第 1 类并写出你的该类数值；总量常显，活动构成稍后出现');
    await sleep(fdStepMs);
    const fdAdvanced = await evaluate(`(() => { ${fdQ} return ${fdState}; })()`);
    assert.deepStrictEqual({ scene: fdAdvanced.scene, ring: fdAdvanced.ring, playing: fdAdvanced.playing, running: fdAdvanced.running, status: fdAdvanced.status.startsWith('碳足迹：') }, { scene: 'carbon', ring: 'carbon', playing: true, running: 1, status: true }, '播放时应按顺序前进到第 2 类');
    await shot('00g-classroom-footprint-animation');
    const fdPaused = await evaluate(`(() => { ${fdQ} q('fd-play').click(); return ${fdState}; })()`);
    await sleep(fdStepMs + 300);
    const fdHeld = await evaluate(`(() => { ${fdQ} return ${fdState}; })()`);
    assert.deepStrictEqual([fdPaused.scene, fdPaused.play, fdPaused.playing, fdPaused.running, fdPaused.replayHidden, fdHeld.scene, fdHeld.ring], ['carbon', '继续播放', false, 0, false, 'carbon', 'carbon'], '暂停应停止计时器并保持当前画面');
    await evaluate(`(() => { ${fdQ} q('fd-play').click(); return true; })()`);
    assert.strictEqual(await evaluate(`EF.footprintDiagram.running()`), 1, '继续播放应恢复计时');
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); true`); await sleep(300);
    assert.strictEqual(await evaluate(`document.querySelectorAll('[data-footprint-diagram]').length`), 0, '教师面板不应出现生态足迹示意图');
    await sleep(fdStepMs + 600);
    assert.strictEqual(await evaluate(`EF.footprintDiagram.running()`), 0, '示意图节点移除后计时器与动画帧都应停止');
    await evaluate(`document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    const fdBack = await evaluate(`(() => { ${fdQ} const s = ${fdState}; return { phase: document.getElementById('classroom-body').dataset.phase, total: document.querySelectorAll('[data-footprint-diagram]').length, svg: s.svg, scene: s.scene, play: s.play, playing: s.playing, running: s.running }; })()`);
    assert.deepStrictEqual(fdBack, { phase: 'results', total: 1, svg: 'complete', scene: 'all', play: '播放动画', playing: false, running: 0 }, '重新渲染后回到完整画面且不自动播放');
    const fdFull = await evaluate(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), ids = ['food', 'housing', 'transport'];
      const box = document.createElement('div'); box.style.cssText = 'position:absolute;left:0;top:0;width:900px'; document.body.appendChild(box);
      const node = EF.footprintDiagram.mount(box, { result: EF.classroom.calculate(EF.classroom.DEFAULTS), stepMs: 150 }), q = (r) => node.querySelector('[data-role="' + r + '"]'), seen = [];
      let sawZero = false;
      q('fd-play').click();
      for (let i = 0; i < 160 && node.dataset.scene !== 'all'; i++) { const s = node.dataset.scene; if (seen[seen.length - 1] !== s) seen.push(s); if (s === 'result' && q('fd-share-food').textContent === '0.0%') sawZero = true; await sleep(40); }
      const o = q('fd-result').getBoundingClientRect(), r = q('fd-svg').getBoundingClientRect();
      const end = { scene: node.dataset.scene, svg: q('fd-svg').dataset.state, play: q('fd-play').textContent.trim(), running: EF.footprintDiagram.running(), total: q('fd-total').textContent, planets: q('fd-planets').textContent, largest: q('fd-largest').textContent,
        modules: ids.map((id) => [q('fd-gha-' + id).textContent, q('fd-share-' + id).textContent]), inside: o.left >= r.left - 2 && o.right <= r.right + 2 && o.top >= r.top - 2 && o.bottom <= r.bottom + 2 };
      box.remove();
      return { seen, sawZero, end };
    })()`);
    assert.deepStrictEqual(fdFull.seen, ['built', 'carbon', 'forest', 'grazing', 'crop', 'fishing', 'result'], '动画应先依次高亮六类，最后标出三项构成');
    assert.ok(fdFull.sawZero, '三项构成出场时应从 0 开始计数');
    assert.deepStrictEqual(fdFull.end, { scene: 'all', svg: 'complete', play: '播放动画', running: 0, total: '0.820', planets: '0.55', largest: '食物', modules: [['0.582 gha', '70.9%'], ['0.238 gha', '29.1%'], ['0.000 gha', '0.0%']], inside: true }, '播放结束后停在含当前结果的完整画面');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    const fdCalm = await evaluate(`(async () => { ${fdQ} q('fd-play').click(); await new Promise((r) => setTimeout(r, 150)); const s = ${fdState}; const out = { scene: s.scene, ring: s.ring, hud: s.hud, status: s.status, total: q('fd-total').textContent }; q('fd-play').click(); out.pausedRunning = EF.footprintDiagram.running(); return out; })()`);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    assert.deepStrictEqual(fdCalm, { scene: 'built', ring: 'built', hud: '1', status: '建设用地：表示交通设施、住房、工业建筑物、水电库区等人类基础设施所占用的土地面积。你的这一类：待补（住房实际占地未填写）。', total: '0.820', pausedRunning: 0 }, '减少动态效果时仍可逐类讲解，但不做数字递增和出场动画');
    const fdLayout = {};
    const theme0 = await evaluate(`document.documentElement.dataset.theme`), projection0 = await evaluate(`document.documentElement.dataset.projection`);
    await viewport(390, 844, true);
    for (const [name, theme, projection] of [['mobile', theme0, 'off'], ['mobile_dark', 'dark', 'off'], ['mobile_projection', theme0, 'on']]) {
      await evaluate(`document.documentElement.dataset.theme = '${theme}'; document.documentElement.dataset.projection = '${projection}'; true`); await sleep(200);
      fdLayout[name] = await evaluate(`(() => { ${fdQ} card.scrollIntoView({ block: 'start' }); const vw = window.innerWidth, mobile = card.querySelector('.fd-mobile-result'); return { ...__efTest.overflow(), cardFits: card.scrollWidth <= card.clientWidth + 1, mobileDisplay: mobile ? getComputedStyle(mobile).display : null, outside: [...card.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length }; })()`);
      assert.ok(fdLayout[name].sw <= fdLayout[name].vw && fdLayout[name].cardFits && fdLayout[name].outside === 0 && fdLayout[name].mobileDisplay !== 'none', '示意图卡 390px 不应横向溢出且应显示移动端数据文字：' + name + ' ' + JSON.stringify(fdLayout[name]));
      if (name === 'mobile') await shot('00f-classroom-footprint-diagram-mobile');
    }
    await evaluate(`document.documentElement.dataset.theme = '${theme0}'; document.documentElement.dataset.projection = '${projection0}'; window.scrollTo(0, 0); true`);
    await viewport(1440, 1000);
    pass('结果页生态足迹示意图：单个 SVG 动画、总量常显与六类依次高亮、三项构成出场、暂停续播与计时器清理、减少动态效果、揭晓前与教师面板不出现、390px 不溢出', { result: { total: fdData.total, planets: fdData.planets, largest: fdData.largest, modules: fdData.modules }, scenes: fdFull.seen, autoplay: [fdStart.scene, fdAdvanced.scene], paused_running: fdPaused.running, after_rerender_running: 0, reduced_motion: fdCalm.total, layout: fdLayout });
    // 3. 向导结果里应用有限行动并撤销，切换到教师面板后输入保持
    await evaluate(`document.querySelector('.action-card [data-action="meat"]').click(); true`); await sleep(400);
    const afterMeat = await evaluate(`({ direct: __efTest.metric('direct'), actions: [...document.querySelectorAll('#classroom-result .action-card')].map((x) => x.dataset.card), toast: document.querySelector('.toast:last-of-type').innerText })`);
    assert.ok(afterMeat.direct < 0.82);
    assert.deepStrictEqual(afterMeat.actions, [], '畜肉降档后不应再出现畜肉或节电行动');
    assert.ok(afterMeat.toast.includes('已应用'));
    const fdMeat = await evaluate(`(() => { ${fdQ} return ${fdResult}; })()`);
    checkFdResult(fdMeat, { total: '0.725', planets: '0.49', largest: '食物', modules: [['食物', '0.487 gha', '67.1%'], ['家庭能源', '0.238 gha', '32.9%'], ['出行', '0.000 gha', '0.0%']] }, '畜肉降档后');
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.metric('direct')`), 0.82, '撤销后回到原值');
    const fdUndo = await evaluate(`(() => { ${fdQ} return ${fdResult}; })()`);
    checkFdResult(fdUndo, { total: '0.820', planets: '0.55', largest: '食物', modules: [['食物', '0.582 gha', '70.9%'], ['家庭能源', '0.238 gha', '29.1%'], ['出行', '0.000 gha', '0.0%']] }, '撤销后');
    await evaluate(`document.querySelector('.action-card [data-action="meat"]').click(); true`); await sleep(500);
    await load('#/classroom');
    const reloaded = await evaluate(`({ phase: document.getElementById('classroom-body').dataset.phase, direct: __efTest.metric('direct') })`);
    assert.strictEqual(reloaded.phase, 'results', '已揭晓的向导刷新后直接回到结果页');
    assert.ok(reloaded.direct < 0.82, '刷新后保留已应用的行动');
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.field('畜肉食用频率').value`), '0.4', '切换模式后输入保持');
    const dashRefText = await evaluate(`document.querySelector('#tab-classroom').textContent`);
    assert.ok(dashRefText.includes('2024 年全国居民人均禽、蛋、奶合计 39.2 千克/年') && dashRefText.includes('2024 年全国居民人均水产品 15.1 千克/年'), '教师面板的禽蛋奶与水产品提示应写明全国人均参考量');
    assert.ok(!dashRefText.includes('补充：'), '教师面板不应再有独立的“补充：”分区');
    const dashboardGroups = await evaluate(`(() => { const root = document.querySelector('#tab-classroom .split-form'); const top = [...root.querySelectorAll(':scope > details.section')]; return { titles: top.map((s) => s.querySelector(':scope > summary .section-title strong').textContent), ids: top.map((s) => s.dataset.section), extraDetails: root.querySelectorAll('details:not(.section)').length }; })()`);
    assert.deepStrictEqual(dashboardGroups.titles, ['饮食', '交通出行', '家庭能源', '纸品、木材与住房占地']);
    assert.deepStrictEqual(dashboardGroups.ids, ['food', 'commute', 'energy', 'land']);
    assert.ok((await evaluate(`__efTest.text('#tab-classroom .split-form .form-note')`)).startsWith('统计边界：'), '教师面板表单下方应保留一句统计边界说明');
    assert.strictEqual(dashboardGroups.extraDetails, 0, '教师面板不应再有折叠区');
    const mergedLabels = ['禽、蛋、奶合计', '水产品（鱼虾贝等）', '每年用纸量', '每年新增木制品（原木当量）', '住房实际占地', '共同使用这块地的人数', '主食、蔬果和油糖合计', '食物默认参照人群', '假期主要交通方式', '每年长途往返次数', '每次往返距离', '每月管道天然气', '每年液化石油气', '每年生活用煤'];
    const mergedVisible = await evaluate(`${JSON.stringify(mergedLabels)}.every((k) => __efTest.fieldNode(k).offsetParent !== null)`);
    assert.ok(mergedVisible, '合并后的字段应直接可见，不需展开折叠');
    await evaluate(`__efTest.click('恢复全国参考示例'); true`); await sleep(300);
    assert.strictEqual(await evaluate(`__efTest.field('畜肉食用频率').value`), '1');
    // 4a. 教师面板逐项把可填项调到最低：全选最低不得超过 1 个地球
    await evaluate(`(() => {
      const t = __efTest;
      [['单程距离','0'],['每年上学天数','0'],['小汽车同乘人数（含你）','1'],['家庭月用电量','0'],['共同居住人数','1'],['每周在家住几晚','0'],['每月管道天然气','0'],['每年液化石油气','0'],['每年生活用煤','0'],['每年长途往返次数','0'],['每次往返距离','0'],['畜肉食用频率','0'],['禽、蛋、奶合计','0'],['水产品（鱼虾贝等）','0'],['主食、蔬果和油糖合计','0.6'],].forEach(([k,v]) => t.set(k,v));
      return true;
    })()`); await sleep(500);
    const lowUi = await evaluate(`__efTest.metric('planets')`);
    assert.ok(lowUi < 1, '教师面板逐项选最低应低于 1 个地球，实际 ' + lowUi);
    await evaluate(`__efTest.click('恢复全国参考示例'); true`); await sleep(300);
    pass('有限行动的应用、撤销与模式切换', { after_meat_direct: afterMeat.direct, remaining_actions: afterMeat.actions, diagram_result_after_meat: [fdMeat.direct, fdMeat.planets, fdMeat.modules[0]], diagram_result_after_undo: [fdUndo.direct, fdUndo.planets] });

    // 4. 教师面板：双账、扩展数据、方案表与有限行动（原第 1 条路径）
    const planetsBefore = await evaluate(`__efTest.metric('planets')`);
    const directBefore = await evaluate(`__efTest.metric('direct')`);
    const scenarioRows = await evaluate(`[...document.querySelectorAll('#classroom-result .scenario-table tbody tr')].slice(1).map((row) => ({ direct: row.cells[1].textContent }))`);
    assert.ok(scenarioRows.length >= 1);
    scenarioRows.forEach((row, i) => { assert.ok(Number(row.direct) > 0, '方案行应显示可复算数值：' + i + ' ' + JSON.stringify(row)); });
    const fit = await evaluate(`(() => { const box = document.querySelector('#classroom-result .scenario-scroll'); return { client: box.clientWidth, scroll: box.scrollWidth }; })()`);
    assert.ok(fit.scroll <= fit.client + 1, '桌面端方案表不应横向截断：' + JSON.stringify(fit));
    await evaluate(`__efTest.set('每年长途往返次数', 2); __efTest.set('假期主要交通方式', 'air'); true`); await sleep(300);
    const directTravel = await evaluate(`__efTest.metric('direct')`);
    assert.ok(directTravel > directBefore, '假期长途出行应提高直接足迹');
    assert.ok((await evaluate(`__efTest.text('#classroom-result')`)).includes('长途出行在适合铁路时改乘高铁'));
    await evaluate(`__efTest.set('主要通勤方式', 'gasoline'); true`); await sleep(300);
    const planetsCar = await evaluate(`__efTest.metric('planets')`);
    assert.ok(planetsCar > planetsBefore, '小汽车通勤应提高地球数');
    assert.ok((await evaluate(`__efTest.text('#classroom-result')`)).includes('上学改乘公交'));
    const directCar = await evaluate(`__efTest.metric('direct')`);
    await evaluate(`document.querySelector('#classroom-result [data-action="commute"]').click(); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.field('主要通勤方式').value`), 'bus');
    const directBus = await evaluate(`__efTest.metric('direct')`);
    assert.ok(directBus < directCar, '有限行动应用后直接足迹应下降');
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.field('主要通勤方式').value`), 'gasoline');
    await evaluate(`document.querySelectorAll('#classroom-result details').forEach((x) => { x.open = true; }); true`);
    assert.ok((await evaluate(`__efTest.text('#classroom-result')`)).includes('年往返距离 = 3 × 2 × 200 = 1200 公里'));
    await evaluate(`__efTest.set('单程距离', 'abc'); true`); await sleep(250);
    const stale = await evaluate(`({ banner: __efTest.text('#classroom-result').includes('结果未更新'), disabled: [...document.querySelectorAll('#classroom-result [data-action]')].every((b) => b.disabled), direct: __efTest.metric('direct') })`);
    assert.deepStrictEqual(stale, { banner: true, disabled: true, direct: directCar });
    await evaluate(`__efTest.set('单程距离', '3'); true`); await sleep(250);
    pass('教师面板：双账、扩展数据、方案对比、行动撤销与无效输入保护', { default_planets: planetsBefore, low_ui_planets: lowUi, car_planets: planetsCar, direct_travel_added: Number((directTravel - directBefore).toFixed(4)), action: 'gasoline → bus → 撤销', stale_keeps: directCar });
    await evaluate(`__efTest.click('恢复全国参考示例'); true`); await sleep(300);
    await evaluate(`document.querySelector('#classroom-result .scenario-panel').scrollIntoView({ block: 'start' }); window.scrollTo(0, 0); true`);
    await shot('00-classroom-scenarios');

    // 4b. 课堂六类（T02）：只调鱼类、纸量/原木、占地、电量；按活动与按六类同一批贡献；回到答案、键盘、打印、390px、减少动态效果与旧存档迁移
    const sixState = (extra) => `(() => { const K = EF.classroom, r = K.calculate(Object.assign({}, K.DEFAULTS, ${JSON.stringify(extra)})), card = document.querySelector('#classroom-result .six-classes');
      const text = (l) => l.gha === null ? '待补' : l.gha.toFixed(3) + ' gha' + (l.status === 'missing' ? '（另有待补）' : '');
      return { shown: [...card.querySelectorAll('.six-row')].map((row) => [row.dataset.land, row.dataset.status, row.querySelector('.six-value').textContent]),
        expected: r.six.lands.map((l) => [l.id, l.status, text(l)]), composition: [...document.querySelectorAll('#classroom-result .composition .bar-row')].map((row) => row.querySelector('.bar-label strong').textContent),
        direct: __efTest.metric('direct'), modelDirect: Number(r.direct_gha.toFixed(3)), head: card.querySelector('.notice strong').textContent, notice: card.querySelector('.notice').textContent,
        edits: card.querySelectorAll('button[data-edit-field]').length, sum: r.six.lands.reduce((s, l) => s + (l.gha || 0), 0), complete: r.six.complete }; })()`;
    const sixAt = async (extra, label) => { const s = await evaluate(sixState(extra)); assert.deepStrictEqual(s.shown, s.expected, label + '：六类卡应显示当前 ClassroomResult.six'); assert.strictEqual(s.direct, s.modelDirect, label + '：主卡与模型一致'); assert.ok(Math.abs(s.sum - s.direct) < 0.002, label + '：六类已知小计与活动合计相同'); return s; };
    const changedLands = (a, b) => a.shown.filter((row, i) => row[2] !== b.shown[i][2]).map((row) => row[0]);
    const changedGroups = (a, b) => a.composition.map((v, i) => (v !== b.composition[i] ? i : null)).filter((i) => i !== null);
    const pressEnter = async () => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }); };
    const sixBase = await sixAt({}, '默认');
    assert.deepStrictEqual(sixBase.shown.map((row) => row[1]), ['known', 'missing', 'known', 'known', 'missing', 'known']);
    assert.strictEqual(sixBase.head, '完整六类目标：未完成');
    assert.deepStrictEqual(sixBase.composition.slice(3), ['待补', '待补'], '新增活动组留空时显示待补，不写 0');
    await evaluate(`__efTest.set('水产品（鱼虾贝等）', '1.8'); true`); await sleep(300);
    const sixFish = await sixAt({ fish: 1.8 }, '只调鱼类');
    assert.deepStrictEqual([changedLands(sixBase, sixFish), changedGroups(sixBase, sixFish)], [['fishing'], [0]], '只调鱼类时只变渔业用地与食物组');
    await evaluate(`__efTest.set('水产品（鱼虾贝等）', '1'); __efTest.set('每年新增木制品（原木当量）', '0.05'); true`); await sleep(300);
    const sixTimber = await sixAt({ timberM3: 0.05 }, '只调原木');
    assert.deepStrictEqual(changedLands(sixBase, sixTimber), ['forest']);
    await evaluate(`__efTest.set('每年用纸量', '0'); true`); await sleep(300);
    const sixPaper0 = await sixAt({ timberM3: 0.05, paperKg: 0 }, '纸量 0');
    await evaluate(`__efTest.set('每年用纸量', '5'); true`); await sleep(300);
    const sixPaper5 = await sixAt({ timberM3: 0.05, paperKg: 5 }, '纸量 5');
    assert.deepStrictEqual([sixPaper0.shown[1][1], sixPaper5.shown[1][1], sixPaper5.direct], ['known', 'missing', sixPaper0.direct], '纸量非零时林地待补，已知小计不变');
    assert.ok(sixPaper5.notice.includes('林地·纸品（缺换算系数）'), '缺系数应列为补件：' + sixPaper5.notice);
    await evaluate(`__efTest.set('住房实际占地', '600'); true`); await sleep(300);
    const sixLandNoUsers = await sixAt({ timberM3: 0.05, paperKg: 5, builtLandM2: 600 }, '占地缺人数');
    assert.ok(sixLandNoUsers.notice.includes('建设用地·住房实际占地（缺共享人数）'));
    await evaluate(`__efTest.set('共同使用这块地的人数', '60'); true`); await sleep(300);
    const sixLand = await sixAt({ timberM3: 0.05, paperKg: 5, builtLandM2: 600, landUsers: 60 }, '只调占地');
    assert.deepStrictEqual(changedLands(sixLandNoUsers, sixLand), ['built']);
    await evaluate(`__efTest.set('家庭月用电量', '500'); true`); await sleep(300);
    const sixElec = await sixAt({ timberM3: 0.05, paperKg: 5, builtLandM2: 600, landUsers: 60, monthlyKWh: 500 }, '只调电量');
    assert.deepStrictEqual([changedLands(sixLand, sixElec), changedGroups(sixLand, sixElec)], [['carbon'], [1]], '只调电量时只变碳足迹与家庭能源组');
    await evaluate(`document.querySelectorAll('#classroom-result details').forEach((x) => { x.open = true; }); true`);
    const sixFormula = await evaluate(`({ card: __efTest.text('#classroom-result .six-classes'), steps: [...document.querySelectorAll('#classroom-result .formula-steps')].map((n) => n.innerText).join('\\n') })`);
    assert.ok(sixFormula.card.includes('渔业用地 = 水产品 0.1855 = 0.1855 gha') && sixFormula.card.includes('纸品缺换算系数，待补'), '六类卡应给出简单公式与补件说明');
    assert.ok(sixFormula.steps.includes('不能与上一行相加') && sixFormula.steps.includes('原三项（与旧版同口径）'), '计算过程应写明两种视图禁止相加及旧结果可比性');
    // 键盘：Tab 可达的“改答案”按钮，用真实 Enter 按键回到教师面板中的对应输入框
    await evaluate(`document.querySelector('#classroom-result .six-row[data-land="fishing"] button[data-edit-field]').focus(); true`);
    await pressEnter(); await sleep(400);
    const sixFocus = await evaluate(`({ tag: document.activeElement.tagName, field: document.activeElement.closest('[data-field]') && document.activeElement.closest('[data-field]').dataset.field, label: document.querySelector('#classroom-result .six-row[data-land="fishing"] button[data-edit-field]').getAttribute('aria-label') })`);
    assert.deepStrictEqual(sixFocus, { tag: 'SELECT', field: 'fish', label: '回到答案修改水产品（渔业用地）' }, '改答案按钮应能用键盘回到对应输入');
    const sixPrint = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return document.getElementById('print-area').innerText; })()`);
    assert.ok(sixPrint.includes('按教材六类看（与上表同一批贡献，不能相加）') && sixPrint.includes('完整六类目标：未完成') && sixPrint.includes('缺换算系数') && sixPrint.includes('原三项（食物、家庭能源、出行）'), '打印应包含六类表、补件和旧口径可比值');
    await evaluate(`document.querySelector('#classroom-result .six-classes').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); true`);
    await shot('00h-classroom-six-dashboard');
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    const sixCalm = await evaluate(`getComputedStyle(document.querySelector('#classroom-result .six-row .bar-fill')).transitionDuration`);
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
    assert.ok(parseFloat(sixCalm) < 0.001, '减少动态效果时六类条形不做过渡：' + sixCalm);
    await viewport(390, 844, true);
    const sixMobile = await evaluate(`(() => { const card = document.querySelector('#classroom-result .six-classes'); card.scrollIntoView({ block: 'start' }); const vw = window.innerWidth; return { ...__efTest.overflow(), cardFits: card.scrollWidth <= card.clientWidth + 1, outside: [...card.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length, tags: [...document.querySelectorAll('#tab-classroom .land-tag')].filter((n) => n.getBoundingClientRect().right > vw + 1).length }; })()`);
    assert.ok(sixMobile.sw <= sixMobile.vw && sixMobile.cardFits && sixMobile.outside === 0 && sixMobile.tags === 0, '六类卡 390px 不应横向溢出：' + JSON.stringify(sixMobile));
    await shot('00i-classroom-six-mobile');
    await viewport(1440, 1000);
    await evaluate(`__efTest.click('恢复全国参考示例'); window.scrollTo(0, 0); true`); await sleep(700);
    // 旧存档：只有“禽鱼蛋奶”一个倍数、没有 fish 与新增字段，刷新后水产品沿用该倍数，结果与旧算法同口径
    await evaluate(`(() => { const raw = JSON.parse(localStorage.getItem('ef-calculator/v1')); const input = Object.assign({}, EF.classroom.DEFAULTS, { animal: 1.8 }); ['fish', 'paperKg', 'timberM3', 'builtLandM2', 'landUsers'].forEach((k) => delete input[k]); raw.classroom = { input, mode: 'wizard', phase: 'results', step: 3, maxStep: 3, revealed: true }; localStorage.setItem('ef-calculator/v1', JSON.stringify(raw)); return true; })()`);
    await load('#/classroom');
    const legacy = await evaluate(`(() => { const K = EF.classroom, r = K.calculate({ animal: 1.8 }); return { phase: document.getElementById('classroom-body').dataset.phase, direct: __efTest.metric('direct'), expected: Number(r.direct_gha.toFixed(3)), comparable: document.querySelector('[data-role=comparable]').textContent, fishing: document.querySelector('.six-row[data-land="fishing"] .six-value').textContent, fishingExpected: r.six.lands[3].gha.toFixed(3) + ' gha', tags: document.querySelectorAll('[data-footprint-diagram] .fd-tag').length, reveal: document.querySelectorAll('[data-role=reveal-six]').length }; })()`);
    assert.deepStrictEqual([legacy.phase, legacy.direct, legacy.fishing, legacy.tags], ['results', legacy.expected, legacy.fishingExpected, 6], '旧存档迁移后结果不变：' + JSON.stringify(legacy));
    assert.ok(legacy.comparable.includes('与旧版同口径'));
    await evaluate(`document.querySelector('#classroom-result .six-row[data-land="fishing"] button[data-edit-field]').focus(); true`);
    await pressEnter(); await sleep(400);
    const backToAnswer = await evaluate(`({ step: document.querySelector('.step-card').dataset.step, field: document.activeElement.closest('[data-field]') && document.activeElement.closest('[data-field]').dataset.field, value: document.activeElement.value, back: !!document.querySelector('[data-role=wizard-results]') })`);
    assert.deepStrictEqual(backToAnswer, { step: 'food', field: 'fish', value: '1.8', back: true }, '学生向导中的改答案应回到对应步骤并聚焦该题');
    await shot('00j-classroom-six-wizard-edit');
    await evaluate(`__efTest.role('wizard-results').click(); true`); await sleep(400);
    await evaluate(`document.querySelector('#classroom-result .six-classes').scrollIntoView({ block: 'start' }); window.scrollBy(0, -90); true`);
    await shot('00k-classroom-six-wizard');
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); true`); await sleep(300);
    await evaluate(`__efTest.click('恢复全国参考示例'); window.scrollTo(0, 0); true`); await sleep(500);
    pass('课堂六类：只调鱼类、纸量/原木、占地、电量；两种视图同一批贡献；改答案键盘可达；打印、390px、减少动态效果与旧存档迁移', { fish: sixFish.shown[3], paper5: sixPaper5.shown[1], land: sixLand.shown[4], electricity: sixElec.shown[5], focus: sixFocus, legacy, backToAnswer, reduced_motion: sixCalm, mobile: sixMobile });

    // 5a. 教师面板已有结果时切回未揭晓的学生向导：不得泄露、导出或打印课堂结果
    const teacherPrint = await evaluate(`(() => { window.__printed = 0; window.print = () => { window.__printed += 1; }; document.getElementById('btn-print').click(); return { printed: window.__printed, text: document.getElementById('print-area').innerText }; })()`);
    assert.strictEqual(teacherPrint.printed, 1); assert.ok(teacherPrint.text.length > 100);
    await evaluate(`document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    assert.strictEqual(await evaluate(`document.getElementById('print-area').innerText`), '', '撤销课堂快照应立即清空打印区');
    const leakCheck = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then((d) => { window.__printed = 0; window.print = () => { window.__printed += 1; }; document.getElementById('btn-print').click(); return { phase: document.getElementById('classroom-body').dataset.phase, metrics: document.querySelectorAll('#tab-classroom [data-metric]').length, exported: d, printed: window.__printed, printText: document.getElementById('print-area').innerText }; })`);
    assert.deepStrictEqual(leakCheck, { phase: 'intro', metrics: 0, exported: null, printed: 0, printText: '' }, '未揭晓的向导不应泄露教师面板结果');
    assert.strictEqual(await evaluate(`document.querySelectorAll('[data-footprint-diagram]').length`), 0, '未揭晓的向导不应出现生态足迹示意图');
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); true`); await sleep(300);
    pass('切回未揭晓的学生向导时不泄露、不导出、不打印课堂结果', leakCheck);

    // 5. 来源卡、导出与打印（原第 2 条路径）
    const sources = await evaluate(`[...document.querySelectorAll('#classroom-result .source-card')].map((x) => x.textContent)`);
    assert.strictEqual(sources.length, 7);
    assert.ok(sources.some((x) => x.includes('表 6-4') && x.includes('不含在外饮食')));
    assert.ok(sources.some((x) => x.includes('997 kWh') && x.includes('43.4') && x.includes('表 9-13')));
    assert.ok(sources.some((x) => x.includes('NEFBA') && x.includes('背景参照')));
    assert.ok(sources.some((x) => x.includes('不把日常消费')));
    const crExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then((d) => { window.print = () => {}; document.getElementById('btn-print').click(); return { name: d.name, keys: Object.keys(d.data), kind: d.data.kind, version: d.data.paramsVersion, appVersion: d.data.appVersion, sources: d.data.result.sources.length, direct: d.data.result.direct_gha, total: d.data.result.total_gha, reference: d.data.result.national_reference.gha, inputMeat: d.data.input.meat, printText: document.getElementById('print-area').innerText }; })`);
    assert.strictEqual(crExport.name, 'ecological-footprint-classroom.json');
    assert.deepStrictEqual(crExport.keys, ['kind', 'generatedAt', 'app', 'appVersion', 'paramsVersion', 'accountsSource', 'input', 'result']);
    assert.strictEqual(crExport.kind, 'classroom');
    assert.strictEqual(crExport.version, PARAMS_VERSION);
    assert.strictEqual(crExport.appVersion, APP_VERSION);
    assert.strictEqual(crExport.sources, 7);
    assert.ok(Math.abs(crExport.direct - 0.82) < 0.001, '导出可核算足迹应为默认 0.820：' + crExport.direct);
    assert.strictEqual(crExport.total, crExport.direct, '导出总结果不得回到全国人均 3.57');
    assert.strictEqual(crExport.reference, 3.57);
    assert.strictEqual(crExport.inputMeat, 1, '导出的输入与结果应来自同一次有效计算');
    assert.ok(crExport.printText.includes('国家统计局') && crExport.printText.includes('可核算足迹') && crExport.printText.includes('方案情景对比'));
    const printMedia = { screen: await evaluate(`getComputedStyle(document.getElementById('print-area')).display`) };
    await send('Emulation.setEmulatedMedia', { media: 'print' });
    Object.assign(printMedia, await evaluate(`({ area: getComputedStyle(document.getElementById('print-area')).display, main: getComputedStyle(document.getElementById('main')).display, header: getComputedStyle(document.getElementById('app-header')).display })`));
    await send('Emulation.setEmulatedMedia', { media: '' });
    assert.deepStrictEqual(printMedia, { screen: 'none', area: 'block', main: 'none', header: 'none' }, '打印样式应只输出打印区，屏幕上隐藏打印区');
    pass('课堂来源卡、JSON 导出与打印', { sources: crExport.sources, version: crExport.version, appVersion: crExport.appVersion, printMedia });

    // 6. 本地保存：刷新后恢复模式与输入；清除后回到默认
    await evaluate(`__efTest.set('主要通勤方式', 'rail'); true`); await sleep(500);
    await load('#/classroom');
    const restored = await evaluate(`({ mode: document.getElementById('classroom-body').dataset.mode, commute: __efTest.field('主要通勤方式').value, saved: JSON.parse(localStorage.getItem('ef-calculator/v1')).schema })`);
    assert.deepStrictEqual(restored, { mode: 'dashboard', commute: 'rail', saved: 1 });
    await evaluate(`document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    assert.strictEqual(await evaluate(`document.getElementById('classroom-body').dataset.phase`), 'intro', '教师面板恢复示例会同时重置学生向导进度');
    await evaluate(`document.querySelector('#data-menu summary').click(); true`); await sleep(150);
    const menuEsc = await evaluate(`(() => { const m = document.getElementById('data-menu'), s = m.querySelector('summary'); const opened = m.open; s.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return { opened, open: m.open, focus: document.activeElement === s }; })()`);
    assert.deepStrictEqual(menuEsc, { opened: true, open: false, focus: true }, 'Esc 应关闭本地数据菜单并把焦点还给按钮');
    await evaluate(`document.querySelector('#data-menu summary').click(); true`); await sleep(150);
    assert.ok((await evaluate(`__efTest.text('#data-menu .menu-status')`)).includes('已'));
    await evaluate(`document.getElementById('btn-clear-data').click(); true`); await sleep(100);
    assert.ok((await evaluate(`document.getElementById('btn-clear-data').textContent`)).includes('再次点击'));
    await evaluate(`document.getElementById('btn-clear-data').click(); true`); await sleep(1100);
    await evaluate(HELPERS);
    const cleared = await evaluate(`({ mode: document.getElementById('classroom-body').dataset.mode, phase: document.getElementById('classroom-body').dataset.phase, stored: localStorage.getItem('ef-calculator/v1') })`);
    assert.strictEqual(cleared.mode, 'wizard');
    assert.strictEqual(cleared.phase, 'intro');
    assert.ok(cleared.stored === null || JSON.parse(cleared.stored).classroom === undefined, '清除后不应残留课堂存档');
    pass('本地自动保存：刷新恢复与二次确认清除', { restored, cleared: { mode: cleared.mode, phase: cleared.phase } });

    // 7. 主题与投屏大字
    await evaluate(`document.getElementById('btn-theme').click(); document.getElementById('btn-theme').click(); true`); await sleep(300);
    const dark = await evaluate(`(() => { const m = getComputedStyle(document.body).backgroundColor.match(/[0-9]+/g).map(Number); return { theme: document.documentElement.dataset.theme, lum: (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 }; })()`);
    assert.strictEqual(dark.theme, 'dark');
    assert.ok(dark.lum < 0.2, '深色主题背景应足够暗：' + dark.lum);
    await sleep(400);
    await load('#/classroom');
    assert.strictEqual(await evaluate(`document.documentElement.dataset.theme`), 'dark', '主题刷新后保持');
    await evaluate(`document.querySelector('.cr-bar [data-value=dashboard]').click(); true`); await sleep(300);
    await shot('07-classroom-dark');
    await evaluate(`document.getElementById('btn-theme').click(); true`); await sleep(200);
    assert.strictEqual(await evaluate(`document.documentElement.dataset.theme`), 'auto');
    await evaluate(`document.getElementById('btn-projection').click(); true`); await sleep(300);
    const proj = await evaluate(`({ fs: parseFloat(getComputedStyle(document.documentElement).fontSize), pressed: document.getElementById('btn-projection').getAttribute('aria-pressed'), ...__efTest.overflow() })`);
    assert.ok(proj.fs >= 16 * 1.2, '投屏模式应放大根字号：' + proj.fs);
    assert.strictEqual(proj.pressed, 'true');
    assert.ok(proj.sw <= proj.vw, '投屏模式桌面端不应横向溢出：' + JSON.stringify(proj));
    await shot('08-classroom-projection');
    await viewport(390, 844, true);
    const projMobile = await evaluate(`__efTest.overflow()`);
    assert.ok(projMobile.sw <= projMobile.vw, '投屏模式手机端不应横向溢出：' + JSON.stringify(projMobile));
    await viewport(1440, 1000);
    await evaluate(`document.getElementById('btn-projection').click(); true`); await sleep(200);
    assert.strictEqual(await evaluate(`document.documentElement.dataset.projection`), 'off');
    pass('深色主题与投屏大字模式', { dark, projection: proj, projection_mobile: projMobile });

    // 8. 手机 390px：六个页面都不横向溢出（含原课堂版手机布局）
    await evaluate(`document.querySelector('.cr-bar [data-value=wizard]').click(); true`); await sleep(300);
    await viewport(390, 844, true);
    const mobile = {};
    for (const tab of ['classroom', 'personal', 'regional', 'cases', 'params', 'about']) { await go(tab); mobile[tab] = await evaluate(`__efTest.overflow()`); assert.ok(mobile[tab].sw <= mobile[tab].vw, tab + ' 手机端不应横向溢出：' + JSON.stringify(mobile[tab])); }
    await go('personal');
    const jump = await evaluate(`(() => { const b = document.querySelector('#tab-personal [data-role=jump-result]'); const shown = b.offsetParent !== null; b.click(); return { shown, focus: document.activeElement && document.activeElement.id }; })()`);
    assert.deepStrictEqual(jump, { shown: true, focus: 'personal-result' }, '窄屏“查看结果”应跳到结果区并移交焦点');
    mobile.jump = jump;
    await go('classroom');
    await evaluate(`window.scrollTo(0, 0); true`);
    const heroLayout = await evaluate(`(() => { const hero = document.querySelector('.hero'), h = hero.querySelector('h2'); return { heroW: hero.getBoundingClientRect().width, titleW: h.getBoundingClientRect().width, cols: getComputedStyle(hero).gridTemplateColumns.split(' ').length, art: getComputedStyle(hero.querySelector('.hero-art')).display }; })()`);
    assert.ok(heroLayout.cols === 1 && heroLayout.art === 'none' && heroLayout.titleW > heroLayout.heroW * 0.6, '手机端开场标题应占满单列，不应被挤成竖排：' + JSON.stringify(heroLayout));
    mobile.hero = heroLayout;
    await shot('00-classroom-mobile');
    await evaluate(`__efTest.role('wizard-start').click(); true`); await sleep(300);
    await shot('00d-classroom-mobile-step');
    await viewport(1440, 1000);
    await go('personal');
    assert.strictEqual(await evaluate(`document.querySelector('#tab-personal [data-role=jump-result]').offsetParent`), null, '宽屏结果与表单并排，不显示“查看结果”');
    await go('classroom');
    pass('手机 390px：六个页面无横向溢出', mobile);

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
    const restoredPhysical = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{input:i,result:r}}) => [i.food.answers.fish,i.builtUsers,i.paper_kg,r.by_land.built.direct_gha,r.activity.records.find(x => x.id === 'paper_kg').gha])`);
    assert.deepStrictEqual(restoredPhysical, [0, 6, 0, independent.built, 0]);
    const physicalPrint = await evaluate(`window.print = () => {}; document.getElementById('btn-print').click(); __efTest.text('#print-area')`);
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
    const invalidPersonalDay = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ period: data.result.presentation.period, householdSize: data.input.householdSize, total: data.result.total_gha }))`);
    assert.deepStrictEqual(invalidPersonalDay, { period: 'day', householdSize: 2.52, total: pTotal });
    const invalidPersonalPrint = await evaluate(`(() => { const r = window.EF.app.results().personal.result; window.print = () => {}; document.getElementById('btn-print').click(); return { text: __efTest.text('#print-area'), expected: (r.total_gha / 365).toFixed(8) }; })()`);
    assert.ok(invalidPersonalPrint.text.includes(invalidPersonalPrint.expected) && invalidPersonalPrint.text.includes('展示周期：年平均日'));
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    await evaluate(`__efTest.set('共同居住人数', '2.52'); true`); await sleep(250);
    await evaluate(`__efTest.set('畜肉（猪牛羊）食用频率', 1.8); true`); await sleep(200);
    const pHigh = await evaluate(`__efTest.kpi('#personal-result')`);
    assert.ok(pHigh > pTotal, '提高肉类消费应提高足迹');
    await evaluate(`__efTest.choose('家庭用电口径', 'actual'); true`); await sleep(200);
    const emptyMeter = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{result:r}}) => [r.by_module.housing.electricity_kWh, r.missing.includes('electricity'), r.by_module.housing.assumed_fuels.length, r.planets, r.overshoot_day_of_year, r.total_gha, r.direct.gha, r.allocation.applied_gha, r.pressure.pressure_ratio])`);
    assert.deepStrictEqual(emptyMeter, [null, true, 3, null, null, null, null, null, null]);
    const missingMeterPrint = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return document.querySelector('#print-area .kpi-v').textContent; })()`);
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
    const quickWithHiddenFoodError = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ mode: data.input.food.mode, area: data.input.area }))`);
    assert.deepStrictEqual(quickWithHiddenFoodError, { mode: 'quick', area: 'rural' });
    await evaluate(`__efTest.choose('食物数据来源', 'detailed'); true`); await sleep(200);
    assert.strictEqual(await evaluate(`document.querySelector('#personal-form tr[data-product="粮食（原粮）"] .field').classList.contains('has-error')`), true);
    await evaluate(`(() => { const input = document.querySelector('#personal-form tr[data-product="粮食（原粮）"] input'); input.value = '100'; input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('blur')); })(); true`); await sleep(250);
    await evaluate(`__efTest.set('共同居住人数', '-1'); __efTest.set('管道天然气', 50); true`); await sleep(250);
    await evaluate(`__efTest.click('恢复默认输入'); true`); await sleep(300);
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(350);
    const personalUndo = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ householdSize: data.input.householdSize, gas: data.input.housing.naturalGas_m3, electricity: data.input.housing.electricity_kWh, mode: data.input.food.mode, area: data.input.area }))`);
    assert.deepStrictEqual(personalUndo, { householdSize: 2.52, gas: null, electricity: 6000, mode: 'detailed', area: 'rural' });
    const pExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then((d) => ({ name: d.name, kind: d.data.kind, version: d.data.paramsVersion, hasInput: !!d.data.input, hasParams: Array.isArray(d.data.result.params), missing: d.data.result.missing }))`);
    assert.deepStrictEqual(pExport, { name: 'ecological-footprint-personal.json', kind: 'personal', version: PARAMS_VERSION, hasInput: true, hasParams: true, missing: ['食物碳系数：sugar'] });
    const printed = await evaluate(`window.__printed = 0; window.print = () => { window.__printed += 1; }; document.getElementById('btn-print').click(); ({ printed: window.__printed, length: document.getElementById('print-area').innerText.length })`);
    assert.strictEqual(printed.printed, 1);
    assert.ok(printed.length > 100);
    const legacyPrint = await evaluate(`(() => { const old = JSON.parse(JSON.stringify(window.EF.app.results().personal.result)); delete old.presentation; window.print = () => {}; const printer = window.EF.printService.create({ P: window.EF.params, C: window.EF.calc, Cases: window.EF.cases, Classroom: window.EF.classroom, U: window.EF.ui, Scale: window.EF.core.scale }); printer.print({ kind: 'personal', entry: { result: old, input: {} }, appVersion: '${APP_VERSION}' }); return __efTest.text('#print-area'); })()`);
    assert.ok(legacyPrint.includes('gha/人·年') && !legacyPrint.includes('展示周期：年平均日'), '无 presentation 的旧快照应按年度打印');

    for (const set of ['legacy-1990s', 'fao-2024']) {
      await evaluate(`__efTest.set('世界单产集', '${set}', '#personal-form'); true`);
      const sugar = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{result:r}}) => [r.yieldSet, r.params.find(p => p.id === 'yield.' + r.yieldSet + '.sugar').value, r.by_module.food.items.find(i => i.product === 'sugar').yield])`);
      assert.strictEqual(sugar[0], set);
      assert.strictEqual(sugar[1], sugar[2]);
    }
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
    const personalDayExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ period: data.result.presentation.period, total: data.result.total_gha }))`);
    assert.strictEqual(personalDayExport.period, 'day'); assert.strictEqual(personalDayExport.total, sixPersonal.total);
    const personalDayPrint = await evaluate(`(() => { const r = window.EF.app.results().personal.result; window.print = () => {}; document.getElementById('btn-print').click(); return { text: __efTest.text('#print-area'), expected: (r.total_gha / 365).toFixed(8) }; })()`);
    assert.ok(personalDayPrint.text.includes(personalDayPrint.expected) && personalDayPrint.text.includes('gha/人·日') && personalDayPrint.text.includes('年平均日'), '个人打印应使用同一日值快照');
    const personalDetailDay = await evaluate(`(() => { document.querySelectorAll('#personal-result details').forEach((d) => { d.open = true; }); const r = window.EF.app.results().personal.result; return { text: document.getElementById('personal-result').textContent, food: (r.by_module.food.items[0].gha / 365).toFixed(8), transport: (r.by_module.transport.items[0].co2_t / 365).toFixed(8) }; })()`);
    assert.ok(personalDetailDay.text.includes(personalDetailDay.food) && personalDetailDay.text.includes(personalDetailDay.transport) && personalDetailDay.text.includes('tCO₂/日') && personalDetailDay.text.includes('年活动量'));
   await shot('10-personal-six-lands-day');
    await evaluate(`[...document.querySelectorAll('#tab-personal button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    pass('个人完整六类、年平均日与压力快照', { lands: sixPersonal.lands.length, total: sixPersonal.total, day_period: personalDay.period });

    // 10. 区域（原第 7—8 条路径）+ 预置撤销
    await go('regional');
    const blank = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{result:r}}) => [r.bc.gha, r.deficit_per_capita_deducted, r.coverage.missing.includes('areas.forest')])`);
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
    assert.ok((await evaluate(`__efTest.text('#regional-result')`)).includes('缺少渔场/内陆水域面积'));
    const landPrint = await evaluate(`(() => { document.getElementById('btn-print').click(); return document.getElementById('print-area').innerText; })()`);
    assert.ok(landPrint.includes('已知地类小计') && landPrint.includes('暂不计算总承载力和赤字'));
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(150);
    const landDay = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; document.getElementById('btn-print').click(); return { page: __efTest.text('#regional-result'), print: __efTest.text('#print-area'), expected: (r.bc.known_gha / 365).toFixed(8) }; })()`);
    assert.ok(landDay.page.includes(landDay.expected) && landDay.page.includes('gha/日'), '页面已知小计应转换为日值');
    assert.ok(landDay.print.includes(landDay.expected) && landDay.print.includes('gha/日'), '打印已知小计应使用同一日值');
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年度').click(); true`); await sleep(100);
    await evaluate(`__efTest.set('水域（渔场/内陆水域）', '0'); true`); await sleep(300);
    const supplied = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{result:r}}) => [r.bc.per_capita, r.bc.missing, r.deficit_per_capita_deducted, r.ef_production.missing])`);
    assert.deepStrictEqual(supplied, [1.6386, [], null, ['electricity', 'bio']]);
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
    assert.ok(rText.includes('未提供调入调出数据'));
    assert.ok(rText.includes('敏感性分析'));
    assert.ok(rText.includes('原煤、洗精煤、焦炭同时列入'));
    await evaluate(`__efTest.click('撤销', '.toast:last-of-type'); true`); await sleep(400);
    assert.strictEqual(await evaluate(`__efTest.field('区域名称').value`), '', '撤销预置后恢复原输入');
    await evaluate(`__efTest.click('载入三明 2020 转录数据'); true`); await sleep(500);
    await shot('03-regional-production');
    pass('区域生产口径（三明 2020 预置）与撤销', { has_sensitivity: true, has_duplicate_warning: true, undo: true });
    await evaluate(`document.querySelector('#regional-form [data-section=trade]').open = true; __efTest.click('添加调入行'); true`); await sleep(200);
    const blankTrade = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data: { result: r } }) => ({ consumption: r.ef_consumption, missing: r.coverage.missing.filter((k) => k.startsWith('bioImports.')), econ: r.economic.consumption.missing, six: r.six_classes.records.filter((row) => row.side === 'bioImports').map((row) => row.status), text: __efTest.text('#regional-result') }))`);
    assert.deepStrictEqual([blankTrade.consumption, blankTrade.missing, blankTrade.six], [null, ['bioImports.grain'], ['missing']], '数量留空的调入行应进入缺项并暂停消费口径');
    assert.ok(blankTrade.econ.includes('ef') && blankTrade.text.includes('消费口径暂不可用') && blankTrade.text.includes('调入粮食（原粮）数量未填') && blankTrade.text.includes('调入调出有未填数量的行') && blankTrade.text.includes('消费口径足迹缺项，暂不可用'), '留空调入行应阻断消费口径强度并给出提示');
    await evaluate(`__efTest.set('数量（kg 或 m³）', 0, '#regional-form [data-list=imports]'); true`); await sleep(300);
    const zeroTrade = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({data:{result:r}}) => r.ef_consumption?.gha === r.ef_production.gha)`);
    assert.ok(zeroTrade, '显式填 0 应保留消费口径');
    await evaluate(`__efTest.set('数量（kg 或 m³）', 100000000, '#regional-form [data-list=imports]'); true`); await sleep(300);
    rText = await evaluate(`__efTest.text('#regional-result')`);
    assert.ok(rText.includes('消费口径（只调整生物资源）'));
    assert.ok(rText.includes('只调整了生物资源项'));
    pass('区域消费口径与调入调出', { consumption_visible: true });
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
    const protectedDay = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ period: data.result.presentation.period, population: data.input.population, electricity: data.input.energy.electricity_kWh, annual: data.result.ef_production.per_capita }))`);
    assert.strictEqual(protectedDay.period, 'day'); assert.strictEqual(protectedDay.population, 100000); assert.strictEqual(protectedDay.electricity, 10000);
    const protectedPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; document.getElementById('btn-print').click(); return { text: __efTest.text('#print-area'), expected: (r.ef_production.per_capita / 365).toFixed(8) }; })()`);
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
    const regionalDetailDay = await evaluate(`(() => { document.querySelectorAll('#regional-result details').forEach((d) => { d.open = true; }); const r = window.EF.app.results().regional.result; return { period: r.presentation.period, deficit: r.deficit_per_capita_deducted, kpis: __efTest.kpis('#regional-result'), text: document.getElementById('regional-result').textContent, expected: [(r.ef_production.per_capita / 365).toFixed(8), (r.bc.per_capita / 365).toFixed(8), (r.bc.per_capita_deducted / 365).toFixed(8), (r.carbon.co2_t / 365).toFixed(8), (r.carbon.gha_low / 365).toFixed(8), (r.carbon.gha_high / 365).toFixed(8), (r.energy_detail.byFuel[0].co2_t / 365).toFixed(8), (r.bio_items[0].gha / 365).toFixed(8)], k: r.carbon.K.toFixed(4) }; })()`);
    assert.strictEqual(regionalDetailDay.period, 'day'); assert.strictEqual(regionalDetailDay.deficit, null); assert.strictEqual(regionalDetailDay.kpis['人均赤字（扣 12%）'], '—');
    for (const expected of regionalDetailDay.expected) assert.ok(regionalDetailDay.text.includes(expected), '区域日值明细缺少 ' + expected);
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
    const countryExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ scale: data.result.scale, period: data.result.presentation.period, annual: data.result.ef_consumption.per_capita }))`);
    assert.deepStrictEqual(countryExport, { scale: 'country', period: 'day', annual: countryDay.annual });
    const countryEconDay = await evaluate(`(() => { const r = window.EF.app.results().regional.result, d = window.EF.core.scale.present(r, 'day').display.economic.consumption; return { gdpDay: d.inputs.gdp_亿元, efDay: d.inputs.ef_gha, ratioDay: d.metrics.footprintIntensity.value, ratio: r.economic.consumption.metrics.footprintIntensity.value, gdp: r.economic.consumption.inputs.gdp_亿元, ef: r.economic.consumption.inputs.ef_gha, inputs: document.querySelector('#regional-result [data-econ-inputs=consumption]').textContent, text: __efTest.text('#regional-result') }; })()`);
    assert.strictEqual(countryEconDay.gdp, 1294272, '年度 canonical GDP 不应被日值覆盖'); assert.ok(Math.abs(countryEconDay.gdpDay - countryEconDay.gdp / 365) < 1e-9 && Math.abs(countryEconDay.efDay - countryEconDay.ef / 365) < 1e-6);
    assert.strictEqual(countryEconDay.ratioDay, countryEconDay.ratio, '日值视图比率不变');
    assert.ok(countryEconDay.inputs.includes((countryEconDay.gdp / 365).toFixed(2) + ' 亿元/日') && countryEconDay.inputs.includes((countryEconDay.ef / 365).toFixed(2) + ' gha/日') && !countryEconDay.inputs.includes((countryEconDay.gdp / 365 / 365).toFixed(2)), '日值输入流量只换算一次：' + countryEconDay.inputs);
    assert.ok(countryEconDay.text.includes(countryEconDay.ratio.toFixed(4)));
    const countryEconExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ period: data.result.presentation.period, gdp: data.result.economic.consumption.inputs.gdp_亿元, intensity: data.result.economic.consumption.metrics.footprintIntensity.value, production: data.result.economic.production.metrics.deficitIntensity.value, releaseId: data.result.economic.consumption.gdpReleaseId }))`);
    assert.deepStrictEqual(countryEconExport, { period: 'day', gdp: 1294272, intensity: countryEcon.econ.consumption.metrics.footprintIntensity.value, production: countryEcon.econ.production.metrics.deficitIntensity.value, releaseId: 'nbs-gdp-2023-revised-20241227' });
    const countryPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result, d = window.EF.core.scale.present(r, 'day').display.economic.consumption; window.print = () => {}; document.getElementById('btn-print').click(); return { text: __efTest.text('#print-area'), expected: (r.ef_consumption.per_capita / 365).toFixed(8), gdp: d.inputs.gdp_亿元.toFixed(8), intensity: d.metrics.footprintIntensity.value.toFixed(8), deficit: d.metrics.deficitIntensity.value.toFixed(8), output: d.metrics.economicOutputPerGha.value.toFixed(4), source: r.economic.consumption.sources.gdp.title, cutoff: r.economic.consumption.dataCutoffAt }; })()`);
    assert.ok(countryPrint.text.includes('区域：中国') && countryPrint.text.includes(countryPrint.expected) && countryPrint.text.includes('消费足迹') && countryPrint.text.includes('不适用'), '国家打印应包含消费日值和碳供给不适用');
    assert.ok(countryPrint.text.includes('经济协同（强度与差额）') && countryPrint.text.includes(countryPrint.gdp) && countryPrint.text.includes(countryPrint.intensity) && countryPrint.text.includes(countryPrint.deficit) && countryPrint.text.includes(countryPrint.output) && countryPrint.text.includes(countryPrint.source) && countryPrint.text.includes('截止日 ' + countryPrint.cutoff), '国家打印应包含经济日值、三个比率、来源和截止日');
    await go('personal');
    const syncedPersonal = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ selected: __efTest.chosen('时间尺度'), period: data.result.presentation.period }))`);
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
    const decExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ scale: data.result.scale, decoupling: data.result.economic.decoupling }))`);
    assert.strictEqual(decExport.scale, 'country'); assert.deepStrictEqual(decExport.decoupling, decCore, '导出 regional 快照应包含 decoupling 对象');
    const decPrint = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return __efTest.text('#print-area'); })()`);
    assert.ok(decPrint.includes('时间序列脱钩（2018–2022，方向方案）') && decPrint.includes('2021→2022') && decPrint.includes('绝对脱钩') && decPrint.includes('2022→2023'), '打印应包含脱钩期间、分类与 2023 缺口');
    await evaluate(`document.querySelector('#regional-result .decoupling-card').scrollIntoView({ block: 'start' }); true`);
    await shot('15-country-decoupling');
    await viewport(390, 844, true);
    const decMobile = {};
    for (const scheme of ['directional', 'tapio-2005']) {
      await evaluate(`__efTest.choose('分类方案', '${scheme}', '#regional-result'); document.querySelectorAll('#regional-result .decoupling-card details').forEach((d) => { d.open = true; }); true`); await sleep(200);
      decMobile[scheme] = await evaluate(`(() => { const card = document.querySelector('#regional-result .decoupling-card'); card.scrollIntoView({ block: 'start' }); const vw = window.innerWidth, wide = [...card.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length, scrollers = [...card.querySelectorAll('.table-wrap')].filter((n) => n.scrollWidth > n.clientWidth + 1).length; return { ...__efTest.overflow(), wide, scrollers, cardFits: card.scrollWidth <= card.clientWidth + 1 }; })()`);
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
    const exportedScenario = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ input: data.input.scenario, run: data.result.economic.scenario }))`);
    assert.deepStrictEqual(exportedScenario, { input: applied.assumptions, run: applied.applied });
    const printScenario = await evaluate(`document.getElementById('btn-print').click(); __efTest.text('#print-area')`);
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
    const cityEconInput = { gdpValue_亿元: 2702.19, priceMode: 'current', baseYear: null, releaseStage: 'initial', releaseId: 'browser-check-sm-2020', publishedAt: '2021-03-30', sourceTitle: '浏览器检查用城市 GDP 来源（测试数据）', sourceUrl: 'https://example.org/sanming-2020-gdp' };
    await evaluate(`__efTest.set('GDP', '2702.19'); __efTest.set('发布阶段', 'initial'); __efTest.set('发布版本号', 'browser-check-sm-2020'); __efTest.set('发布日期', '2021-03-30'); __efTest.set('来源标题', '浏览器检查用城市 GDP 来源（测试数据）'); __efTest.set('来源 URL', 'https://example.org/sanming-2020-gdp'); true`); await sleep(500);
    const cityEconRead = `(() => { const r = window.EF.app.results().regional.result; return { production: r.economic.production, consumption: r.economic.consumption, ef: r.ef_production.gha, bc: r.bc.gha, saved: window.EF.app.store.get('regional').economic, input: window.EF.app.results().regional.input.economic, text: __efTest.text('#regional-result'), fields: ['GDP', '发布阶段', '发布版本号', '发布日期', '来源标题', '来源 URL'].map((label) => __efTest.field(label).value), price: __efTest.chosen('价格口径') }; })()`;
    const cityEcon = await evaluate(cityEconRead), cityGdp10k = 2702.19 * 10000;
    assert.deepStrictEqual(cityEcon.saved, cityEconInput); assert.deepStrictEqual(cityEcon.input, cityEconInput);
    assert.deepStrictEqual(cityEcon.production.missing, [], JSON.stringify(cityEcon.production.missing));
    assert.ok(Math.abs(cityEcon.production.metrics.footprintIntensity.value - cityEcon.ef / cityGdp10k) < 1e-12 && Math.abs(cityEcon.production.metrics.deficitIntensity.value - (cityEcon.ef - cityEcon.bc) / cityGdp10k) < 1e-12 && Math.abs(cityEcon.production.metrics.economicOutputPerGha.value - cityGdp10k / cityEcon.ef) < 1e-9);
    assert.ok(cityEcon.consumption.missing.includes('ef_consumption') && cityEcon.consumption.metrics.footprintIntensity.value === null, '消费口径不可用时不得回退生产口径');
    assert.ok(cityEcon.text.includes(cityEcon.production.metrics.footprintIntensity.value.toFixed(4)) && cityEcon.text.includes(cityEcon.production.metrics.economicOutputPerGha.value.toFixed(4)) && cityEcon.text.includes('用户提供，未经本项目独立复核') && cityEcon.text.includes('初步核算 · browser-check-sm-2020') && cityEcon.text.includes('2021-03-30') && cityEcon.text.includes('生产压力与区域供给差额强度') && cityEcon.text.includes('未经本项目独立官方复核'));
    assert.ok(!cityEcon.text.includes('经济缺项（未用 0 或旧值填充）'));
    const cityPrint = await evaluate(`(() => { const r = window.EF.app.results().regional.result; window.print = () => {}; document.getElementById('btn-print').click(); return { text: __efTest.text('#print-area'), source: r.economic.production.sources.gdp.title, cutoff: '截止日 不适用（用户提供数据）' }; })()`);
    assert.ok(cityPrint.text.includes('经济协同（强度与差额）') && cityPrint.text.includes(cityPrint.source) && cityPrint.text.includes(cityPrint.cutoff), '城市打印应显示经济来源与不适用截止日');
    await evaluate(`document.querySelector('#regional-result .econ-card').scrollIntoView({ block: 'start' }); true`);
    await shot('12-city-economic');
    await load('#/regional');
    const cityEconReload = await evaluate(cityEconRead);
    assert.deepStrictEqual(cityEconReload.fields, ['2702.19', 'initial', 'browser-check-sm-2020', '2021-03-30', '浏览器检查用城市 GDP 来源（测试数据）', 'https://example.org/sanming-2020-gdp'], '刷新后应恢复经济字段');
    assert.strictEqual(cityEconReload.price, 'current'); assert.deepStrictEqual(cityEconReload.saved, cityEconInput);
    assert.strictEqual(cityEconReload.production.metrics.footprintIntensity.value, cityEcon.production.metrics.footprintIntensity.value, '刷新后经济强度应一致');
    // 实测日切换空间尺度不会更新年度缓存。退出时须恢复所选尺度，保留无效草稿和最近有效输入。
    await evaluate(`__efTest.choose('时间尺度', 'year'); __efTest.set('GDP', '-5'); true`);
    const scaleTransitions = [];
    for (const [scale, period] of [['person', 'year'], ['city', 'year'], ['person', 'day'], ['city', 'day']]) {
      const actual = await evaluate(`(async () => {
        __efTest.choose('时间尺度', 'observed'); __efTest.choose('空间尺度', '${scale}'); __efTest.choose('时间尺度', '${period}');
        const entry = EF.app.results().regional;
        const { data } = await __efTest.download(() => document.getElementById('btn-export').click());
        window.print = () => {}; document.getElementById('btn-print').click();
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
    const cityEconExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ period: data.result.presentation.period, input: data.input.economic, intensity: data.result.economic.production.metrics.footprintIntensity.value, gdp: data.result.economic.production.inputs.gdp_亿元 }))`);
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
    assert.deepStrictEqual(cityEconCleared, { saved: { gdpValue_亿元: null, priceMode: 'current', baseYear: null, releaseStage: '', releaseId: '', publishedAt: '', sourceTitle: '', sourceUrl: '' }, gdp: '', resultGdp: null }, '清空不应沿用旧 GDP');
    pass('城市经济数据：缺项、无效输入保护、有效 GDP 来源计算、刷新保存、日值与导出、键盘与 390px', { intensity: cityEcon.production.metrics.footprintIntensity.value, deficit_intensity: cityEcon.production.metrics.deficitIntensity.value, mobile: econMobile, keyboard: econKeys });

    // 10d. T04 区域六类与跨尺度对照：缺个人入口、同城两份个人答案、同一快照导出打印、无效输入、刷新恢复、旧存档、键盘与 390px
    await load('#/regional', { clear: true });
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
    const t04Export = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ kind: data.kind, keys: Object.keys(data), cmp: data.result.comparison, input: data.input, six: data.result.six_classes.rows.length, options: data.result.options }))`);
    assert.strictEqual(t04Export.kind, 'regional'); assert.strictEqual(t04Export.keys.length, 8); assert.deepStrictEqual(t04Export.cmp, t04B.cmp, '导出应使用同一 regional 快照'); assert.deepStrictEqual(t04Export.input, t04B.input); assert.strictEqual(t04Export.six, 6);
    assert.strictEqual(t04Export.cmp.columns.person.snapshot.options.oceanMode, 'anthro', '区域导出应包含本人参数选择');
    assert.strictEqual(await evaluate(`(() => { const snap = window.EF.app.results().regional.result.comparison.columns.person.snapshot; return window.EF.calc.personalFootprint(snap.input, snap.options).total_gha; })()`), t04Export.cmp.columns.person.per_capita, '用导出的本人输入与参数复算应得到本人列'); assert.deepStrictEqual(t04Export.options, { eqfSet: 'legacy-1999', yfSet: 'italy-1999', yieldSet: 'legacy-1990s', oceanMode: 'account' }, '区域导出应包含城市参数选择');
    const t04Print = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return __efTest.text('#print-area'); })()`);
    assert.ok(t04Print.includes('跨尺度对照') && t04Print.includes(t04PersonB.total.toFixed(4)) && t04Print.includes(t04B.cmp.columns.city.per_capita.toFixed(4)) && t04Print.includes('全市总量与城市人均') && t04Print.includes('六类需求与五类供给') && t04Print.includes('不适用') && t04Print.includes('个人研究版最近有效快照 #' + t04B.cmp.columns.person.snapshot.sequence) && t04Print.includes('参数选择') && t04Print.includes('人为排放口径'), '打印应读取同一快照的对照、总量、六类与参数选择');
    await evaluate(`__efTest.set('人口', '-1'); true`); await sleep(350);
    await go('personal'); await evaluate(`__efTest.set('公交', 'abc'); true`); await sleep(300);
    assert.ok((await evaluate(`__efTest.text('#personal-result')`)).includes('结果未更新'));
    await go('regional');
    const t04Invalid = await evaluate(t04Read);
    assert.strictEqual(t04Invalid.cmp.columns.person.per_capita, t04PersonB.total, '个人无效草稿不进入对照'); assert.deepStrictEqual(t04Invalid.cmp.columns.city, t04B.cmp.columns.city, '城市无效输入不进入对照');
    assert.ok(t04Invalid.text.includes('结果未更新') && (await evaluate(`__efTest.fieldNode('人口').classList.contains('has-error')`)));
    await evaluate(`__efTest.set('人口', 2486450); true`); await sleep(400);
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
    const t04LegacyStore = { schema: 1, savedAt: '2026-01-01T00:00:00.000Z', prefs: { tab: 'regional', regionalScale: 'person', period: 'year' }, personal: { householdSize: 2, answers: { meat: 1.5, animal: 1, plant: 1 }, quick: { electricity: 1, goods: 1 }, transport: { car_l_per100km: 7.5 } }, regional: { name: '旧存档市', year: 2019, population: 50000, popType: '年末常住人口', bio: [{ product: 'grain', amount: 1000 }, { product: 'unknown', amount: 5 }], imports: [], exports: [], fuels: { rawcoal: 10 }, electricity_kWh: 0, gridFactor: 0.5306, boundary: 'terminal', builtUp_ha: 10, areas: { crop: 10, forest: 10, grazing: 0, fishing: 0, built: 10 }, opts: { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' }, legacyOnly: true } };
    await evaluate(`localStorage.setItem('ef-calculator/v1', ${JSON.stringify(JSON.stringify(t04LegacyStore))}); true`);
    await load('#/regional');
    const t04Legacy = await evaluate(`(() => { const entry = window.EF.app.results().regional; return { chosen: __efTest.chosen('空间尺度'), label: __efTest.fieldNode('空间尺度').querySelector('[role=radio][aria-checked=true]').textContent.trim(), name: entry.result.name, missing: entry.result.ef_production.missing, person: entry.result.comparison.columns.person.status, source: entry.result.comparison.columns.person.snapshot && entry.result.comparison.columns.person.snapshot.source, rows: entry.input.bio.length, text: __efTest.text('#regional-result') }; })()`);
    assert.deepStrictEqual([t04Legacy.chosen, t04Legacy.label, t04Legacy.name, t04Legacy.rows], ['person', '城市人均', '旧存档市', 1], '旧存档应保留尺度偏好并过滤未知产品');
    assert.deepStrictEqual(t04Legacy.missing, ['bio.forest', 'bio.grazing', 'bio.fishing']); assert.ok(t04Legacy.text.includes('林地产品（没有数据行）') && t04Legacy.text.includes('确无产量请添加该类产品行并填 0'));
    assert.strictEqual(t04Legacy.source, 'saved-draft'); assert.ok(['complete', 'partial'].includes(t04Legacy.person));
    const t04LegacyPrint = await evaluate(`(() => { const old = JSON.parse(JSON.stringify(window.EF.app.results().regional.result)); delete old.comparison; delete old.six_classes; delete old.deficit_gha; delete old.bc.gha_deducted; delete old.ef_production.percapita_by_land; delete old.bc.percapita_by_land; window.print = () => {}; const printer = window.EF.printService.create({ P: window.EF.params, C: window.EF.calc, Cases: window.EF.cases, Classroom: window.EF.classroom, U: window.EF.ui, Scale: window.EF.core.scale }); printer.print({ kind: 'regional', entry: { result: old, input: {} }, appVersion: '${APP_VERSION}' }); return __efTest.text('#print-area'); })()`);
    assert.ok(t04LegacyPrint.includes('全市总量与城市人均') && !t04LegacyPrint.includes('跨尺度对照') && t04LegacyPrint.includes('林地产品（没有数据行）'), '旧快照打印不应报错或伪造对照');
    pass('区域六类录入、全市总量与城市人均、跨尺度对照（同城两份个人答案、同一快照导出打印、无效输入、刷新、旧存档、键盘与 390px）', { person_a: t04PersonA.total, person_b: t04PersonB.total, city_per_capita: t04B.cmp.columns.city.per_capita, country: t04B.cmp.columns.country.per_capita, city_country: t04B.cmp.differences[0].value, mobile: t04Mobile });

    // 10e. T08–T10 区域扩展：独立环境示例、产业缺证据、合成现金流回本/未回本/无效输入、同一快照导出打印、年平均日与实测日边界、键盘、390px、减少动态效果与旧存档
    await load('#/regional', { clear: true });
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
    const extExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then(({ data }) => ({ kind: data.kind, keys: Object.keys(data).length, ext: data.result.extensions, scale: data.result.scale }))`);
    assert.deepStrictEqual([extExport.kind, extExport.keys, extExport.scale], ['regional', 8, 'country']); assert.deepStrictEqual(extExport.ext, extInvalid.snap.ext, '导出使用同一区域快照');
    const extPrint = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return __efTest.text('#print-area'); })()`);
    for (const text of ['区域扩展（年度独立口径）', '深圳市 2023 年官方示例（不是当前地区或个人的值）', '104.50%', '97.8%', '产业归属：中国 2023（国家官方经济账户）', '第一产业', '待补', '不排名', '转型现金流（合成示例）', '期内未回本', '超出投资上限', '民生影响未核验', '2026–2027 年']) assert.ok(extPrint.includes(text), '打印缺少：' + text);
    await evaluate(`__efTest.click('恢复示例'); true`); await sleep(150);
    assert.strictEqual(await evaluate('__ext.status()'), 'pending');
    await evaluate('__ext.apply()'); await sleep(200);
    assert.deepStrictEqual(await evaluate('__ext.snap().ext.transition.evaluation'), recoveredEval, '恢复示例后可再次回本');
    await evaluate(`__efTest.click('清除现金流'); true`); await sleep(200);
    const extCleared = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return { status: __ext.snap().ext.transition.status, evaluation: __ext.snap().ext.transition.evaluation, state: __ext.status(), print: __efTest.text('#print-area') }; })()`);
    assert.deepStrictEqual([extCleared.status, extCleared.evaluation, extCleared.state], ['not-applied', null, 'idle']);
    assert.ok(extCleared.print.includes('尚未应用合成现金流示例') && !extCleared.print.includes('期末累计净收益') && !extCleared.print.includes('回收期'), '清除后打印只保留未应用状态');
    await evaluate('__ext.apply()'); await sleep(200);
    await evaluate(`[...document.querySelectorAll('#tab-regional button')].find((x) => x.textContent.trim() === '年平均日').click(); true`); await sleep(300);
    const extDay = await evaluate(`(() => { window.print = () => {}; document.getElementById('btn-print').click(); return { snap: __ext.snap(), card: __efTest.text('#regional-result .ext-card'), print: __efTest.text('#print-area') }; })()`);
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
    await evaluate(`__efTest.set('人口', 2486450); true`); await sleep(400);
    await viewport(390, 844, true);
    const extMobile = {};
    for (const panel of ['transition', 'sector', 'environmental']) {
      extMobile[panel] = await evaluate(`(() => { const card = __ext.root(); card.querySelector('[role=radio][data-value=${panel}]').click(); card.querySelectorAll('details').forEach((d) => { d.open = true; }); const vw = window.innerWidth, wide = [...card.querySelectorAll('*')].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && (b.right > vw + 1 || b.left < -1); }).length, scrollers = [...card.querySelectorAll('.table-wrap')].filter((n) => n.offsetParent && n.scrollWidth > n.clientWidth + 1).length; card.querySelector('[data-ext-panel=${panel}]').scrollIntoView({ block: 'start' }); return { ...__efTest.overflow(), wide, scrollers }; })()`);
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
    await evaluate(`localStorage.setItem('ef-calculator/v1', ${JSON.stringify(JSON.stringify(extLegacyStore))}); true`);
    await load('#/regional'); await evaluate(extTools);
    const extLegacy = await evaluate(`({ snap: __ext.snap(), stored: Object.keys(JSON.parse(localStorage.getItem('ef-calculator/v1'))), card: !!__ext.root() })`);
    assert.deepStrictEqual([extLegacy.snap.scale, extLegacy.snap.ext.sector.status, extLegacy.snap.ext.transition.status, extLegacy.card], ['person', 'missing-sectors', 'not-applied', true], '旧存档照常加载并附上未应用的扩展');
    assert.ok(extLegacy.stored.every((key) => ['schema', 'savedAt', 'prefs', 'classroom', 'personal', 'regional', 'observations'].includes(key)), '扩展不新增本地存档分区：' + extLegacy.stored);
    pass('T08–T10 区域扩展：深圳独立水与空气示例、产业缺证据待补、合成现金流回本/未回本/超上限/缺民生、无效输入保留快照、导出打印同源、年平均日与实测日边界、键盘、390px、减少动态效果与旧存档', { water: extCity.ext.environmental.water.ratio, air: extCity.ext.environmental.air.ratio, sectorShares: extCountry.snap.ext.sector.sectors.map((row) => row.valueAddedShare), recovered: recoveredEval.paybackYears, stressedNet: stressedEval.netBenefit, mobile: extMobile, reduced: extReduced });

    // 11. 算例（原第 9—10 条路径）
    await go('cases');
    let caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('三明市 2020 年') && caseText.includes('0.7138') && caseText.includes('已核对期刊原表') && caseText.includes('供给侧补乘均衡因子'));
    await evaluate(`document.querySelector('[data-case=fujian2006_2010]').click(); true`); await sleep(250);
    await evaluate(`__efTest.choose('年份', '2010'); true`); await sleep(250);
    caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('完整对调修正') && caseText.includes('4.18%'));
    assert.ok(['足迹分项和', '5.0102', '5.0103', '0.47695', '0.47696', '4.59049'].every(s => caseText.includes(s)));
    pass('福建算例逐步修正与五年序列', { has_cagr: true, has_full_fix: true });
    await shot('05-cases-fujian');
    await evaluate(`document.querySelector('[data-case=changting2000_2005]').click(); true`); await sleep(250);
    caseText = await evaluate(`__efTest.text('#tab-cases')`);
    assert.ok(caseText.includes('2005 年差 0.035') && caseText.includes('残差自由度为零'));
    await evaluate(`__efTest.choose('年份', '2005'); true`);
    assert.ok((await evaluate(`__efTest.text('#case-result')`)).includes('2005 年可利用承载力为 0.693'));
    await evaluate(`document.querySelector('[data-case=sanming2023_landbase]').click(); true`);
    const casePrint = await evaluate(`(() => { document.getElementById('btn-print').click(); return document.getElementById('print-area').innerText; })()`);
    assert.ok(casePrint.includes('已知地类承载力小计') && casePrint.includes('缺水域面积'));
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
    const lastExport = await evaluate(`__efTest.download(() => document.getElementById('btn-export').click()).then((d) => d.data.kind)`);
    assert.strictEqual(lastExport, 'case');
    pass('说明页导出最近一次计算结果', { kind: lastExport });

    async function checkObservedDays() {
      // 实测记录与年度草稿分开，打印和下载读取同一份已保存结果。
      await viewport(1440, 950, false);
      await load('#/personal', { clear: true });
      const observedTools = `window.__observed = {
        setDate(date) { const input = __efTest.field('实测日期'); __efTest.set('实测日期', date); input.dispatchEvent(new Event('change')); },
        save() { __efTest.click('保存并核算当日活动'); },
        async verify(kind) {
          const entry = EF.app.results()[kind];
          const data = (await __efTest.download(() => document.getElementById('btn-export').click())).data;
          window.print = () => {}; document.getElementById('btn-print').click();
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
        return !EF.app.results().personal && document.getElementById('btn-export').getAttribute('aria-disabled') === 'true' &&
          document.getElementById('btn-print').getAttribute('aria-disabled') === 'true';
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
    console.log(JSON.stringify({ status: report.status, checks: report.checks.map((c) => c.name), errors: report.errors, failure: report.failure, context: report.context && report.context.hash }, null, 2));
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
