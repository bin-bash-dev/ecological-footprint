/* 生态足迹计算器 · 简略版区域界面（simple_regional_ui.js）：五类食物独立滑杆、日常/远程代步方式、用电与用水档位；6地类EF/BC对照图、能源双视图切换、赤字来源饼图 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null, require('./core/simple.js'), require('./classroom.js'));
  else { root.EF = root.EF || {}; root.EF.simpleRegionalUI = factory(root, null, null); }
}(typeof self !== 'undefined' ? self : this, function (root, SimpleLib, ClassroomLib) {
  'use strict';
  const libs = () => ({ Simple: SimpleLib || root.EF.core.simple, K: ClassroomLib || root.EF.classroom });
  const SAVE_KEY = 'simpleRegional', FOOD_STEP = 0.1, FOOD_MAX = 3;
  const DISPLAY_BASIS = Object.freeze({ paper: 'paper', scenario: 'scenario' });
  const FOOD_LABELS = Object.freeze({ grain: '主食', vegetables: '素菜', fruit: '水果', meat: '畜肉', fish: '海鲜' });
  const COMMUTE_ICONS = Object.freeze({ walk: 'walk', bus: 'bus', rail: 'train', gasoline: 'car', ev: 'plug' });
  const CHARTS = Object.freeze([
    Object.freeze({ key: 'bio', title: '生物资源足迹', sub: '食物与林产品对应的年度足迹，单位 gha。', icon: 'food' }),
    Object.freeze({ key: 'energy', title: '能源足迹', sub: '能源消费、交通、用水能耗与隐含碳对应的年度足迹，单位 gha。', icon: 'bolt' }),
    Object.freeze({ key: 'land', title: '土地面积（折算承载力）', sub: '所选年份各地类面积折算的年度生物承载力（未扣 12%），单位 gha。', icon: 'globe' })
  ]);
  const LAND_COLORS = Object.freeze({
    crop: 'var(--land-crop)',
    grazing: 'var(--land-grazing)',
    fishing: 'var(--land-fishing)',
    forest: 'var(--land-forest)',
    built: 'var(--land-built)',
    carbon: 'var(--land-carbon)'
  });
  const ENERGY_COLORS = Object.freeze(['var(--series-5)', 'var(--series-3)', 'var(--series-2)', 'var(--series-1)']);
  const AXIS_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const snap = (x, step, max) => Math.min(max, Math.max(0, Math.round(x / step) * step));

  function svgEl(doc, tag, attrs, text) {
    const n = doc.createElementNS(SVG_NS, tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) n.setAttribute(k, String(v));
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }

  /** 万 gha 显示：≥1 万时以“万”为单位，其余取整，只用于文字 */
  function ghaText(x) {
    if (!isNum(x)) return '—';
    return Math.abs(x) >= 1e4 ? `${(x / 1e4).toFixed(1)} 万` : String(Math.round(x));
  }
  /** 纵轴：把本图最大值向上取到 1/1.2/1.5/2/… × 10ⁿ，并给出 4 段刻度；只决定绘图比例 */
  function chartAxis(values) {
    const top = Math.max(0, ...values.filter(isNum));
    if (!(top > 0)) return { max: 1, ticks: [0, 1] };
    const unit = Math.pow(10, Math.floor(Math.log10(top))), max = AXIS_STEPS.find((s) => s * unit >= top * (1 - 1e-12)) * unit;
    return { max, ticks: [0, 1, 2, 3, 4].map((i) => max * i / 4) };
  }
  /** charts：Simple.regional() 的 result.charts；数值原样保留，只附加柱高百分比 */
  function chartModel(charts) {
    return CHARTS.map((def) => {
      const items = (charts && Array.isArray(charts[def.key]) ? charts[def.key] : []).map((item) => ({ land: item.land, label: item.label, value: isNum(item.value) ? item.value : null }));
      const axis = chartAxis(items.map((item) => item.value));
      return { ...def, axis, items: items.map((item) => ({ ...item, pct: item.value === null ? 0 : Math.max(0, Math.min(100, item.value / axis.max * 100)) })) };
    });
  }

  function fillParts(result) {
    return result && result.base && result.personal ? { base: result.base, personal: result.personal } : null;
  }

  function defaultDisplayBasis(city, year) {
    const { Simple } = libs();
    return city === 'changting' && Simple.publishedFootprint(city, year) ? DISPLAY_BASIS.paper : DISPLAY_BASIS.scenario;
  }

  /** 恢复城市、年份、核算人数、独立五类食物、日常/远程代步工具、用电与用水档位 */
  function restore(saved) {
    const { Simple, K } = libs(), raw = saved && typeof saved === 'object' ? saved : {};
    const option = Simple.CITY_OPTIONS.find((c) => c.id === raw.city) || Simple.CITY_OPTIONS[0];
    const savedYear = typeof raw.year === 'string' ? Number(raw.year) : raw.year;
    const year = option.years.includes(savedYear) ? savedYear : option.years[0];
    const reference = Simple.cityYear(option.id, year).population;
    const residents = Number.isInteger(raw.residents) && raw.residents > 0 && raw.residents <= Simple.MAX_RESIDENTS ? raw.residents : reference;
    const rawPersonal = raw.personal && typeof raw.personal === 'object' ? raw.personal : {};
    let personal, error = null;
    try { personal = Simple.normalizePersonal(rawPersonal); }
    catch (e) { personal = Simple.normalizePersonal({}); error = `本地保存的简略版区域设置无效（${e.message}），个人部分已恢复默认值。`; }
    const foods = Object.fromEntries(Simple.PERSONAL_FOOD_KEYS.map((k) => [k, Number(snap(personal[k], FOOD_STEP, FOOD_MAX).toFixed(1))]));
    const longMode = Simple.normalizeLongMode(rawPersonal.longMode);
    const monthlyWaterM3 = Simple.waterLevel(rawPersonal.monthlyWaterM3).monthlyWaterM3;
    const next = {
      ...foods,
      commute: personal.commute,
      longMode,
      monthlyKWh: K.electricityLevel(personal.monthlyKWh).monthlyKWh,
      monthlyWaterM3
    };
    const requestedBasis = raw.displayBasis === DISPLAY_BASIS.paper || raw.displayBasis === DISPLAY_BASIS.scenario ? raw.displayBasis : null;
    const displayBasis = requestedBasis === DISPLAY_BASIS.paper && !Simple.publishedFootprint(option.id, year)
      ? DISPLAY_BASIS.scenario
      : requestedBasis || defaultDisplayBasis(option.id, year);
    return { input: { city: option.id, year, residents, personal: next, displayBasis }, error };
  }

  function mount(container, hooks = {}) {
    const EF = root && root.EF, U = EF && EF.ui;
    if (!root || !root.document || !U) throw new Error('simpleRegionalUI.mount() 需要浏览器 DOM 和 EF.ui');
    const doc = root.document;
    const { Simple, K } = libs(), { el, fmt, pct, icon } = U, LEVELS = K.ELECTRICITY_LEVELS, WATER_LEVELS = Simple.WATER_LEVELS;
    const first = restore(hooks.saved);
    let input = first.input, result = null, computeError = null, residentsError = null, raf = null, saveWarned = false, residentsField = null, previousEf = null;
    input.policy = Simple.normalizeCityPolicy(hooks.saved && hooks.saved.policy);
    const notify = (msg, o) => (hooks.notify ? hooks.notify(msg, o) : U.toast(msg, o));
    const cloneInput = () => ({ ...input, personal: { ...input.personal }, policy: { ...Simple.normalizeCityPolicy(input.policy) } });
    const reference = (city, year) => Simple.cityYear(city, year);
    let committedInput = null;
    function compute() {
      if (residentsError) return false;
      try {
        result = Simple.regional(input);
        committedInput = cloneInput();
        computeError = null;
        return true;
      } catch (e) { computeError = e.message; return false; }
    }
    const persistNow = () => {
      if (!hooks.store) return;
      try { hooks.store.save(SAVE_KEY, committedInput); }
      catch (e) { if (!saveWarned) { saveWarned = true; notify(`简略版区域设置未能保存到本机（${e.message}），本次结果不受影响。`, { kind: 'warn' }); } }
    };
    const publishNow = () => {
      if (!hooks.onResult) return;
      const paper = input.displayBasis === DISPLAY_BASIS.paper ? Simple.publishedFootprint(input.city, input.year) : null;
      hooks.onResult(paper || result, committedInput);
    };
    const live = el('p', { class: 'sr-only', 'aria-live': 'polite', 'data-role': 'simple-regional-live' });
    const announce = U.debounce(() => {
      const paper = input.displayBasis === DISPLAY_BASIS.paper ? Simple.publishedFootprint(input.city, input.year) : null;
      if (paper) live.textContent = `${paper.name}${paper.year}年论文原表人均生态足迹 ${fmt(paper.total, 3)} gha/人·年，不随核算人数变化。`;
      else if (result) live.textContent = `${result.name}${result.year}年：生态${result.balance.status === 'deficit' ? '赤字' : '盈余'} ${ghaText(result.balance.absolute_gha)} gha/年。`;
    }, 600);

    const jumpBtn = U.jumpButton(() => pane);
    const bar = el('div', { class: 'cr-bar srg-bar-head' }, [
      el('div', { class: 'cr-bar-title' }, [el('span', { class: 'card-icon' }, [icon('map')]), el('div', null, [el('h2', { text: '区域' }), el('p', { text: '简略版 · 城市尺度 · 年度 · 生态足迹 EF 与生物承载力 BC' })])]),
      el('div', { class: 'page-actions' }, [jumpBtn, U.button({ text: '恢复默认', icon: 'reset', kind: 'ghost', onClick: resetAll, attrs: { 'data-role': 'simple-regional-reset' } })])
    ]);
    const form = el('div', { class: 'split-form srg-settings', role: 'form', 'aria-label': '简略版区域设置' });
    const pane = el('div', { class: 'split-result srg-result', id: 'simple-regional-result', tabindex: '-1', 'aria-label': '简略版区域结果' });
    const baseSlot = el('div', { class: 'srg-part-values', 'data-role': 'simple-base-values', 'aria-live': 'polite' });
    const personalSlot = el('div', { class: 'srg-part-values', 'data-role': 'simple-personal-values', 'aria-live': 'polite' });
    const efHero = el('div', { class: 'srg-ef-hero', 'data-role': 'simple-ef-hero', 'aria-live': 'polite' });
    U.clear(container); container.append(bar, el('div', { class: 'split srg-live', id: 'simple-regional-body' }, [form, pane]), live);

    function refreshNow() {
      if (raf !== null) { (root.cancelAnimationFrame || clearTimeout)(raf); raf = null; }
      const valid = compute();
      renderResult();
      if (valid) { persistNow(); publishNow(); announce(); }
    }
    const schedule = () => { if (raf === null) raf = (root.requestAnimationFrame || ((f) => setTimeout(f, 16)))(() => { raf = null; refreshNow(); }); };
    function setPersonal(patch) {
      const next = { ...input.personal, ...patch };
      if (Object.keys(patch).every((k) => input.personal[k] === patch[k])) return false;
      try {
        Simple.normalizePersonal(next);
        next.longMode = Simple.normalizeLongMode(next.longMode);
        next.monthlyWaterM3 = Simple.waterLevel(next.monthlyWaterM3).monthlyWaterM3;
        input = { ...input, personal: next };
        return true;
      } catch (e) { notify(e.message, { kind: 'warn' }); return false; }
    }
    const onSlide = (toPatch) => (v, final) => {
      const changed = setPersonal(toPatch(v));
      if (final) { if (changed || raf !== null) refreshNow(); } else if (changed) schedule();
    };
    function setPolicy(patch) {
      const next = Simple.normalizeCityPolicy({ ...(input.policy || {}), ...patch });
      if (Object.keys(next).every((k) => (input.policy || {})[k] === next[k])) return false;
      input = { ...input, policy: next };
      return true;
    }
    const onPolicySlide = (key) => (v, final) => {
      const changed = setPolicy({ [key]: Number(v) });
      if (final) { if (changed || raf !== null) refreshNow(); } else if (changed) schedule();
    };
    function applyCityPreset(preset) {
      const nextPersonal = preset.personal ? { ...Simple.normalizePersonal(preset.personal) } : restore(null).input.personal;
      const nextPolicy = Simple.normalizeCityPolicy(preset.policy);
      input = { ...input, personal: nextPersonal, policy: nextPolicy };
      renderForm();
      refreshNow();
    }
    /** 换城市或年份时，核算人数若仍是原底表人口，就跟随新底表人口；手动改过的人数保持不变 */
    function moveTo(city, year) {
      const option = Simple.CITY_OPTIONS.find((c) => c.id === city) || Simple.CITY_OPTIONS[0];
      const nextYear = option.years.includes(Number(year)) ? Number(year) : option.years[0];
      const invalidValue = residentsError && residentsField ? residentsField.input.value : null;
      const followed = input.residents === reference(input.city, input.year).population;
      const cityChanged = input.city !== option.id;
      const requestedBasis = cityChanged ? defaultDisplayBasis(option.id, nextYear) : input.displayBasis;
      const displayBasis = requestedBasis === DISPLAY_BASIS.paper && !Simple.publishedFootprint(option.id, nextYear) ? DISPLAY_BASIS.scenario : requestedBasis;
      input = { ...input, city: option.id, year: nextYear, residents: followed ? reference(option.id, nextYear).population : input.residents, displayBasis };
      if (displayBasis === DISPLAY_BASIS.paper) residentsError = null;
      live.textContent = '';
      renderForm();
      if (residentsError && residentsField) { residentsField.input.value = invalidValue; residentsField.setError(residentsError); }
      refreshNow();
    }

    function partCard(part, ic, title, sub, kids) {
      const tid = U.nextId('srg-title');
      return el('section', { class: 'card srg-card srg-part-' + part, 'data-part': part, 'aria-labelledby': tid }, [
        el('div', { class: 'card-head' }, [el('span', { class: 'card-icon' }, [icon(ic)]), el('div', null, [el('h3', { id: tid, text: title }), sub ? el('p', { class: 'card-sub', text: sub }) : null])]),
        el('div', { class: 'srg-card-body' }, kids)
      ]);
    }
    function basicCard() {
      const option = Simple.CITY_OPTIONS.find((c) => c.id === input.city);
      const city = U.selectField({ key: 'city', label: '城市', value: input.city, options: Simple.CITY_OPTIONS.map((c) => [c.id, c.name]), onChange: (v) => moveTo(v, input.year) });
      const year = U.selectField({ key: 'year', label: '年份', value: input.year, options: option.years.map((y) => [y, `${y} 年`]), onChange: (v) => moveTo(input.city, Number(v)) });
      return partCard('basic', 'map', '基本信息', '城市尺度 · 年度核算；暂只提供有土地底表的城市和年份。', [el('div', { class: 'row2' }, [city.node, year.node])]);
    }
    function baseCard() {
      return partCard('base', 'database', '城市基础（自动估算）', '工业、公共电力、燃气/LPG/煤炭等家庭杂项与公共服务不可调节，按国家账户人均估值自动估算并按核算人数放大。', [baseSlot]);
    }
    function personalCard() {
      const ref = reference(input.city, input.year);
      residentsField = U.numberField({ key: 'residents', label: '核算人数', unit: '人', value: input.residents, min: 1, max: Simple.MAX_RESIDENTS, integer: true, debounceMs: 300, hint: `默认取底表人口 ${ref.population.toLocaleString('zh-CN')} 人；个人部分与城市基础都按此人数放大。`, onChange: onResidents });
      const useReference = U.button({ text: '用底表人口', icon: 'reset', kind: 'link', size: 'sm', class: 'srg-use-reference', attrs: { 'data-role': 'simple-use-reference' }, onClick: () => { residentsField.setValue(ref.population); onResidents({ ok: true, value: ref.population }); } });

      const foodSliders = Simple.PERSONAL_FOOD_KEYS.map((key) => U.slider({
        key,
        label: `人均${FOOD_LABELS[key]}`,
        min: 0, max: FOOD_MAX, step: FOOD_STEP,
        value: input.personal[key],
        format: (v) => `${Number(v).toFixed(1)} 倍城镇人均`,
        ticks: [[0, '0'], [1, '1 倍'], [2, '2 倍'], [3, '3 倍']],
        onInput: onSlide((v) => ({ [key]: Number(v.toFixed(1)) }))
      }).node);

      const dailyCommute = U.choiceCards({
        key: 'commute',
        label: '日常代步工具',
        value: input.personal.commute,
        onChange: (v) => { if (setPersonal({ commute: v })) refreshNow(); },
        options: K.OPTIONS.commute.map(([v, t]) => ({ value: v, title: t, icon: COMMUTE_ICONS[v] }))
      });

      const longTravel = U.choiceCards({
        key: 'longMode',
        label: '远程代步工具',
        value: input.personal.longMode,
        onChange: (v) => { if (setPersonal({ longMode: v })) refreshNow(); },
        options: Simple.LONG_MODE_OPTIONS.map((o) => ({ value: o.value, title: o.label, icon: o.icon }))
      });

      const elecIdx = LEVELS.findIndex((l) => l.id === K.electricityLevel(input.personal.monthlyKWh).id);
      const power = U.slider({ key: 'monthlyKWh', label: '家庭用电档位', min: 0, max: LEVELS.length - 1, step: 1, value: elecIdx, format: (i) => `${LEVELS[i].label} · 约 ${Math.round(LEVELS[i].monthlyKWh)} 度/月`, ticks: LEVELS.map((l, i) => [i, l.label]), tickButtons: true, onInput: onSlide((i) => ({ monthlyKWh: LEVELS[i].monthlyKWh })) });

      const waterDesc = el('p', { class: 'field-hint sp-level-desc', 'data-role': 'simple-water-desc' });
      const waterIdx = WATER_LEVELS.findIndex((l) => l.id === Simple.waterLevel(input.personal.monthlyWaterM3).id);
      const syncWater = (i) => { waterDesc.textContent = `${WATER_LEVELS[i].desc}（约 ${WATER_LEVELS[i].monthlyWaterM3} 吨/月）`; };
      const water = U.slider({ key: 'monthlyWaterM3', label: '家庭用水档位', min: 0, max: WATER_LEVELS.length - 1, step: 1, value: waterIdx, format: (i) => `${WATER_LEVELS[i].label} · 约 ${WATER_LEVELS[i].monthlyWaterM3} 吨/月`, ticks: WATER_LEVELS.map((l, i) => [i, l.label]), tickButtons: true, onInput: (i, final) => { syncWater(i); onSlide((x) => ({ monthlyWaterM3: WATER_LEVELS[x].monthlyWaterM3 }))(i, final); } });
      syncWater(waterIdx);

      return partCard('personal', 'user', '个人可调部分', '五类食物分开调节；日常/远程代步工具按平均里程估算，家庭用水按能耗折算碳足迹。', [
        el('div', { class: 'srg-residents' }, [residentsField.node, useReference]),
        el('div', { class: 'srg-group-label', text: '饮食（1 倍 = 2024 年城镇居民人均消费量）' }),
        el('div', { class: 'food-sliders' }, foodSliders),
        dailyCommute.node,
        longTravel.node,
        power.node,
        water.node,
        waterDesc,
        personalSlot
      ]);
    }
    function onResidents(res) {
      if (!res.ok) { residentsError = res.message; renderResult(); return; }
      residentsError = null;
      input = { ...input, residents: res.value }; refreshNow();
    }
    function displayBasisControl() {
      const paper = Simple.publishedFootprint(input.city, input.year);
      if (!paper) return null;
      const choice = (value, title, sub, role) => el('button', {
        type: 'button', class: 'srg-basis-btn', 'aria-pressed': String(input.displayBasis === value),
        'data-role': role, onclick: () => {
          if (input.displayBasis === value) return;
          input = { ...input, displayBasis: value };
          if (value === DISPLAY_BASIS.paper) residentsError = null;
          live.textContent = '';
          renderForm(); refreshNow();
        }
      }, [el('strong', { text: title }), el('small', { text: sub })]);
      return el('div', { class: 'srg-basis-switch', role: 'group', 'aria-label': '区域结果口径' }, [
        choice(DISPLAY_BASIS.paper, '论文原表', `人均 ${fmt(paper.total, 3)} gha/人·年`, 'simple-basis-paper'),
        choice(DISPLAY_BASIS.scenario, '互动估算', '个人与政策可调', 'simple-basis-scenario')
      ]);
    }
    function renderForm() {
      U.clear(form);
      const option = Simple.CITY_OPTIONS.find((c) => c.id === input.city);
      const ref = reference(input.city, input.year);
      const city = U.selectField({ key: 'city', label: '城市', value: input.city, options: Simple.CITY_OPTIONS.map((c) => [c.id, c.name]), onChange: (v) => moveTo(v, input.year) });
      const year = U.selectField({ key: 'year', label: '年份', value: input.year, options: option.years.map((y) => [y, `${y} 年`]), onChange: (v) => moveTo(input.city, Number(v)) });
      const paper = input.displayBasis === DISPLAY_BASIS.paper ? Simple.publishedFootprint(input.city, input.year) : null;
      jumpBtn.hidden = !!paper;
      if (paper) {
        residentsField = null;
        form.appendChild(el('section', { class: 'card srg-card srg-top-panel' }, [
          el('div', { class: 'srg-meta-strip' }, [
            city.node,
            year.node,
            el('div', { class: 'srg-basis-fixed' }, [el('strong', { text: '论文原表 · 人均值' }), el('span', { text: '不随核算人数和个人、政策参数变化' })]),
            el('div', { class: 'srg-overview' }, [efHero, el('div', { class: 'srg-parts-inline', role: 'group', 'aria-label': '论文原表没有城市基础与个人可调拆分' }, [baseSlot, personalSlot])])
          ]),
          displayBasisControl(),
          footprintCompositionSection(option)
        ]));
        return;
      }
      residentsField = U.numberField({ key: 'residents', label: '核算人数', unit: '人', value: input.residents, min: 1, max: Simple.MAX_RESIDENTS, integer: true, debounceMs: 300, onChange: onResidents });
      const useReference = U.button({ text: '用底表人口', icon: 'reset', kind: 'link', size: 'sm', class: 'srg-use-reference', attrs: { 'data-role': 'simple-use-reference' }, onClick: () => { residentsField.setValue(ref.population); onResidents({ ok: true, value: ref.population }); } });

      const foodSliders = Simple.PERSONAL_FOOD_KEYS.map((key) => U.slider({
        key,
        label: FOOD_LABELS[key],
        min: 0, max: FOOD_MAX, step: FOOD_STEP,
        value: input.personal[key],
        format: (v) => `${Number(v).toFixed(1)} 倍`,
        ticks: [[0, '0'], [1, '1×'], [2, '2×'], [3, '3×']],
        onInput: onSlide((v) => ({ [key]: Number(v.toFixed(1)) }))
      }).node);

      const dailyCommute = U.choiceCards({
        key: 'commute',
        label: '日常代步',
        value: input.personal.commute,
        onChange: (v) => { if (setPersonal({ commute: v })) refreshNow(); },
        options: K.OPTIONS.commute.map(([v, t]) => ({ value: v, title: t, icon: COMMUTE_ICONS[v] }))
      });
      const longTravel = U.choiceCards({
        key: 'longMode',
        label: '远程代步',
        value: input.personal.longMode,
        onChange: (v) => { if (setPersonal({ longMode: v })) refreshNow(); },
        options: Simple.LONG_MODE_OPTIONS.map((o) => ({ value: o.value, title: o.label, icon: o.icon }))
      });

      const elecIdx = LEVELS.findIndex((l) => l.id === K.electricityLevel(input.personal.monthlyKWh).id);
      const power = U.slider({ key: 'monthlyKWh', label: '家庭用电', min: 0, max: LEVELS.length - 1, step: 1, value: elecIdx, format: (i) => `${LEVELS[i].label} · ${Math.round(LEVELS[i].monthlyKWh)}度/月`, ticks: LEVELS.map((l, i) => [i, l.label]), tickButtons: true, onInput: onSlide((i) => ({ monthlyKWh: LEVELS[i].monthlyKWh })) });

      const waterIdx = WATER_LEVELS.findIndex((l) => l.id === Simple.waterLevel(input.personal.monthlyWaterM3).id);
      const water = U.slider({ key: 'monthlyWaterM3', label: '家庭用水', min: 0, max: WATER_LEVELS.length - 1, step: 1, value: waterIdx, format: (i) => `${WATER_LEVELS[i].label} · ${WATER_LEVELS[i].monthlyWaterM3}吨/月`, ticks: WATER_LEVELS.map((l, i) => [i, l.label]), tickButtons: true, onInput: onSlide((x) => ({ monthlyWaterM3: WATER_LEVELS[x].monthlyWaterM3 })) });

      const curPolicy = Simple.normalizeCityPolicy(input.policy);
      const policySliders = Simple.CITY_POLICY_DEFS.map((def) => U.slider({
        key: def.id,
        label: def.label,
        min: def.min, max: def.max, step: def.step,
        value: curPolicy[def.id],
        format: (v) => `${def.id === 'ecoRestorePct' ? '+' : '-'}${Math.round(v)}${def.unit}`,
        ticks: [[def.min, `${def.min}${def.unit}`], [def.max, `${def.max}${def.unit}`]],
        onInput: onPolicySlide(def.id)
      }).node);

      const presetBtns = el('div', { class: 'srg-preset-btns' }, Simple.CITY_POLICY_PRESETS.map((pr) => el('button', {
        type: 'button',
        class: 'btn btn-sm btn-ghost',
        onclick: () => applyCityPreset(pr),
        text: pr.label
      })));

      const personalSection = el('div', { class: 'srg-sec' }, [
        el('div', { class: 'srg-sec-head' }, [el('h3', { class: 'srg-sec-title', text: '居民生活调整' })]),
        el('div', { class: 'srg-food-row' }, foodSliders),
        el('div', { class: 'srg-controls-bottom' }, [dailyCommute.node, longTravel.node, power.node, water.node])
      ]);

      const policySection = el('div', { class: 'srg-sec srg-sec-city' }, [
        el('div', { class: 'srg-sec-head' }, [el('h3', { class: 'srg-sec-title', text: '城市基础转型（政策情景）' }), presetBtns]),
        el('div', { class: 'srg-policy-grid' }, policySliders)
      ]);

      form.appendChild(el('section', { class: 'card srg-card srg-top-panel' }, [
        el('div', { class: 'srg-meta-strip' }, [
          city.node,
          year.node,
          el('div', { class: 'srg-residents-compact' }, [residentsField.node, useReference]),
          el('div', { class: 'srg-overview' }, [efHero, el('div', { class: 'srg-parts-inline', role: 'group', 'aria-label': '教学情景生态足迹 EF 总量：城市基础和个人可调' }, [baseSlot, personalSlot])])
        ]),
        displayBasisControl(),
        footprintCompositionSection(option),
        personalSection,
        policySection
      ]));
    }
    /** 先讲区域足迹本身：城市年份下方展示文献刊载的人均足迹六类构成，承载力留给后面的结果区 */
    function footprintCompositionSection(option) {
      const data = Simple.publishedFootprint(input.city, input.year);
      const titleId = U.nextId('srg-comp-title');
      const section = (title, kids) => el('section', { class: 'srg-sec srg-sec-footprint', 'data-role': 'simple-footprint-composition', 'data-accounting-basis': data ? data.accounting.basis : 'missing-published-table', 'aria-labelledby': titleId }, [
        el('div', { class: 'srg-sec-head' }, [el('h3', { class: 'srg-sec-title', id: titleId, text: title }), data ? el('span', { class: 'srg-comp-source', title: data.source, text: data.citation }) : null]),
        ...kids
      ]);
      if (!data) return section(`${option.name} ${input.year} · 人均生态足迹构成`, [el('p', { class: 'srg-comp-missing', text: '该年份只有土地底表，暂无文献刊载的分项人均足迹。' })]);
      const max = data.items[0].value;
      let bioRank = 0;
      const rows = data.items.map((item) => {
        const tone = item.land === 'carbon' || item.land === 'built' ? 'energy' : `bio-${Math.min(3, ++bioRank)}`;
        return el('li', { class: 'srg-comp-row', 'data-land': item.land, 'data-tone': tone, style: `--srg-comp-w:${(item.value / max).toFixed(4)}` }, [
          el('span', { class: 'srg-comp-label', text: item.label }),
          el('span', { class: 'srg-comp-track' }, [
            el('span', { class: 'srg-comp-bar', 'aria-hidden': 'true' }),
            el('strong', { class: 'srg-comp-value', text: fmt(item.value, 3) }),
            el('span', { class: 'srg-comp-share', text: pct(item.share) })
          ])
        ]);
      });
      return section(`${data.name} ${data.year} · 论文原表人均生态足迹构成（约 ${fmt(data.total, 3)} gha/人·年）`, [
        U.notice('warn', '论文原表 · 独立口径（人均）', `${data.citation}；原表已做表内算术校验，未用当前模型重算，也不等于完整底层复现。本图为论文人均值，不随核算人数或个人、政策参数变化；与同页互动估算（中国 ${input.year} 年账户教学情景）的方法、地区边界和参数版本不同，不可直接相减。`),
        el('ol', { class: 'srg-comp-list', 'data-chart': 'footprint-composition' }, rows),
        el('p', { class: 'srg-comp-takeaway', text: `${data.leading.labels.join(' + ')} 合计约 ${pct(data.leading.share)}，是人均生态足迹的主要来源。` })
      ]);
    }
    function resetAll() {
      const before = cloneInput(), next = restore(null);
      input = { ...next.input, policy: { ...Simple.DEFAULT_CITY_POLICY } }; residentsError = null; live.textContent = ''; renderForm(); refreshNow();
      notify('已恢复默认设置。', { action: { label: '撤销', run: () => { input = before; residentsError = null; renderForm(); refreshNow(); } } });
    }

    function statusBanner(r) {
      if (r.balance.status === 'unknown') return el('div', { class: 'srg-status is-unknown', 'data-status': 'unknown' }, [
        el('span', { class: 'srg-status-icon' }, [icon('alert')]),
        el('div', { class: 'srg-status-main' }, [el('span', { class: 'srg-status-label', text: r.labels.unknown }), el('p', { text: `完整 BC 或必要分项缺失，不判断赤字或盈余。已知 BC 小计 ${ghaText(r.bc.known_gha)} gha/年；${r.bc.missing.join('、')}。` })])
      ]);
      const deficit = r.balance.status === 'deficit';
      return el('div', { class: 'srg-status ' + (deficit ? 'is-deficit' : 'is-surplus'), 'data-status': r.balance.status }, [
        el('span', { class: 'srg-status-icon' }, [icon(deficit ? 'alert' : 'check')]),
        el('div', { class: 'srg-status-main' }, [
          el('span', { class: 'srg-status-label', text: deficit ? r.labels.deficit : r.labels.surplus }),
          el('div', { class: 'srg-status-value' }, [el('strong', { 'data-metric': 'balance', text: ghaText(r.balance.absolute_gha) }), el('span', { text: 'gha/年' })]),
          el('p', { text: `${r.balance.label}：总足迹 EF ${deficit ? '超过' : '低于'}扣除 12% 后的承载力 BC；人均${deficit ? '赤字' : '盈余'} ${fmt(Math.abs(r.balance.value_per_capita), 3)} gha。` })
        ])
      ]);
    }

    /** 图 1：六类土地供需对照（EF vs BC），沿用生态足迹示意图并在六类框内叠加 EF/BC 对照 */
    function supplyDemandCard(items, local) {
      const title = `六类土地供需对照（EF vs BC · ${local ? '当地账户' : '教学情景'}）`;
      if (EF.footprintDiagram) {
        return EF.footprintDiagram.make({ variant: 'supplyDemand', items, ghaText, title });
      }
      return U.card({ title, icon: 'globe', class: 'srg-chart-card srg-sd-diagram' }, []);
    }

    /** 图 2：能源足迹 · 全市分项构成（纯 SVG 环形饼图，仅展示全市能源 4 项） */
    function energyChartCard(energyModel, accountYear) {
      const items = energyModel.items || [];
      const colors = ENERGY_COLORS;
      const size = 200, cx = 100, cy = 100, rOut = 82, rIn = 44;
      const total = items.reduce((s, it) => s + (it.value > 0 ? it.value : 0), 0);
      const svg = svgEl(doc, 'svg', { viewBox: `0 0 ${size} ${size}`, class: 'econ-pie-svg', role: 'img', 'aria-label': '能源足迹全市分项构成' });
      let angle = -Math.PI / 2;
      const polar = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      items.forEach((it, idx) => {
        if (!(it.value > 0) || !(total > 0)) return;
        const sweep = (it.value / total) * Math.PI * 2;
        const a0 = angle, a1 = angle + sweep;
        angle = a1;
        const color = colors[idx % colors.length];
        if (sweep >= Math.PI * 1.999) {
          svg.appendChild(svgEl(doc, 'circle', { cx, cy, r: (rOut + rIn) / 2, fill: 'none', style: `stroke:${color}`, 'stroke-width': rOut - rIn }));
        } else {
          const [x0, y0] = polar(rOut, a0), [x1, y1] = polar(rOut, a1);
          const [x2, y2] = polar(rIn, a1), [x3, y3] = polar(rIn, a0);
          const large = sweep > Math.PI ? 1 : 0;
          const d = `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z`;
          svg.appendChild(svgEl(doc, 'path', { d, style: `fill:${color};stroke:var(--surface)`, 'stroke-width': '1.5' }));
        }
      });
      svg.appendChild(svgEl(doc, 'text', { x: cx, y: cy - 3, 'text-anchor': 'middle', class: 'econ-pie-center-val' }, ghaText(total)));
      svg.appendChild(svgEl(doc, 'text', { x: cx, y: cy + 14, 'text-anchor': 'middle', class: 'econ-pie-center-lbl' }, '全市能源(gha)'));

      const legend = el('ul', { class: 'econ-pie-legend' }, items.map((it, idx) => {
        const share = total > 0 && it.value > 0 ? it.value / total : 0;
        return el('li', null, [
          el('span', { class: 'econ-swatch', style: `background:${colors[idx % colors.length]}` }),
          el('span', { class: 'econ-leg-name', text: it.label }),
          el('span', { class: 'econ-leg-val', text: `${ghaText(it.value)} gha（${(share * 100).toFixed(1)}%）` })
        ]);
      }));
      return U.card({
        title: '能源足迹 · 全市分项构成（教学情景）',
        icon: 'bolt',
        sub: `与顶部 EF 同属中国 ${accountYear} 账户基准情景；不是论文原表分项。`,
        class: 'srg-chart-card'
      }, [
        el('div', { class: 'econ-pie-wrap', 'data-chart': 'energy' }, [svg, legend])
      ]);
    }

    /** 图 3：生态赤字来源占比（SVG 环形饼图） */
    function deficitPieCard(items, mode, local) {
      if (mode === 'incomplete' || !items.length) return U.card({ title: '差额构成待补', icon: 'layers', class: 'srg-chart-card' }, [U.notice('warn', null, '完整土地或需求分项缺失，不绘制零值赤字构成。')]);
      const size = 200, cx = 100, cy = 100, rOut = 82, rIn = 44;
      const total = items.reduce((s, it) => s + (it.value || 0), 0);
      const svg = svgEl(doc, 'svg', { viewBox: `0 0 ${size} ${size}`, class: 'econ-pie-svg', role: 'img', 'aria-label': '生态赤字来源占比' });
      let angle = -Math.PI / 2;
      const polar = (r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      items.forEach((it) => {
        if (!(it.value > 0) || !(total > 0)) return;
        const sweep = (it.value / total) * Math.PI * 2;
        const a0 = angle, a1 = angle + sweep;
        angle = a1;
        const color = LAND_COLORS[it.land] || LAND_COLORS.carbon;
        if (sweep >= Math.PI * 1.999) {
          svg.appendChild(svgEl(doc, 'circle', { cx, cy, r: (rOut + rIn) / 2, fill: 'none', style: `stroke:${color}`, 'stroke-width': rOut - rIn }));
        } else {
          const [x0, y0] = polar(rOut, a0), [x1, y1] = polar(rOut, a1);
          const [x2, y2] = polar(rIn, a1), [x3, y3] = polar(rIn, a0);
          const large = sweep > Math.PI ? 1 : 0;
          const d = `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${rOut} ${rOut} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} L ${x2.toFixed(2)} ${y2.toFixed(2)} A ${rIn} ${rIn} 0 ${large} 0 ${x3.toFixed(2)} ${y3.toFixed(2)} Z`;
          svg.appendChild(svgEl(doc, 'path', { d, style: `fill:${color};stroke:var(--surface)`, 'stroke-width': '1.5' }));
        }
      });
      svg.appendChild(svgEl(doc, 'text', { x: cx, y: cy - 3, 'text-anchor': 'middle', class: 'econ-pie-center-val' }, ghaText(total)));
      svg.appendChild(svgEl(doc, 'text', { x: cx, y: cy + 14, 'text-anchor': 'middle', class: 'econ-pie-center-lbl' }, mode === 'deficit' ? '超载合计(gha)' : '总足迹(gha)'));

      const legend = el('ul', { class: 'econ-pie-legend' }, items.map((it) => el('li', null, [
        el('span', { class: 'econ-swatch', style: `background:${LAND_COLORS[it.land] || LAND_COLORS.carbon}` }),
        el('span', { class: 'econ-leg-name', text: it.label }),
        el('span', { class: 'econ-leg-val', text: `${ghaText(it.value)} gha（${(it.share * 100).toFixed(1)}%）` })
      ])));
      const isDef = mode === 'deficit', scope = local ? '当地账户' : '教学情景';
      return U.card({
        title: isDef ? `生态赤字来源占比（${scope}）` : `生态足迹构成占比（${scope}）`,
        icon: 'layers',
        sub: local ? '仅在当前当地消费账户内分解，不与论文原表或全国补缺混合计算。' : '仅在当前教学情景内分解，不与论文原表混合计算。',
        class: 'srg-chart-card'
      }, [
        el('div', { class: 'econ-pie-wrap', 'data-chart': 'deficit-pie' }, [svg, legend])
      ]);
    }

    function fillResults(target) {
      if (residentsError) target.appendChild(U.notice('warn', '核算人数无效', `${residentsError} 右侧保持上次有效结果。`));
      if (computeError) target.appendChild(U.notice('bad', '无法估算', computeError));
      if (!result) return;
      const r = result, efNode = el('strong', { 'data-metric': 'ef', text: ghaText(r.ef.gha) }), local = r.ef.basis === 'local', adjusted = r.ef.basis === 'local-adjusted', orchard = r.bc.areaEstimates.orchard;
      const orchardConfidence = orchard ? ({ high: '高', medium: '中等', low: '低' }[orchard.confidence] || orchard.confidence) : null;
      const orchardNote = orchard && orchard.note ? orchard.note.replace(/[。；;]+$/, '') : '';
      const orchardText = orchard ? `其中园地 ${orchard.value.toLocaleString('zh-CN')} 公顷为 ${orchard.dataYear} 年数据、${orchardConfidence}可信度的估算值${orchardNote ? `；${orchardNote}` : ''}。` : '';
      const proxyYear = adjusted && r.local_intensity ? r.local_intensity.lands.carbon.proxyYear : null;
      target.appendChild(U.card({ title: local ? `${r.name} ${r.year} 年 · 当地消费账户足迹与承载力` : `${r.name} ${r.year} 年 · 足迹与承载力（当前参数教学情景）`, sub: local ? `${r.residents.toLocaleString('zh-CN')} 人；当地消费账户已完整登记，不再使用全国账户补缺。` : `${r.residents.toLocaleString('zh-CN')} 人；不是当地当年实测或历史重建。`, icon: 'globe', class: 'srg-summary srg-summary-compact' }, [
        el('div', { 'data-accounting-basis': r.accounting.basis }, [U.notice('info', r.ef.label, `总 EF = 人均 EF ${fmt(r.ef.per_capita, 3)} gha/人·年 × 核算人数 ${r.residents.toLocaleString('zh-CN')} 人 = ${ghaText(r.ef.gha)} gha/年；BC 使用所选地区土地底表与中国 ${r.accounting.biocapacityFactorYear} 年账户综合系数，不随人数虚增。${orchardText}${local ? '个人与政策调整不参与当地消费账户总 EF；论文原表与该当地账户不可直接比较。' : adjusted ? `人均 EF 已按当地食品、用电和建设用地活动量校正（碳校正借用龙岩 ${proxyYear} 年能耗/电耗比；全国人均为 ${fmt(r.national_reference.per_capita, 3)}）；论文原表与本情景不可直接比较。` : '当地已知分项未加入本总量，论文原表与本情景不可直接比较。'}`)]),
        statusBanner(r),
        el('div', { class: 'srg-kpis' }, [
          el('div', { class: 'kpi tone-blue', 'data-kpi': 'ef' }, [el('span', { class: 'kpi-k', text: r.labels.kpi }), el('span', { class: 'kpi-v' }, [efNode]), el('span', { class: 'kpi-u', text: 'gha/年' })]),
          el('div', { class: 'kpi tone-ok', 'data-kpi': 'bc' }, [el('span', { class: 'kpi-k', text: orchard ? '承载力 BC（扣 12%，含估算园地）' : '承载力 BC（扣 12%）' }), el('strong', { class: 'kpi-v', text: ghaText(r.bc.gha_deducted) }), el('span', { class: 'kpi-u', text: 'gha/年' })]),
          el('div', { class: 'kpi tone-blue', 'data-kpi': 'ef-per-capita' }, [el('span', { class: 'kpi-k', text: '人均 EF（每人每年）' }), el('strong', { class: 'kpi-v', text: fmt(r.ef.per_capita, 3) }), el('span', { class: 'kpi-u', text: 'gha/人·年' })]),
          el('div', { class: 'kpi tone-ok', 'data-kpi': 'bc-per-capita' }, [el('span', { class: 'kpi-k', text: orchard ? '人均 BC（扣 12%，含估算园地）' : '人均 BC（扣 12%）' }), el('strong', { class: 'kpi-v', text: fmt(r.bc.per_capita_deducted, 3) }), el('span', { class: 'kpi-u', text: 'gha/人·年' })])
        ]),
        r.base && r.personal ? el('div', { class: 'srg-parts' }, [
          el('div', { class: 'srg-parts-head' }, [el('strong', { text: '生态足迹 EF 构成（不是承载力）' }), el('span', { text: '城市基础 + 个人可调 = 总 EF' })]),
          U.stackedBar([{ label: '城市基础（自动估算）', value: r.base.gha, cls: 'c-fixed' }, { label: '个人可调部分', value: r.personal.gha, cls: 'c-food' }], `EF 构成：城市基础 ${ghaText(r.base.gha)} gha，个人可调 ${ghaText(r.personal.gha)} gha`),
          el('dl', { class: 'srg-parts-values' }, [
            el('div', { 'data-part': 'base' }, [el('dt', { text: '城市基础 EF' }), el('dd', null, [el('strong', { text: ghaText(r.base.gha) }), ' gha/年', el('small', { text: `人均 ${fmt(r.base.per_capita, 3)} gha` })])]),
            el('div', { 'data-part': 'personal' }, [el('dt', { text: '个人可调 EF' }), el('dd', null, [el('strong', { text: ghaText(r.personal.gha) }), ' gha/年', el('small', { text: `人均 ${fmt(r.personal.per_capita, 3)} gha` })])])
          ])
        ]) : null
      ]));

      const models = chartModel(r.charts);
      const energyModel = models.find((m) => m.key === 'energy');
      target.appendChild(el('div', { class: 'srg-charts-row srg-charts-asymmetric' }, [
        r.charts.supply_demand ? supplyDemandCard(r.charts.supply_demand, local) : null,
        el('div', { class: 'srg-charts-right' }, [
          energyModel && energyModel.items.length ? energyChartCard(energyModel, r.accounting.accountYear) : null,
          r.charts.deficit_share ? deficitPieCard(r.charts.deficit_share, r.charts.deficit_mode, local) : null
        ])
      ]));

      if (previousEf !== null && Math.abs(previousEf - r.ef.gha) > 1e-6) U.flash(efNode);
      previousEf = r.ef.gha;
    }
    function renderParts() {
      U.clear(efHero); U.clear(baseSlot); U.clear(personalSlot);
      const paper = input.displayBasis === DISPLAY_BASIS.paper ? Simple.publishedFootprint(input.city, input.year) : null;
      if (paper) {
        efHero.setAttribute('data-display-basis', DISPLAY_BASIS.paper);
        efHero.append(
          el('span', { class: 'srg-ef-hero-title' }, [el('span', { text: '生态足迹 EF' }), el('span', { class: 'srg-ef-hero-mode', text: '论文原表 · 人均' })]),
          el('span', { class: 'srg-ef-hero-value' }, [el('strong', { 'data-metric': 'primary-ef', text: fmt(paper.total, 3) }), el('span', { class: 'srg-ef-hero-unit', text: 'gha/人·年' })])
        );
        return;
      }
      if (!result) return;
      efHero.setAttribute('data-display-basis', DISPLAY_BASIS.scenario);
      efHero.append(
        el('span', { class: 'srg-ef-hero-title' }, [el('span', { text: '生态足迹 EF' }), el('span', { class: 'srg-ef-hero-mode', text: '互动估算 · 全市' })]),
        el('span', { class: 'srg-ef-hero-value' }, [el('strong', { 'data-metric': 'primary-ef', text: ghaText(result.ef.gha) }), el('span', { class: 'srg-ef-hero-unit', text: 'gha/年' })])
      );
      const parts = fillParts(result);
      if (!parts) return;
      baseSlot.append(el('span', { class: 'srg-chip', title: '教学情景生态足迹（EF）总量中的城市基础，不是承载力', text: `城市基础 EF ${ghaText(parts.base.gha)} gha/年` }));
      personalSlot.append(el('span', { class: 'srg-chip', title: '教学情景生态足迹（EF）总量中的个人可调部分，不是承载力', text: `个人可调 EF ${ghaText(parts.personal.gha)} gha/年` }));
    }
    function renderResult() {
      const top = pane.scrollTop, open = {};
      pane.querySelectorAll('details[data-key]').forEach((d) => { open[d.getAttribute('data-key')] = d.open; });
      const paperMode = input.displayBasis === DISPLAY_BASIS.paper;
      pane.hidden = paperMode;
      U.clear(pane); if (!paperMode) fillResults(pane);
      renderParts();
      pane.querySelectorAll('details[data-key]').forEach((d) => { const k = d.getAttribute('data-key'); if (k in open) d.open = open[k]; });
      pane.scrollTop = top;
    }
    function refresh() { renderResult(); publishNow(); }

    renderForm(); refreshNow();
    if (first.error) notify(first.error, { kind: 'warn' });
    return { publish: publishNow, refresh, getState: () => ({ input: cloneInput() }), getResult: () => result };
  }

  return { SAVE_KEY, CHARTS, FOOD_LABELS, COMMUTE_ICONS, restore, chartAxis, chartModel, fillParts, ghaText, mount };
}));
