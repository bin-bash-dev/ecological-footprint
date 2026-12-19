/* 生态足迹计算器 · 生态足迹示意图动画卡（footprint_diagram.js）：一张 SVG 动画，总量常显，先逐类高亮六类组成并标出你的六类数值，再把活动构成标到图上；只格式化 ClassroomResult，不参与计算 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null);
  else { root.EF = root.EF || {}; root.EF.footprintDiagram = factory(root); }
}(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  const SCOPE_NOTE = '完整生态足迹的六类组成示意，不是你的可核算足迹；图中区域大小只作示意，不代表比例。';
  const IMAGE = Object.freeze({ src: 'assets/ecological-footprint-diagram.webp', fallbackSrc: 'assets/ecological-footprint-diagram.png', width: 1536, height: 1024, alt: '生态足迹示意图：六类组成，面积不按比例。图中依次标注建设用地、碳足迹、林地、草地、耕地和渔业用地及其释义。' });
  const RESULT_SCOPE = '只含页面设置和固定默认值中能按公式复算的项目，不是完整生态足迹；图上的六类数值和活动构成是同一批贡献的两种分法，不能相加，也不能与六类地类的概念示意相加。';
  const SCALE_NOTE = '比例说明：图中六块区域的大小不按比例；六类数字标签大小固定，只写数值；只有活动构成卡里的短条长度按数值比例绘制。';
  const RESULT_LIVE = '随你的输入重新计算';
  const IDLE_NOTE = '点“播放动画”：先依次认识六类组成和你的各类数值，最后把你的活动构成标到图上。';
  const CALLOUT_NOTE = '只为便于对应，不表示归入某一地类。';
  const VIEW = Object.freeze({ width: 960, height: 640 });
  const BAR_W = 90;
  const HUD = Object.freeze([720, 480, 232, 152]);
  // 出场节奏（毫秒）：总量在第 1 幕开头出现，三项构成在最后一幕依次出现
  const HUD_START = 120, CALLOUT_START = 500, CALLOUT_GAP = 300, CARD_LAG = 250, COUNT_MS = 900;
  const RESULT_MS = CALLOUT_START + 2 * CALLOUT_GAP + CARD_LAG + COUNT_MS + 250;
  // 三项构成在 960×640 画面中的锚点：card [x, y, 宽, 高] 放在原图留白处且避开六个标签框，pin 指向画中对应物体，lead 是引线连到卡片的端点
  const CALLOUTS = Object.freeze({
    food: Object.freeze({ card: [555, 14, 114, 116], pin: [585, 292], lead: [612, 130], anchor: '农田' }),
    housing: Object.freeze({ card: [6, 208, 114, 116], pin: [274, 356], lead: [120, 266], anchor: '住宅楼' }),
    transport: Object.freeze({ card: [6, 576, 188, 58], pin: [214, 366], lead: [40, 576], anchor: '道路', wide: true })
  });
  // box：该类标签框在原图中的位置 [左, 上, 宽, 高]，单位是图宽或图高的百分比；tag：你的该类数值标签在 960×640 画面中的左上角，避开六个高亮框与三张构成卡
  const ITEMS = Object.freeze([
    { id: 'built', name: '建设用地', desc: '表示交通设施、住房、工业建筑物、水电库区等人类基础设施所占用的土地面积。', box: [2.9, 10.5, 23.6, 21.4], tag: [150, 219] },
    { id: 'carbon', name: '碳足迹', desc: '表示扣除海洋对碳的吸收量之后，吸收化石燃料排放的二氧化碳等所需的森林面积。', box: [30, 4.1, 26.9, 18.3], tag: [442, 158] },
    { id: 'forest', name: '林地', desc: '表示生产木材、纸浆、薪柴等林木产品所需的林地面积。', box: [70.3, 1.8, 25.6, 17.6], tag: [816, 139] },
    { id: 'grazing', name: '草地', desc: '表示生产肉、奶、毛、皮等畜牧产品所需的草地面积。', box: [71.5, 60, 25, 13.6], tag: [822, 343] },
    { id: 'crop', name: '耕地', desc: '表示用来种植人类消费的作物、油料、橡胶以及生产牲畜饲料等农产品所需的农田面积。', box: [49.6, 75.4, 24.4, 19.8], tag: [566, 444] },
    { id: 'fishing', name: '渔业用地', desc: '表示支持水产品生产所需的水域面积。', box: [20.8, 85.4, 24.6, 13.2], tag: [332, 505] }
  ].map((it) => Object.freeze({ ...it, box: Object.freeze(it.box), tag: Object.freeze(it.tag) })));
  const TAG = Object.freeze({ width: 104, height: 26 });
  const SCENES = Object.freeze([...ITEMS.map((it) => it.id), 'result']);
  const STEP_MS = 3000;
  // 简略版紧凑图：保留原图标签框的绿色标题（约占图高 HEAD 百分比），用卡片盖住下方释义，改写当前占比
  const COMPACT = Object.freeze({ head: 5.6, side: 0.3, bottom: 0.45 });
  const COMPACT_NOTE = '百分比为各类占你估算总足迹的比例；图中区域大小只作示意，不按比例。';
  const LAND_COLORS = Object.freeze({ built: '#8a6d4f', carbon: '#6b7a8f', forest: '#2f7d4f', grazing: '#9cbf5a', crop: '#c59b3c', fishing: '#4f8fc9' });
  const RING_PAD = [1, 1.6];
  const GLYPHS = { play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M9 5.5v13M15 5.5v13"/>' };
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const active = new Set();

  function illustrationImage(S) {
    const image = S('image', { href: IMAGE.src, 'data-role': 'fd-illustration', x: 0, y: 0, width: VIEW.width, height: VIEW.height, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
    image.addEventListener('error', () => {
      if (image.getAttribute('href') === IMAGE.src) image.setAttribute('href', IMAGE.fallbackSrc);
    }, { once: true });
    return image;
  }

  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const PLAIN_FORMAT = { fmt: (x, n) => (isNum(x) ? x.toFixed(n) : '—'), pct: (x, n) => (isNum(x) ? (x * 100).toFixed(n) + '%' : '—') };
  const clampPct = (x) => Math.max(0, Math.min(100, x));
  function ringBox(box) {
    const [l, t, w, h] = box, [px, py] = RING_PAD, x0 = clampPct(l - px), y0 = clampPct(t - py), x1 = clampPct(l + w + px), y1 = clampPct(t + h + py);
    const sx = VIEW.width / 100, sy = VIEW.height / 100;
    return { x: (x0 * sx).toFixed(1), y: (y0 * sy).toFixed(1), width: ((x1 - x0) * sx).toFixed(1), height: ((y1 - y0) * sy).toFixed(1) };
  }

  function landSummary(land, fmt) {
    const known = isNum(land.gha), pending = land.status === 'missing', reasons = (land.missing || []).map((m) => m.label + (m.reasonLabel || '待补')).join('、');
    const value = known ? fmt(land.gha, 3) : null;
    return {
      id: land.id, name: land.name, status: pending ? 'missing' : 'known', ghaValue: known ? land.gha : null,
      tag: pending ? (known ? `${value}+待补` : '待补') : `${value} gha`,
      text: pending ? (known ? `已知 ${value} gha，另有待补（${reasons}）` : `待补（${reasons}）`) : `${value} gha`
    };
  }

  /** result：classroom.js 的 ClassroomResult；浏览器中沿用 EF.ui 的 fmt/pct，Node 中用同样规则的纯函数。没有结果时返回 null */
  function summarize(result) {
    if (!result || !Array.isArray(result.modules)) return null;
    const { fmt, pct } = (root && root.EF && root.EF.ui) || PLAIN_FORMAT;
    const direct = fmt(result.direct_gha, 3), planets = fmt(result.planets, 2);
    const lands = result.six && Array.isArray(result.six.lands) ? result.six.lands.map((land) => landSummary(land, fmt)) : null;
    return {
      direct, planets, largest: result.largest ? result.largest.name : '—',
      headline: `可核算足迹 ${direct} gha/年 · ${planets} 个地球当量`,
      directValue: isNum(result.direct_gha) ? result.direct_gha : null,
      planetsValue: isNum(result.planets) ? result.planets : null,
      complete: result.six ? result.six.complete === true : null,
      modules: result.modules.map((m) => ({
        id: m.id, name: m.name, gha: fmt(m.gha, 3), share: pct(m.share, 1), ratio: isNum(m.share) ? Math.max(0, Math.min(1, m.share)) : 0,
        ghaValue: isNum(m.gha) ? m.gha : null, shareValue: isNum(m.share) ? m.share : null, pending: m.status === 'missing'
      })),
      lands
    };
  }

  /** 紧凑图的覆盖卡位置：原标签框去掉标题后的释义区域，单位与 box 相同（图宽或图高的百分比） */
  const compactBody = (box) => { const [l, t, w, h] = box; return [l + COMPACT.side, t + COMPACT.head, w - 2 * COMPACT.side, h - COMPACT.head - COMPACT.bottom]; };

  /** result：带 total_gha 与 by_land[地类].total_gha / share 的估算结果（如简略版个人结果）；只格式化，不重新计算占比。没有六类时返回 null */
  function compactSummary(result) {
    if (!result || !result.by_land || typeof result.by_land !== 'object') return null;
    const { fmt, pct } = (root && root.EF && root.EF.ui) || PLAIN_FORMAT;
    const lands = ITEMS.map((it) => {
      const row = result.by_land[it.id] || null, gha = row && isNum(row.total_gha) ? row.total_gha : null, share = row && isNum(row.share) ? row.share : null;
      return { id: it.id, name: it.name, ghaValue: gha, shareValue: share, gha: gha === null ? '—' : `${fmt(gha, 3)} gha`, share: pct(share, 1), ratio: share === null ? 0 : Math.max(0, Math.min(1, share)) };
    });
    return { total: fmt(result.total_gha, 3), totalValue: isNum(result.total_gha) ? result.total_gha : null, lands };
  }

  /** opts.result：当前 ClassroomResult，提供时把结果画进动画；opts.stepMs：播放时每类停留的毫秒数，默认 STEP_MS；opts.variant 为 'compact' 时改画静态紧凑图（需要 compactSummary 能读的结果） */
  function make(opts = {}) {
    const doc = root && root.document, U = root && root.EF && root.EF.ui;
    if (!doc || !U) throw new Error('footprintDiagram.make() 需要浏览器 DOM 和 EF.ui');
    if (opts.variant === 'compact') return makeCompact(doc, U, opts);
    if (opts.variant === 'supplyDemand') return makeSupplyDemand(doc, U, opts);
    const { el, icon } = U, stepMs = opts.stepMs > 0 ? opts.stepMs : STEP_MS, summary = summarize(opts.result);
    const scenes = summary ? SCENES : SCENES.slice(0, ITEMS.length);
    const glyph = (name) => { const s = el('span', { class: 'icon', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[name]}</svg>`; return s; };
    const S = (tag, attrs, kids) => {
      const n = doc.createElementNS(SVG_NS, tag);
      if (attrs) for (const k in attrs) {
        const v = attrs[k]; if (v == null || v === false) continue;
        if (k === 'text') n.textContent = v;
        else n.setAttribute(k, v === true ? '' : String(v));
      }
      const add = (c) => {
        if (c == null || c === false) return;
        if (Array.isArray(c)) c.forEach(add);
        else n.appendChild(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
      };
      add(kids);
      return n;
    };
    const hudCounters = [], calloutCounters = [];
    const counter = (group, attrs, finalText, value, decimals, suffix, delay) => {
      const node = S('tspan', attrs, finalText);
      if (isNum(value)) group.push({ node, value, decimals, suffix, delay, finalText });
      return node;
    };
    const moduleList = () => summary.modules.map((m) => (m.ghaValue === null ? `${m.name} 待补` : `${m.name} ${m.gha} gha（${m.share}）${m.pending ? '，另有待补' : ''}`)).join('；');
    const landOf = (id) => (summary && summary.lands ? summary.lands.find((l) => l.id === id) || null : null);
    const landList = () => (summary && summary.lands ? summary.lands.map((l) => `${l.name} ${l.text}`).join('；') : '');

    const titleId = U.nextId('fd-svg-title'), descId = U.nextId('fd-svg-desc'), shadowId = U.nextId('fd-shadow'), shadow = `url(#${shadowId})`, maskId = U.nextId('fd-spotlight');
    const landText = ITEMS.map((it) => `${it.name}：${it.desc}`).join('');
    const anchors = summary ? summary.modules.filter((m) => CALLOUTS[m.id]).map((m) => `${m.name}标在${CALLOUTS[m.id].anchor}旁`).join('，') : '';
    // 逐类讲解时压暗画面其余部分，只留当前标签框透亮
    const hole = S('rect', { class: 'fd-hole', rx: 14, fill: '#000', ...ringBox(ITEMS[0].box) });
    const rings = ITEMS.map((it, i) => S('g', { class: 'fd-ring', 'data-role': 'fd-ring-' + i, 'data-land': it.id, 'aria-hidden': 'true' }, [
      S('rect', { class: 'fd-ring-halo', rx: 14, ...ringBox(it.box) }), S('rect', { class: 'fd-ring-line', rx: 14, ...ringBox(it.box) })
    ]));
    // 数值标签大小固定，只写数值，不随数值缩放
    const tags = ITEMS.map((it) => {
      const land = landOf(it.id);
      if (!land) return null;
      const [x, y] = it.tag;
      return S('g', { class: 'fd-tag', 'data-role': 'fd-tag-' + it.id, 'data-land': it.id, 'data-status': land.status }, [
        S('rect', { x, y, width: TAG.width, height: TAG.height, rx: TAG.height / 2 }),
        S('text', { x: x + TAG.width / 2, y: y + 18, 'text-anchor': 'middle', 'font-size': 13.5, 'font-weight': 800, class: 'fd-num', text: land.tag })
      ]);
    });

    function resultLayer() {
      const callouts = summary.modules.map((m, i) => {
        const spot = CALLOUTS[m.id];
        if (!spot) return null;
        const [x, y, w, h] = spot.card, [px, py] = spot.pin, [lx, ly] = spot.lead;
        const delay = CALLOUT_START + i * CALLOUT_GAP, countDelay = delay + CARD_LAG;
        const share = (attrs) => counter(calloutCounters, { 'data-role': `fd-share-${m.id}`, 'font-weight': 800, ...attrs }, m.share, isNum(m.shareValue) ? m.shareValue * 100 : null, 1, '%', countDelay);
        const gha = (attrs) => counter(calloutCounters, { 'data-role': `fd-gha-${m.id}`, ...attrs }, `${m.gha} gha`, m.ghaValue, 3, ' gha', countDelay);
        const barX = spot.wide ? x + w - 12 - BAR_W : x + 12, barY = spot.wide ? y + 42 : y + 97, barH = spot.wide ? 8 : 9;
        const body = spot.wide ? [
          S('text', { x: x + w - 12, y: y + 30, 'text-anchor': 'end', class: 'fd-num', fill: '#1f3a2c' }, [share({ 'font-size': 24 })]),
          S('text', { x: x + 12, y: y + 50, class: 'fd-num', fill: '#4b5f54' }, [gha({ 'font-size': 14 })])
        ] : [
          S('text', { x: x + 12, y: y + 64, class: 'fd-num', fill: '#1f3a2c' }, [share({ 'font-size': m.share.length > 5 ? 24 : 28 })]),
          S('text', { x: x + 12, y: y + 87, class: 'fd-num', fill: '#4b5f54' }, [gha({ 'font-size': 15 })])
        ];
        return S('g', { class: `fd-callout fd-${m.id}`, 'data-role': `fd-module-${m.id}`, 'data-module': m.id, 'data-anchor': spot.anchor, style: `--fd-delay:${delay}ms` }, [
          S('g', { class: 'fd-leader', 'aria-hidden': 'true' }, [
            S('path', { class: 'fd-leader-halo', d: `M${px} ${py}L${lx} ${ly}`, pathLength: 1 }),
            S('path', { class: 'fd-leader-line', d: `M${px} ${py}L${lx} ${ly}`, pathLength: 1 })
          ]),
          S('g', { class: 'fd-pin', transform: `translate(${px} ${py})` }, [S('circle', { class: 'fd-pulse', r: 9 }), S('circle', { class: 'fd-pin-dot', r: 7 })]),
          S('g', { class: 'fd-card' }, [
            S('rect', { class: 'fd-card-bg', x, y, width: w, height: h, rx: 10, filter: shadow }),
            S('circle', { class: 'fd-dot', cx: x + 14, cy: y + 23, r: 5 }),
            S('text', { x: x + 25, y: y + 29, 'font-size': 18, 'font-weight': 700, fill: '#233b30', text: m.name }),
            ...body,
            S('rect', { x: barX, y: barY, width: BAR_W, height: barH, rx: barH / 2, fill: '#dfe7dd' }),
            S('rect', {
              class: `fd-bar-fill fd-bar-${m.id}`, 'data-role': `fd-bar-${m.id}`, 'data-share': `${(m.ratio * 100).toFixed(1)}%`,
              x: barX, y: barY, width: (m.ratio * BAR_W).toFixed(2), height: barH, rx: barH / 2, style: `--fd-delay:${countDelay}ms`
            })
          ])
        ]);
      });
      const [hx, hy, hw, hh] = HUD;
      return S('g', { class: 'fd-result', 'data-role': 'fd-result' }, [
        S('g', { class: 'fd-scope fd-reveal', 'data-role': 'fd-scope', style: '--fd-delay:0ms' }, [
          S('rect', { x: 6, y: 6, width: 274, height: 54, rx: 12, fill: '#145c3c', 'fill-opacity': .94, filter: shadow }),
          S('text', { x: 18, y: 28, 'font-size': 15, 'font-weight': 700, fill: '#f4fff8', text: `你的当前结果 · ${RESULT_LIVE}` }),
          S('text', { x: 18, y: 49, 'font-size': 12.5, fill: '#d6eee0', text: '活动构成与六类数值同一批贡献，不相加' })
        ]),
        ...callouts,
        S('g', { class: 'fd-hud fd-reveal', 'data-role': 'fd-hud', style: `--fd-delay:${HUD_START}ms` }, [
          S('rect', { class: 'fd-panel', x: hx, y: hy, width: hw, height: hh, rx: 14, filter: shadow }),
          S('text', { x: hx + 16, y: hy + 25, 'font-size': 14.5, 'font-weight': 700, fill: '#52665b', text: '你的可核算足迹 · gha/年' }),
          S('text', { x: hx + 14, y: hy + 78, class: 'fd-num', fill: '#145c3c' }, [
            counter(hudCounters, { 'data-role': 'fd-total', 'font-size': 52, 'font-weight': 800 }, summary.direct, summary.directValue, 3, '', HUD_START)
          ]),
          S('text', { x: hx + 16, y: hy + 110, class: 'fd-num', fill: '#233b30' }, [
            counter(hudCounters, { 'data-role': 'fd-planets', 'font-size': 24, 'font-weight': 800 }, summary.planets, summary.planetsValue, 2, '', HUD_START + 90),
            S('tspan', { 'font-size': 16, text: ' 个地球当量' })
          ]),
          S('text', { x: hx + 16, y: hy + 138, fill: '#52665b' }, [
            S('tspan', { 'font-size': 15, text: '最大直接项  ' }),
            S('tspan', { 'data-role': 'fd-largest', 'font-size': 19, 'font-weight': 800, fill: '#145c3c', text: summary.largest })
          ])
        ])
      ]);
    }

    const svg = S('svg', {
      class: 'fd-svg', 'data-role': 'fd-svg', 'data-state': 'complete', viewBox: `0 0 ${VIEW.width} ${VIEW.height}`, role: 'img',
      'aria-labelledby': `${titleId} ${descId}`, preserveAspectRatio: 'xMidYMid meet'
    }, [
      S('title', { id: titleId, text: summary ? `生态足迹示意图动画：你的可核算足迹 ${summary.direct} gha/年，${summary.planets} 个地球当量` : '生态足迹示意图动画：六类组成，面积不按比例' }),
      S('desc', { id: descId, text: summary ? `${IMAGE.alt}${landText}图上叠加你的当前结果：可核算足迹 ${summary.direct} gha/年，${summary.planets} 个地球当量，最大直接项 ${summary.largest}；${anchors}，活动构成为：${moduleList()}。${summary.lands ? `六类数值：${landList()}。` : ''}${RESULT_SCOPE}${SCALE_NOTE}` : `${IMAGE.alt}${landText}${SCOPE_NOTE}` }),
      S('defs', null, [S('filter', { id: shadowId, x: '-15%', y: '-15%', width: '130%', height: '140%', 'color-interpolation-filters': 'sRGB' }, [
        S('feDropShadow', { dx: 0, dy: 2, stdDeviation: 3, 'flood-color': '#0b2a1c', 'flood-opacity': .28 })
      ]), S('mask', { id: maskId, maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: VIEW.width, height: VIEW.height }, [S('rect', { x: 0, y: 0, width: VIEW.width, height: VIEW.height, fill: '#fff' }), hole])]),
      S('rect', { x: 0, y: 0, width: VIEW.width, height: VIEW.height, fill: '#f7f5ed' }),
      illustrationImage(S),
      S('rect', { class: 'fd-dim', 'data-role': 'fd-dim', x: 0, y: 0, width: VIEW.width, height: VIEW.height, mask: `url(#${maskId})`, 'aria-hidden': 'true' }),
      S('g', { class: 'fd-rings', 'data-role': 'fd-rings' }, rings),
      summary && summary.lands ? S('g', { class: 'fd-tags', 'data-role': 'fd-tags', 'aria-hidden': 'true' }, tags) : null,
      summary ? resultLayer() : null
    ]);

    const track = el('div', { class: 'fd-track', 'data-role': 'fd-track', 'aria-hidden': 'true' }, scenes.map((id) => el('span', { class: 'fd-seg', 'data-scene': id })));
    const status = el('p', { class: 'fd-status', 'data-role': 'fd-status', 'aria-live': 'polite' });
    const play = U.button({ text: '播放动画', kind: 'primary', attrs: { 'data-role': 'fd-play' }, onClick: togglePlay });
    play.prepend(glyph('play'));
    const replay = U.button({ text: '重播', icon: 'reset', attrs: { 'data-role': 'fd-replay' }, onClick: () => enter(0) });
    const mobileResult = summary ? el('p', { class: 'fd-mobile-result', 'data-role': 'fd-mobile-result' }, [
      '图中数据：', el('strong', { text: `${summary.direct} gha/年` }), ' · ', el('strong', { text: `${summary.planets} 个地球当量` }),
      ' · 最大直接项 ', el('strong', { text: summary.largest }), '。活动构成：', moduleList(), '。', summary.lands ? `六类数值：${landList()}。` : '', '活动构成与六类数值是同一批贡献，不能相加。'
    ]) : null;
    const figure = el('figure', { class: 'fd-figure' }, [
      el('figcaption', { class: 'fd-caption', 'data-role': 'fd-caption' }, [icon('info'), el('span', { text: SCOPE_NOTE })]),
      el('p', { class: 'fd-scale', 'data-role': 'fd-scale' }, [icon('layers'), el('span', { text: SCALE_NOTE })]),
      el('div', { class: 'fd-stage' }, [svg]), track, mobileResult
    ]);
    const foot = el('p', { class: 'fd-figure-foot' }, [el('a', { href: IMAGE.fallbackSrc, target: '_blank', rel: 'noopener', text: '在新标签页查看原图' }), '，可放大阅读六类释义。']);
    const node = U.card({ title: '生态足迹示意图', sub: '一段动画：你的总量常显，先依次认识六类组成和你的各类数值，最后把活动构成标到图上。', icon: 'map', class: 'footprint-diagram' }, [
      el('div', { class: 'fd-body' }, [figure, el('div', { class: 'fd-controls' }, [play, replay, status]), foot])
    ]);
    const title = node.querySelector('h3'); title.id = U.nextId('fd-title');
    node.setAttribute('aria-labelledby', title.id); node.setAttribute('data-footprint-diagram', '');

    const player = { stop: () => halt() };
    const now = () => (root.performance && typeof root.performance.now === 'function' ? root.performance.now() : Date.now());
    const calm = () => U.reducedMotion() || typeof root.requestAnimationFrame !== 'function';
    const sceneMs = (i) => (scenes[i] === 'result' ? RESULT_MS : stepMs);
    const countersOf = (i) => (i === 0 ? hudCounters : scenes[i] === 'result' ? calloutCounters : null);
    let scene = -1, playing = false, startedAt = 0, elapsed = 0, timer = null, anim = null;

    function show(i) {
      scene = i;
      const kind = i < 0 ? 'complete' : scenes[i] === 'result' ? 'result' : 'land';
      svg.setAttribute('data-state', kind); node.setAttribute('data-scene', i < 0 ? 'all' : scenes[i]);
      rings.forEach((r, k) => r.classList.toggle('is-current', kind === 'land' && k === i));
      tags.forEach((t, k) => { if (t) t.classList.toggle('is-current', kind === 'land' && k === i); });
      if (kind === 'land') { const b = ringBox(ITEMS[i].box); for (const k in b) hole.setAttribute(k, b[k]); }
      [...track.children].forEach((s, k) => { s.classList.toggle('is-done', i >= 0 && k < i); s.classList.toggle('is-current', k === i); });
      const land = kind === 'land' ? landOf(ITEMS[i].id) : null;
      status.textContent = kind === 'land' ? `${ITEMS[i].name}：${ITEMS[i].desc}${land ? `你的这一类：${land.text}。` : ''}` : kind === 'result' ? `你的活动构成：${moduleList()}。${CALLOUT_NOTE}` : IDLE_NOTE;
    }
    function syncButtons() {
      node.classList.toggle('is-playing', playing);
      play.querySelector('.btn-text').textContent = playing ? '暂停' : scene >= 0 ? '继续播放' : '播放动画';
      play.querySelector('.icon').replaceWith(glyph(playing ? 'pause' : 'play'));
      replay.hidden = scene < 0;
    }
    function halt() {
      if (timer !== null) root.clearTimeout(timer);
      if (anim !== null) root.cancelAnimationFrame(anim);
      timer = null; anim = null; active.delete(player);
    }
    const alive = () => { if (node.isConnected) return true; halt(); playing = false; return false; };
    const finalize = (list) => list.forEach((c) => { c.node.textContent = c.finalText; });
    function count(list) {
      if (!list || !list.length) return;
      if (calm()) { finalize(list); return; }
      const step = () => {
        anim = null;
        if (!alive()) return;
        const t = now() - startedAt;
        let done = true;
        list.forEach((c) => {
          const k = Math.max(0, Math.min(1, (t - c.delay) / COUNT_MS));
          if (k < 1) done = false;
          c.node.textContent = k >= 1 ? c.finalText : (c.value * (1 - Math.pow(1 - k, 3))).toFixed(c.decimals) + c.suffix;
        });
        if (!done) anim = root.requestAnimationFrame(step);
      };
      anim = root.requestAnimationFrame(step);
    }
    /** from：本幕已经播放的毫秒数，继续播放时从这里接着计时 */
    function run(from) {
      halt(); playing = true; active.add(player);
      startedAt = now() - from; svg.classList.remove('is-paused');
      timer = root.setTimeout(next, Math.max(0, sceneMs(scene) - from));
      count(countersOf(scene));
      syncButtons();
    }
    function enter(i) {
      halt(); show(i);
      svg.classList.remove('is-hud-in', 'is-callouts-in', 'is-paused');
      const list = countersOf(i);
      if (list && list.length && !calm()) {
        list.forEach((c) => { c.node.textContent = (0).toFixed(c.decimals) + c.suffix; });
        void svg.getBoundingClientRect();
        svg.classList.add(i === 0 ? 'is-hud-in' : 'is-callouts-in');
      }
      run(0);
    }
    function next() { timer = null; if (!alive()) return; if (scene + 1 < scenes.length) enter(scene + 1); else complete(); }
    function pause() { elapsed = now() - startedAt; halt(); playing = false; svg.classList.add('is-paused'); syncButtons(); }
    function complete() {
      halt(); playing = false; finalize(hudCounters); finalize(calloutCounters);
      svg.classList.remove('is-hud-in', 'is-callouts-in', 'is-paused'); show(-1); syncButtons();
    }
    function togglePlay() { if (playing) pause(); else if (scene >= 0) run(elapsed); else enter(0); }

    show(-1); syncButtons();
    return node;
  }
  /** 简略版静态紧凑图：不播放动画、不显示六类释义，把各类当前占比写在原释义位置 */
  function makeCompact(doc, U, opts) {
    const { el } = U, summary = compactSummary(opts.result), sx = VIEW.width / 100, sy = VIEW.height / 100;
    const S = (tag, attrs, kids) => {
      const n = doc.createElementNS(SVG_NS, tag);
      for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, String(v)); }
      (kids || []).forEach((c) => { if (c) n.appendChild(c); });
      return n;
    };
    const landOf = (id) => (summary ? summary.lands.find((l) => l.id === id) : null);
    const cards = ITEMS.map((it) => {
      const land = landOf(it.id), [bl, bt, bw, bh] = compactBody(it.box), x = bl * sx, y = bt * sy, w = bw * sx, h = bh * sy, r = 12;
      const tall = h >= 70, size = tall ? Math.min(36, h * 0.4) : 26, barH = 6, block = tall ? size + 27 + barH : size + 6 + barH;
      const top = y + (h - block) / 2, base = top + size * 0.82, barY = top + block - barH, track = w - 28;
      return S('g', { class: 'fd-c-card', 'data-role': 'fd-c-' + it.id, 'data-land': it.id }, [
        S('path', { class: 'fd-c-bg', d: `M${x.toFixed(1)} ${y.toFixed(1)}H${(x + w).toFixed(1)}V${(y + h - r).toFixed(1)}Q${(x + w).toFixed(1)} ${(y + h).toFixed(1)} ${(x + w - r).toFixed(1)} ${(y + h).toFixed(1)}H${(x + r).toFixed(1)}Q${x.toFixed(1)} ${(y + h).toFixed(1)} ${x.toFixed(1)} ${(y + h - r).toFixed(1)}Z` }),
        S('text', { x: (x + 14).toFixed(1), y: base.toFixed(1), class: 'fd-num fd-c-share', 'data-role': 'fd-c-share-' + it.id, 'font-size': size.toFixed(1), 'font-weight': 800, text: land ? land.share : '—' }),
        S('text', { x: (tall ? x + 14 : x + w - 14).toFixed(1), y: (tall ? top + size + 17 : base).toFixed(1), class: 'fd-num fd-c-gha', 'text-anchor': tall ? 'start' : 'end', 'font-size': 17, text: land ? land.gha : '—' }),
        S('rect', { class: 'fd-c-track', x: (x + 14).toFixed(1), y: barY.toFixed(1), width: track.toFixed(1), height: barH, rx: barH / 2 }),
        S('rect', { class: 'fd-c-fill', 'data-share': land ? (land.ratio * 100).toFixed(1) + '%' : '0%', x: (x + 14).toFixed(1), y: barY.toFixed(1), width: ((land ? land.ratio : 0) * track).toFixed(2), height: barH, rx: barH / 2, fill: LAND_COLORS[it.id] })
      ]);
    });
    const titleId = U.nextId('fd-svg-title'), descId = U.nextId('fd-svg-desc');
    const listText = summary ? summary.lands.map((l) => `${l.name} ${l.share}（${l.gha}）`).join('；') : '暂无结果';
    const svg = S('svg', { class: 'fd-svg fd-compact-svg', 'data-role': 'fd-svg', viewBox: `0 0 ${VIEW.width} ${VIEW.height}`, role: 'img', 'aria-labelledby': `${titleId} ${descId}`, preserveAspectRatio: 'xMidYMid meet' }, [
      S('title', { id: titleId, text: summary ? `生态足迹示意图：估算总足迹 ${summary.total} gha/年的六类占比` : '生态足迹示意图：六类组成' }),
      S('desc', { id: descId, text: `${listText}。${COMPACT_NOTE}` }),
      S('rect', { x: 0, y: 0, width: VIEW.width, height: VIEW.height, fill: '#f7f5ed' }),
      illustrationImage(S),
      S('g', { class: 'fd-c-cards', 'aria-hidden': 'true' }, cards)
    ]);
    const list = el('ul', { class: 'fd-compact-list', 'data-role': 'fd-compact-list', 'aria-hidden': 'true' }, ITEMS.map((it) => {
      const land = landOf(it.id);
      return el('li', { 'data-land': it.id }, [el('span', { class: 'dot', style: `background:${LAND_COLORS[it.id]}` }), el('span', { text: it.name }), el('strong', { text: land ? land.share : '—' }), el('small', { text: land ? land.gha : '—' })]);
    }));
    const node = U.card({ title: '生态足迹示意图', sub: COMPACT_NOTE, icon: 'map', class: 'footprint-diagram fd-compact' }, [el('figure', { class: 'fd-figure' }, [el('div', { class: 'fd-stage' }, [svg]), list])]);
    const title = node.querySelector('h3'); title.id = U.nextId('fd-title');
    node.setAttribute('aria-labelledby', title.id); node.setAttribute('data-footprint-diagram', 'compact');
    return node;
  }

  /** 区域版六类供需对照示意图：沿用生态足迹底图与六类绿头框，在原释义区叠加 EF vs BC 数值、对比条与超载/盈余状态 */
  function makeSupplyDemand(doc, U, opts) {
    const { el } = U, sx = VIEW.width / 100, sy = VIEW.height / 100;
    const fmtGha = typeof opts.ghaText === 'function' ? opts.ghaText : (x) => (isNum(x) ? (Math.abs(x) >= 1e4 ? `${(x / 1e4).toFixed(1)} 万` : String(Math.round(x))) : '—');
    const byId = Object.fromEntries((Array.isArray(opts.items) ? opts.items : []).map((it) => [it.land, it]));
    const S = (tag, attrs, kids) => {
      const n = doc.createElementNS(SVG_NS, tag);
      for (const k in attrs || {}) { const v = attrs[k]; if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, String(v)); }
      (kids || []).forEach((c) => { if (c) n.appendChild(c); });
      return n;
    };
    const cards = ITEMS.map((it) => {
      const row = byId[it.id] || { ef: 0, bc: 0, deficit: 0 };
      const over = row.deficit > 0;
      const efColor = over ? '#c0392b' : '#2f6fad';
      const bcColor = '#1b7a50';
      const [bl, bt, bw, bh] = compactBody(it.box), x = bl * sx, y = bt * sy, w = bw * sx, h = bh * sy, r = 12;
      const maxVal = Math.max(1e-6, row.ef || 0, row.bc || 0);
      const efRatio = Math.min(1, (row.ef || 0) / maxVal);
      const bcRatio = Math.min(1, (row.bc || 0) / maxVal);
      const tall = h >= 66;
      const bgPath = S('path', { class: 'fd-c-bg', d: `M${x.toFixed(1)} ${y.toFixed(1)}H${(x + w).toFixed(1)}V${(y + h - r).toFixed(1)}Q${(x + w).toFixed(1)} ${(y + h).toFixed(1)} ${(x + w - r).toFixed(1)} ${(y + h).toFixed(1)}H${(x + r).toFixed(1)}Q${x.toFixed(1)} ${(y + h).toFixed(1)} ${x.toFixed(1)} ${(y + h - r).toFixed(1)}Z` });
      if (tall) {
        const track = w - 24, barH = 6.5;
        const yEf = y + 24, yBc = y + 46, yBar1 = y + 54, yBar2 = y + 64;
        return S('g', { class: 'fd-c-card fd-sd-card', 'data-role': 'fd-sd-' + it.id, 'data-land': it.id }, [
          bgPath,
          S('text', { x: (x + 12).toFixed(1), y: yEf.toFixed(1), class: 'fd-num', 'font-size': 19, 'font-weight': 800, fill: efColor, text: `EF ${fmtGha(row.ef)}` }),
          S('text', { x: (x + w - 12).toFixed(1), y: yEf.toFixed(1), 'text-anchor': 'end', 'font-size': 15.5, 'font-weight': 800, fill: over ? '#c0392b' : '#1b7a50', text: over ? '超载' : '盈余' }),
          S('text', { x: (x + 12).toFixed(1), y: yBc.toFixed(1), class: 'fd-num', 'font-size': 16.5, 'font-weight': 700, fill: bcColor, text: `BC ${fmtGha(row.bc)}` }),
          S('rect', { class: 'fd-c-track', x: (x + 12).toFixed(1), y: yBar1.toFixed(1), width: track.toFixed(1), height: barH, rx: barH / 2 }),
          S('rect', { x: (x + 12).toFixed(1), y: yBar1.toFixed(1), width: (efRatio * track).toFixed(1), height: barH, rx: barH / 2, fill: efColor }),
          S('rect', { class: 'fd-c-track', x: (x + 12).toFixed(1), y: yBar2.toFixed(1), width: track.toFixed(1), height: barH, rx: barH / 2 }),
          S('rect', { x: (x + 12).toFixed(1), y: yBar2.toFixed(1), width: (bcRatio * track).toFixed(1), height: barH, rx: barH / 2, fill: bcColor })
        ]);
      }
      const barX = x + w - 82, barW = 70, barH = 5;
      return S('g', { class: 'fd-c-card fd-sd-card', 'data-role': 'fd-sd-' + it.id, 'data-land': it.id }, [
        bgPath,
        S('text', { x: (x + 10).toFixed(1), y: (y + 19).toFixed(1), class: 'fd-num', 'font-size': 15.5, 'font-weight': 800, fill: efColor, text: `EF ${fmtGha(row.ef)}` }),
        S('text', { x: (x + w - 10).toFixed(1), y: (y + 19).toFixed(1), 'text-anchor': 'end', 'font-size': 14.5, 'font-weight': 800, fill: over ? '#c0392b' : '#1b7a50', text: over ? '超载' : '盈余' }),
        S('text', { x: (x + 10).toFixed(1), y: (y + 39).toFixed(1), class: 'fd-num', 'font-size': 14.5, 'font-weight': 700, fill: bcColor, text: `BC ${fmtGha(row.bc)}` }),
        S('rect', { class: 'fd-c-track', x: barX.toFixed(1), y: (y + 27).toFixed(1), width: barW, height: barH, rx: barH / 2 }),
        S('rect', { x: barX.toFixed(1), y: (y + 27).toFixed(1), width: (efRatio * barW).toFixed(1), height: barH, rx: barH / 2, fill: efColor }),
        S('rect', { class: 'fd-c-track', x: barX.toFixed(1), y: (y + 35).toFixed(1), width: barW, height: barH, rx: barH / 2 }),
        S('rect', { x: barX.toFixed(1), y: (y + 35).toFixed(1), width: (bcRatio * barW).toFixed(1), height: barH, rx: barH / 2, fill: bcColor })
      ]);
    });
    const titleId = U.nextId('fd-sd-title'), descId = U.nextId('fd-sd-desc');
    const svg = S('svg', { class: 'fd-svg fd-compact-svg', 'data-role': 'fd-svg', viewBox: `0 0 ${VIEW.width} ${VIEW.height}`, role: 'img', 'aria-labelledby': `${titleId} ${descId}`, preserveAspectRatio: 'xMidYMid meet' }, [
      S('title', { id: titleId, text: '六类土地供需对照（EF vs BC）' }),
      S('desc', { id: descId, text: ITEMS.map((it) => { const r = byId[it.id]; return r ? `${it.name} EF ${fmtGha(r.ef)} vs BC ${fmtGha(r.bc)}（${r.deficit > 0 ? '超载' : '盈余'}）` : it.name; }).join('；') }),
      S('rect', { x: 0, y: 0, width: VIEW.width, height: VIEW.height, fill: '#f7f5ed' }),
      illustrationImage(S),
      S('g', { class: 'fd-c-cards', 'aria-hidden': 'true' }, cards)
    ]);
    const legend = el('div', { class: 'econ-bar-legend srg-sd-legend' }, [
      el('span', { class: 'econ-bar-leg-item' }, [el('span', { class: 'econ-swatch', style: 'background:#c0392b' }), 'EF 超载（需求 > 供给）']),
      el('span', { class: 'econ-bar-leg-item' }, [el('span', { class: 'econ-swatch', style: 'background:#2f6fad' }), 'EF 未超载']),
      el('span', { class: 'econ-bar-leg-item' }, [el('span', { class: 'econ-swatch', style: 'background:#1b7a50' }), 'BC 承载力（扣 12%）'])
    ]);
    const node = U.card({ title: opts.title || '六类土地供需对照（EF vs BC）', icon: 'globe', class: 'footprint-diagram fd-compact srg-chart-card srg-sd-diagram' }, [
      legend,
      el('figure', { class: 'fd-figure' }, [el('div', { class: 'fd-stage' }, [svg])])
    ]);
    node.setAttribute('data-chart', 'supply-demand');
    return node;
  }

  const mount = (container, opts) => { const node = make(opts); container.appendChild(node); return node; };

  return { SCOPE_NOTE, RESULT_SCOPE, SCALE_NOTE, IMAGE, ITEMS, TAG, SCENES, STEP_MS, RESULT_MS, COMPACT, COMPACT_NOTE, LAND_COLORS, summarize, compactSummary, compactBody, make, mount, running: () => active.size };
}));
