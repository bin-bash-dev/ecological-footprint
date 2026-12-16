/* regional 页面：mount 接收明确依赖，不读取其他页面 DOM。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('../calc.js'), require('../cases.js'), require('../ui.js'), require('../store.js'), require('./helpers.js'), require('../core/economic_account.js'), require('../core/land.js'), require('./regional_extensions.js'));
  else { root.EF = root.EF || {}; root.EF.pages = root.EF.pages || {}; root.EF.pages.regional = factory(root.EF.params, root.EF.calc, root.EF.cases, root.EF.ui, root.EF.store, root.EF.pageHelpers, root.EF.core.economicAccount, root.EF.core.land, root.EF.pages.regionalExtensions); }
}(typeof self !== 'undefined' ? self : this, function (P, C, K, U, ST, H, EA, Land, RX) {
  'use strict';
  const { el, fmt, pct, icon } = U, clone = ST.clone;
  const LAND_META = Land.LAND_META, FLOW_TAGS = { bio: '生产', imports: '调入', exports: '调出' };
  const { pageHead, EQF_OPTS, YF_OPTS, YIELD_OPTS, GRID_OPTS, OCEAN_OPTS, validOpt, snapshotTable, staleBanner, errSet, oneOf } = H;
  function create(deps = {}) {
    const saved = deps.saved || {}, store = deps.store, publish = deps.publish || (() => {}), prefs = deps.prefs || {}, savePrefs = deps.savePrefs || (() => {});
    const personalSnapshot = deps.personalSnapshot || (() => null), goTo = deps.goTo || (() => {});
    const extensions = RX.create();
    /* 年度区域快照在发布前附上扩展指标；指定实测日结果由实测编辑器单独发布，不经过这里。 */
    const publishRegional = (result, input) => { extensions.attach(result, input); publish('regional', result, input); };

  // ================= 区域 =================
  const ROW_TPL = { product: 'grain', amount: null }, REGIONAL_DEF = { name: '', year: 2024, population: 100000, popType: '年末常住人口', bio: [{ product: 'grain', amount: null }, { product: 'vegetables', amount: null }, { product: 'meat', amount: null }], imports: [], exports: [], fuels: {}, electricity_kWh: null, gridFactor: 0.5306, boundary: 'terminal', builtUp_ha: null, areas: { crop: null, orchard: null, forest: null, grazing: null, fishing: null, built: null }, opts: { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' }, economic: { gdpValue_亿元: null, priceMode: 'current', baseYear: null, releaseStage: '', releaseId: '', publishedAt: '', sourceTitle: '', sourceUrl: '' } };
  const isHttpsUrl = EA.isHttpsUrl;
  let regional = (() => {
    const g = ST.mergeKnown(REGIONAL_DEF, saved.regional, { bio: ROW_TPL, imports: ROW_TPL, exports: ROW_TPL }), d = REGIONAL_DEF, pIds = new Set(P.PRODUCTS.map((x) => x.id)), fIds = new Set(P.FUELS.map((f) => f.id));
    for (const k of ['bio', 'imports', 'exports']) g[k] = g[k].filter((r) => pIds.has(r.product) && (r.amount === null || r.amount >= 0));
    for (const k in g.fuels) if (!fIds.has(k) || g.fuels[k] < 0) delete g.fuels[k];
    g.boundary = oneOf(g.boundary, ['primary', 'terminal'], d.boundary); g.opts.eqfSet = validOpt(g.opts.eqfSet, EQF_OPTS, d.opts.eqfSet); g.opts.yfSet = validOpt(g.opts.yfSet, YF_OPTS, d.opts.yfSet); g.opts.yieldSet = validOpt(g.opts.yieldSet, YIELD_OPTS, d.opts.yieldSet); g.opts.oceanMode = oneOf(g.opts.oceanMode, ['account', 'anthro'], d.opts.oceanMode);
    if (!(g.population > 0)) g.population = d.population;
    const e = g.economic;
    e.priceMode = oneOf(e.priceMode, ['current', 'constant'], d.economic.priceMode); e.releaseStage = oneOf(e.releaseStage, ['', 'initial', 'revised', 'final'], '');
    if (!(e.gdpValue_亿元 > 0)) e.gdpValue_亿元 = null;
    if (e.priceMode !== 'constant' || !Number.isInteger(e.baseYear)) e.baseYear = null;
    if (e.publishedAt && !EF.core.economicAccount.isIsoDate(e.publishedAt)) e.publishedAt = '';
    if (e.sourceUrl && !isHttpsUrl(e.sourceUrl)) e.sourceUrl = '';
    return g;
  })(), rErrors = {}, rLast = null, rCityValid = null, regionalScaleControl = null, regionalPeriodControl = null, observed;
  const PRESETS = [
    ['载入三明 2020 转录数据', () => { const d = K.SANMING, f = { ...d.energy, otherkerosene: d.energy.kerosene }; delete f.kerosene; return { ...clone(REGIONAL_DEF), name: '三明市', year: 2020, population: d.population.census2020, popType: '年末常住人口（七普）', bio: d.bio.map((b) => ({ ...b })), fuels: f, electricity_kWh: d.electricity_kWh, gridFactor: P.value('elec.co2.福建'), boundary: 'primary', builtUp_ha: d.land.built, areas: { crop: d.land.crop, orchard: d.land.orchard, forest: d.land.forest, grazing: d.land.grazing, fishing: d.land.waterDerived, built: d.land.built }, opts: { eqfSet: 'legacy-1999', yfSet: 'italy-1999', yieldSet: 'legacy-1990s', oceanMode: 'account' } }; }],
    ['载入三明 2023 土地底表', () => { const d = K.SANMING2023; return { ...clone(REGIONAL_DEF), name: '三明市', year: 2023, population: d.population, popType: '2025 年末常住人口（跨年参照）', bio: [], builtUp_ha: d.areas.built, areas: { crop: d.areas.crop, orchard: d.areas.orchard, forest: d.areas.forest, grazing: d.areas.grazing, fishing: null, built: d.areas.built } }; }],
    ['清空', () => ({ ...clone(REGIONAL_DEF), bio: [{ product: 'grain', amount: null }] })]
  ];

  function sixClassGuide() {
    const products = (land) => P.PRODUCTS.filter((x) => x.land === land).map((x) => x.name).join('、');
    const rows = [
      ['crop', `生物资源产量：${products('crop')}`, '土地面积：耕地 + 园地'],
      ['forest', `生物资源产量：${products('forest')}`, '土地面积：林地（林产品与碳吸收共用，只计一次）'],
      ['grazing', `生物资源产量：${products('grazing')}（旧法未拆分饲料）`, '土地面积：草地'],
      ['fishing', `生物资源产量：${products('fishing')}`, '土地面积：水域'],
      ['built', '土地面积：建设用地（需求侧压占面积）', '土地面积：建设用地（承载力）'],
      ['carbon', '能源：分品种燃料或终端用电', '不适用（没有碳吸收地供给）']
    ];
    return el('div', { class: 'stack-col' }, [
      U.dataTable([{ label: '地类' }, { label: '需求在哪里填' }, { label: '供给在哪里填' }], rows.map(([land, demand, supply]) => [C.LAND_DISPLAY_NAMES[land], demand, supply]), { class: 'guide-table', label: '六类录入指引' }),
      el('p', { class: 'field-hint', text: '调入调出只调整生物资源的消费口径。某类确无产出请录入 0；没有该类数据行或数量留空都按缺项处理，不用 0 补缺；不需要的行请删除。' })
    ]);
  }
  function renderRegional(page) {
    U.clear(page); rErrors = {};
    const g = regional, pane = el('div', { class: 'split-result', id: 'regional-result', tabindex: '-1', 'aria-live': 'polite' }), changed = () => refreshRegional(pane), restore = (snap) => {
      regional = snap;
      if ((prefs.regionalScale || 'city') === 'country') {
        const input = regionalInput(regional); C.regionalSensitivity(input, cityOpts(regional.opts));
        rCityValid = { input: clone(input), opts: clone(regional.opts), draft: clone(regional) }; store.save('regional', regional);
      }
      renderRegional(page);
    };
    observed = deps.observationEditor('regional', pane, deps);
    regionalScaleControl = U.segmented({ field: '空间尺度', value: prefs.regionalScale || 'city', options: [['person', '城市人均'], ['city', '城市'], ['country', '国家（中国 2023）']], onChange: value => {
      prefs.regionalScale = value;
      if (value === 'country') prefs.regionalObserved = false;
      savePrefs(); syncRegionalLayout(); refreshRegional(pane, 'scale');
    } });
    regionalPeriodControl = observed.control(() => { syncRegionalLayout(); refreshRegional(pane, rLast ? 'period' : 'draft'); });
    const num = (obj, k, o) => U.numberField({ key: k, value: obj[k], optional: true, min: 0, debounceMs: 200, onChange: errSet(rErrors, (o.prefix || '') + k, (res) => { if (res.ok) obj[k] = res.value; changed(); }), ...o }).node;
    const prodOpts = P.PRODUCTS.map((x) => [x.id, `${x.name}（${x.unit}）`]);
    function rowList(list, key, addText) {
      const box = el('div', { class: 'row-list', 'data-list': key });
      const draw = () => {
        U.clear(box); for (const k in rErrors) if (k.startsWith(key + '.')) delete rErrors[k];
        if (!list.length) box.appendChild(el('p', { class: 'field-hint', text: '还没有数据行。' }));
        list.forEach((row, idx) => {
          const tag = el('span', { class: 'land-tag', id: U.nextId('land') });
          const syncTag = () => { const land = P.product(row.product).land; tag.setAttribute('data-land', land); tag.textContent = `${LAND_META[land].name} · ${FLOW_TAGS[key]}`; };
          const pr = U.selectField({ label: '产品', options: prodOpts, value: row.product, onChange: (v) => { row.product = v; syncTag(); changed(); } });
          const am = U.numberField({ label: '数量（kg 或 m³）', value: row.amount, optional: true, min: 0, placeholder: '数量（kg 或 m³）', debounceMs: 200, onChange: errSet(rErrors, `${key}.${idx}`, (res) => { if (res.ok) row.amount = res.value; changed(); }) });
          pr.select.setAttribute('aria-describedby', tag.id); syncTag();
          box.appendChild(el('div', { class: 'row-item' }, [el('div', { class: 'row-product' }, [pr.node, tag]), am.node, U.button({ icon: 'trash', kind: 'ghost', class: 'btn-icon', ariaLabel: `删除第 ${idx + 1} 行`, onClick: () => { list.splice(idx, 1); draw(); changed(); } })]));
        });
        box.appendChild(U.button({ text: addText, icon: 'plus', kind: 'ghost', size: 'sm', onClick: () => { list.push({ product: 'grain', amount: null }); draw(); changed(); const ins = box.querySelectorAll('input'); if (ins.length) ins[ins.length - 1].focus(); } }));
      };
      draw(); return box;
    }
    const fuelRows = P.FUELS.map((f) => { const inp = U.numberField({ label: f.name, value: g.fuels[f.id], optional: true, min: 0, debounceMs: 200, onChange: errSet(rErrors, 'fuel.' + f.id, (res) => { if (res.ok) { if (res.value === null) delete g.fuels[f.id]; else g.fuels[f.id] = res.value; } changed(); }) }); inp.node.querySelector('.field-label').classList.add('sr-only'); return [el('div', null, [el('span', { class: 'cell-title', text: f.name }), el('small', { class: 'cell-sub', text: '单位：' + f.unit })]), inp.node, el('small', { class: 'cell-sub', text: `${f.ncvEntry.value === null ? '低位发热量未查到' : fmt(f.ncvEntry.value, 3) + ' GJ/' + f.unit} · ${fmt(f.ccEntry.value, 1)} tC/TJ · 氧化率 ${fmt(f.oxEntry.value, 2)}` })]; });
    const econ = g.economic, econKey = (k) => 'economic.' + k;
    const econText = (k, label, hint) => U.textField({ label, value: econ[k], optional: true, hint, onChange: (v) => { econ[k] = v; changed(); } }).node;
    const econChecked = (k, label, isValid, message, o) => { const field = U.numberField({ key: econKey(k), label, value: econ[k], optional: true, debounceMs: 200, placeholder: o.placeholder, hint: o.hint, validate: (raw) => { const v = String(raw == null ? '' : raw).trim(); return !v ? { ok: true, value: '', message: '' } : isValid(v) ? { ok: true, value: v, message: '' } : { ok: false, value: v, message }; }, onChange: errSet(rErrors, econKey(k), (res) => { if (res.ok) econ[k] = res.value; changed(); }) }); field.input.setAttribute('inputmode', o.inputmode); return field.node; };
    const baseYearField = U.numberField({ key: econKey('baseYear'), label: '不变价基期', unit: '年', value: econ.baseYear, optional: true, integer: true, min: 1900, max: 2100, debounceMs: 200, hint: '仅不变价需要，且不能晚于核算年份', onChange: errSet(rErrors, econKey('baseYear'), (res) => { if (res.ok) econ.baseYear = res.value; changed(); }) });
    baseYearField.node.hidden = econ.priceMode !== 'constant';
    const economicSection = U.section({ id: 'economic', title: '经济数据（可选）', sub: 'GDP、价格口径、发布版本与来源', icon: 'database', open: econ.gdpValue_亿元 !== null || !!(econ.releaseId || econ.sourceTitle || econ.sourceUrl) }, [
      U.notice('info', null, '经济数据由用户提供，本项目未独立复核来源。任一字段缺失只列为经济缺项：GDP 不会按 0 计算，也不影响生态足迹结果。'),
      U.numberField({ key: econKey('gdpValue_亿元'), label: 'GDP', unit: '亿元', value: econ.gdpValue_亿元, optional: true, minExclusive: 0, debounceMs: 200, hint: '与核算年份同年的地区生产总值，须为正数', onChange: errSet(rErrors, econKey('gdpValue_亿元'), (res) => { if (res.ok) econ.gdpValue_亿元 = res.value; changed(); }) }).node,
      U.segmented({ field: '价格口径', value: econ.priceMode, options: [['current', '现价'], ['constant', '不变价']], onChange: (v) => { econ.priceMode = v; baseYearField.node.hidden = v !== 'constant'; if (v !== 'constant') { econ.baseYear = null; baseYearField.setValue(null); delete rErrors[econKey('baseYear')]; } changed(); } }).node,
      baseYearField.node,
      el('div', { class: 'row2' }, [U.selectField({ label: '发布阶段', options: [['', '未填写'], ['initial', '初步核算（initial）'], ['revised', '修订（revised）'], ['final', '最终核实（final）']], value: econ.releaseStage, onChange: (v) => { econ.releaseStage = v; changed(); } }).node, econText('releaseId', '发布版本号', '公报或数据库的版本标识')]),
      econChecked('publishedAt', '发布日期', (v) => EF.core.economicAccount.isIsoDate(v), '发布日期需为有效的 YYYY-MM-DD 日期', { placeholder: 'YYYY-MM-DD', inputmode: 'text', hint: 'ISO 日期，例如 2024-03-20' }),
      econText('sourceTitle', '来源标题'),
      econChecked('sourceUrl', '来源 URL', isHttpsUrl, '来源 URL 需为 https:// 开头的有效地址', { placeholder: 'https://', inputmode: 'url', hint: '仅接受 HTTPS 链接' })
    ]);
    const form = el('div', { class: 'split-form', id: 'regional-form' }, [
      U.section({ id: 'basic', title: '基本信息', sub: '名称、年份、人口与预置数据', icon: 'map', open: true }, [
        el('div', { class: 'row2' }, [U.textField({ label: '区域名称', value: g.name, onChange: (v) => { g.name = v; changed(); } }).node, num(g, 'year', { label: '核算年份', integer: true, min: 1900, max: 2100 })]),
        U.numberField({ key: 'population', label: '人口', unit: '人', value: g.population, minExclusive: 0, debounceMs: 200, hint: '一个数全用；' + g.popType, onChange: errSet(rErrors, 'population', (res) => { if (res.ok) g.population = res.value; changed(); }) }).node,
        U.segmented({ field: '人口口径', value: g.popType, options: [['年末常住人口', '年末常住人口'], ['年平均人口', '年平均人口'], ...(!['年末常住人口', '年平均人口'].includes(g.popType) ? [[g.popType, g.popType]] : [])], onChange: (v) => { g.popType = v; changed(); } }).node,
        el('div', { class: 'field' }, [el('span', { class: 'field-label', text: '预置数据' }), el('div', { class: 'page-actions' }, PRESETS.map(([lb, make]) => U.button({ text: lb, kind: 'ghost', size: 'sm', onClick: () => { const snap = Object.keys(rErrors).length && rCityValid ? clone(rCityValid.draft) : clone(regional); regional = make(); renderRegional(page); U.toast(`已${lb}。`, { action: { label: '撤销', run: () => restore(snap) } }); } }))), el('span', { class: 'field-hint', text: '载入或清空会覆盖当前输入，可在提示中撤销。' })])
      ]),
      U.section({ id: 'guide', title: '六类录入指引', sub: '需求六类、供给五类分别在哪里填', icon: 'layers' }, [sixClassGuide()]),
      U.section({ id: 'bio', title: '生物资源产量（需求 · 生产）', sub: '每行标出产品地类；数量留空的行列为缺项，确无产量填 0，不需要的行请删除', icon: 'leaf', open: true }, [rowList(g.bio, 'bio', '添加一行')]),
      U.section({ id: 'trade', title: '调入 / 调出（需求 · 消费）', sub: '只调整生物资源；各行数量齐全后才给消费口径', icon: 'layers', open: g.imports.length > 0 || g.exports.length > 0 }, [el('h4', { class: 'subhead', text: '调入' }), rowList(g.imports, 'imports', '添加调入行'), el('h4', { class: 'subhead', text: '调出' }), rowList(g.exports, 'exports', '添加调出行')]),
      U.section({ id: 'energy', title: '能源（需求 · 碳足迹）', sub: '口径、电力与分品种燃料；碳吸收地没有供给', icon: 'bolt', open: true }, [U.segmented({ field: '能源口径', value: g.boundary, options: [['primary', '一次能源口径'], ['terminal', '终端口径']], hint: '一次能源口径含发电用燃料，电力不再单计；终端口径只计终端化石燃料，电力按排放因子计。两者同时给会重复计算。', onChange: (v) => { g.boundary = v; changed(); } }).node, U.selectField({ label: '电网因子（kgCO₂/kWh）', options: GRID_OPTS, value: String(g.gridFactor), onChange: (v) => { g.gridFactor = parseFloat(v); changed(); } }).node, num(g, 'electricity_kWh', { label: '用电量', unit: 'kWh', hint: '终端口径必填；一次能源口径下会被忽略并提示' }), U.disclosure(`分品种燃料（${P.FUELS.length} 种，含未查到热值的品种）`, 'flame', [U.dataTable([{ label: '燃料' }, { label: '数量' }, { label: '热值 · 含碳量 · 氧化率' }], fuelRows, { class: 'fuel-table', label: '分品种燃料' })], Object.keys(g.fuels).length > 0)]),
      U.section({ id: 'land', title: '土地面积（供给五类，hm²）', sub: '无该地类填 0，未知留空。耕地和园地分开填写。', icon: 'globe', open: true }, [el('div', { class: 'row3' }, [num(g.areas, 'crop', { label: '耕地', prefix: 'area.' }), num(g.areas, 'orchard', { label: '园地（并入耕地）', prefix: 'area.' }), num(g.areas, 'forest', { label: '林地', prefix: 'area.' })]), el('div', { class: 'row3' }, [num(g.areas, 'grazing', { label: '草地', prefix: 'area.' }), num(g.areas, 'fishing', { label: '水域（渔场/内陆水域）', prefix: 'area.' }), num(g.areas, 'built', { label: '建设用地（承载力）', prefix: 'area.' })]), num(g, 'builtUp_ha', { label: '建设用地（需求侧压占面积）', hint: '缺省时列为缺项，不填零' })]),
      economicSection,
      U.section({ id: 'assumptions', title: '参数与假设', sub: '均衡因子、产量因子、单产、海洋吸收', icon: 'sliders' }, [['均衡因子集', EQF_OPTS, 'eqfSet'], ['产量因子集', YF_OPTS, 'yfSet', '选“账户隐含全球公顷/公顷”时不再乘均衡因子'], ['世界单产集', YIELD_OPTS, 'yieldSet'], ['海洋吸收份额口径', OCEAN_OPTS, 'oceanMode']].map(([lb, opts, k, hint]) => U.selectField({ label: lb, options: opts, value: g.opts[k], hint, onChange: (v) => { g.opts[k] = v; changed(); } }).node))
    ]);
    const layout = el('div', { class: 'split' }, [form, observed.node, pane]);
    function syncRegionalLayout() {
      const country = prefs.regionalScale === 'country';
      form.hidden = country || prefs.regionalObserved; observed.node.hidden = !prefs.regionalObserved || country;
      const observedButton = regionalPeriodControl.node.querySelector('[data-value=observed]');
      observedButton.disabled = country; observedButton.title = country ? '国家账户仅有年度数据。' : '';
      layout.className = country ? 'stack-col' : 'split';
    }
    page.append(pageHead('区域', '个人—城市—国家生态足迹', '城市同屏给全市总量与城市人均；本人列取个人问卷最近有效结果；国家用中国 2023 账户。缺项不填零。', [U.jumpButton(() => pane), regionalScaleControl.node, regionalPeriodControl.node]), layout);
    syncRegionalLayout();
    refreshRegional(pane);
  }
  const bcPerPerson = (res, land) => res.bc.percapita_by_land ? res.bc.percapita_by_land[land] : res.bc.gha_by_land[land] === null ? null : res.bc.gha_by_land[land] / res.population;
  function landNotice(res, period) {
    const names = res.bc.missing.map(key => key === 'areas.orchard' ? '园地' : C.LAND_NAMES[key.slice(6)]);
    const subtotal = res.bc.known_gha === null ? '' : `已知地类小计 ${fmt(EF.core.scale.valueForPeriod(res.bc.known_gha, period), period === 'day' ? 8 : 2)} gha/${period === 'day' ? '日' : '年'}。`;
    return U.notice('warn', '土地面积不完整', `缺少${names.join('、')}面积。${subtotal}暂不计算总承载力和赤字。无该地类请填 0。`);
  }
  const PRODUCTION_MISSING_LABELS = { bio: '生物资源数量', fuels: '一次能源用量', electricity: '终端用电量', builtUp_ha: '建设用地压占面积' };
  const productionMissingLabel = (key) => {
    if (PRODUCTION_MISSING_LABELS[key]) return PRODUCTION_MISSING_LABELS[key];
    if (key.startsWith('bio.') && LAND_META[key.slice(4)]) return LAND_META[key.slice(4)].name + '产品（没有数据行）';
    if (key.startsWith('fuels.') && P.fuel(key.slice(6))) return P.fuel(key.slice(6)).name + '用量（未填）';
    return P.product(key) ? P.product(key).name + '数量（该行未填）' : key;
  };
  const TRADE_FLOW_LABELS = { bioImports: '调入', bioExports: '调出' };
  const tradeGaps = (res) => (res.coverage && res.coverage.missing ? res.coverage.missing : []).filter((key) => /^bio(Imports|Exports)\./.test(key));
  const tradeGapLabel = (key) => { const dot = key.indexOf('.'), product = P.product(key.slice(dot + 1)); return TRADE_FLOW_LABELS[key.slice(0, dot)] + (product ? product.name : key.slice(dot + 1)); };
  function appendRegionalNotices(node, res, period) {
    if (res.bc.missing.length) node.appendChild(landNotice(res, period));
    const keys = res.ef_production.missing, classGap = keys.some((key) => key.startsWith('bio.')), blankRow = keys.some((key) => !!P.product(key)), trade = tradeGaps(res);
    if (keys.length) node.appendChild(U.notice('warn', '生产足迹仅为已知项小计', `缺少${keys.map(productionMissingLabel).join('、')}，暂不判断赤字或盈余，也不计算压力倍数和经济强度。${classGap ? '某类确无产量请添加该类产品行并填 0。' : ''}${blankRow ? '数量留空的行列为缺项：确无产量填 0，不需要的行请删除。' : ''}`));
    if (trade.length) node.appendChild(U.notice('warn', '消费口径暂不可用', `${trade.map(tradeGapLabel).join('、')}数量未填，暂不给消费口径足迹和消费口径强度；确无调入调出请填 0，不需要的行请删除。`));
  }
  const regionalRows = (rows) => rows.map((row) => ({ ...row }));
  const cityOpts = (opts) => ({ ...opts, requireLandClasses: true });
  const regionalInput = (g) => ({ name: g.name, year: g.year, population: g.population, popType: g.popType,
    bio: regionalRows(g.bio), bioImports: regionalRows(g.imports), bioExports: regionalRows(g.exports),
    energy: { fuels: { ...g.fuels }, electricity_kWh: g.electricity_kWh, gridFactor: g.gridFactor, boundary: g.boundary },
    builtUp_ha: g.builtUp_ha, areas: { ...g.areas }, economic: { ...g.economic } });
  const ECON_MISSING_LABELS = { 'economic.gdpValue_亿元': 'GDP 数值', 'economic.priceMode': '价格口径', 'economic.baseYear': '不变价基期', 'economic.releaseStage': '发布阶段', 'economic.releaseId': '发布版本号', 'economic.publishedAt': '发布日期', 'economic.sourceTitle': '来源标题', 'economic.sourceUrl': '来源 URL（HTTPS）', economic: '经济账户', gdp: '可用 GDP（数值、价格口径与基期一致）', ef: '生态足迹总量', bc: '承载力总量（面积待补时不计算差额强度）', ef_production: '生产口径足迹', ef_consumption: '消费口径足迹（未提供调入调出）', yearMismatch: 'GDP 年份与足迹年份不一致', regionMismatch: 'GDP 地域与足迹地域不一致', regionId: '区域标识', year: '核算年份', efBasis: '足迹口径' };
  const ECON_STAGES = { initial: '初步核算', revised: '修订', final: '最终核实' };
  const econMissingLabels = (keys) => [...new Set(keys.map((key) => ECON_MISSING_LABELS[key] || key))];
  const shownOrMissing = (value) => value === null || value === undefined || value === '' || value === 'missing' ? '缺失' : String(value);
  function economicCard(res, period, cityEconomic) {
    const econ = EF.core.scale.present(res, period).display.economic;
    if (!econ) return el('span', { hidden: true });
    const day = period === 'day', flow = day ? '日' : '年', isCity = !!cityEconomic || res.scale === 'city', first = econ.production;
    const shared = first.missing.filter((key) => econ.consumption.missing.includes(key));
    const basis = (key, title) => {
      const side = econ[key], metrics = side.metrics, unavailable = side.missing.includes('ef_' + key), own = side.missing.filter((item) => !shared.includes(item) && !(unavailable && item === 'ef'));
      return el('div', { class: 'econ-basis', 'data-econ-basis': key }, [
        el('h4', { class: 'subhead', text: title + (econ.defaultBasis === key ? '（默认口径）' : '') }),
        unavailable ? U.notice('warn', null, key === 'consumption' ? (res.ef_consumption || tradeGaps(res).length ? '消费口径足迹缺项，暂不可用；不回退生产口径。' : '未提供调入调出，消费口径不可用；不回退生产口径。') : '生产口径足迹不可用。') : null,
        U.kpiGrid([
          { k: '足迹强度 EF/GDP', v: fmt(metrics.footprintIntensity.value, 4), u: metrics.footprintIntensity.unit },
          { k: metrics.deficitIntensity.value === null ? '差额强度 (EF−BC)/GDP（待补）' : side.deficitLabel + '强度 (EF−BC)/GDP', v: fmt(metrics.deficitIntensity.value, 4), u: metrics.deficitIntensity.unit + (side.deficitStatus === 'deficit' ? ' · 需求超过供给' : side.deficitStatus === 'surplus' ? ' · 供给有余' : ''), tone: metrics.deficitIntensity.value === null ? '' : side.deficitStatus === 'deficit' ? 'bad' : 'ok' },
          { k: '单位足迹经济产出 GDP/EF', v: fmt(metrics.economicOutputPerGha.value, 4), u: metrics.economicOutputPerGha.unit, tone: 'blue' }
        ]),
        el('p', { class: 'compare-note', 'data-econ-inputs': key, text: `输入流量（${day ? '年平均日' : '年度'}）：GDP ${fmt(side.inputs.gdp_亿元, 2)} 亿元/${flow}；EF ${fmt(side.inputs.ef_gha, 2)} gha/${flow}；BC ${fmt(side.inputs.bc_gha, 2)} gha/${flow}。` }),
        own.length ? U.notice('warn', title + '缺项', econMissingLabels(own)) : null
      ]);
    };
    const source = first.sources.gdp, url = source && source.url && isHttpsUrl(source.url) ? source.url : null;
    const publishedAt = (source && source.publishedAt) || (cityEconomic && cityEconomic.publishedAt) || null;
    const meta = [
      ['GDP 来源', source && source.title ? (url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: source.title + ' ↗' }) : source.title) : '缺失', source && source.publisher ? '（' + source.publisher + '）' : ''],
      ['发布阶段与版本', `${ECON_STAGES[first.gdpReleaseStage] || '缺失'} · ${shownOrMissing(first.gdpReleaseId)}`],
      ['发布日期', shownOrMissing(publishedAt)],
      ['价格口径', first.priceMode === 'constant' ? `不变价（基期 ${shownOrMissing(first.baseYear)}）` : first.priceMode === 'current' ? '现价' : '缺失'],
      ['足迹账户', first.accountEdition === 'regional-inventory' ? '当前城市清单' : shownOrMissing(first.accountEdition)],
      ['数据截止', isCity ? '不适用（用户提供数据）' : shownOrMissing(first.dataCutoffAt)],
      ['可信状态', first.estimated ? '估计值' : isCity ? '用户提供，未经本项目独立复核' : '官方发布值']
    ];
    const warnings = [...new Set([...first.warnings, ...econ.consumption.warnings])];
    return U.card({ title: '经济强度（GDP）', sub: '比率 = 年度足迹 ÷ 年度 GDP；年平均日只换算输入流量，比率不变', icon: 'database', class: 'econ-card' }, [
      shared.length ? U.notice('warn', '经济缺项（未用 0 或旧值填充）', econMissingLabels(shared)) : null,
      basis('production', '生产口径'),
      basis('consumption', '消费口径'),
      el('dl', { class: 'econ-meta' }, meta.flatMap(([term, value, extra]) => [el('dt', { text: term }), el('dd', null, [value, extra || null])])),
      warnings.length ? U.notice('info', '来源说明', warnings) : null,
      el('p', { class: 'compare-note', text: '生产口径差额是区域生产压力与本地供给之差，不等同于消费口径赤字；两种口径互不替代，缺数据时不判断赤字或盈余。' })
    ]);
  }
  const DECOUPLING_LABELS = { 'absolute-decoupling': '绝对脱钩', 'relative-decoupling': '相对脱钩', 'strong-decoupling': '强脱钩', 'weak-decoupling': '弱脱钩', 'expansive-coupling': '扩张耦合', 'expansive-negative-decoupling': '扩张负脱钩', 'strong-negative-decoupling': '强负脱钩', 'weak-negative-decoupling': '弱负脱钩', 'recessive-coupling': '衰退耦合', 'recessive-decoupling': '衰退脱钩', 'stable-pressure': '压力零增长' };
  const DECOUPLING_BASES = [['consumption', '消费口径'], ['production', '生产口径']], DECOUPLING_SCHEMES = [['directional', '方向方案'], ['tapio-2005', 'Tapio 2005']];
  const decouplingView = { basis: 'consumption', scheme: 'directional' };
  const labelOf = (pairs, key) => (pairs.find((item) => item[0] === key) || [])[1] || '—';
  const ghaText = (value) => U.isNum(value) ? Math.round(value).toLocaleString('zh-CN') : '—';
  const signedGhaText = (value) => !U.isNum(value) ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '±') + Math.round(Math.abs(value)).toLocaleString('zh-CN');
  const growthLinkLabel = (missingKey) => { const match = /^gdpGrowth:(\d+)->(\d+)$/.exec(missingKey); return match ? `${match[1]}→${match[2]} 官方实际增速` : missingKey; };
  function decouplingBody(decoupling) {
    const { basis, scheme } = decouplingView, result = decoupling[scheme] && decoupling[scheme][basis], config = decoupling.config, gaps = config.gapYears || [];
    if (!result) return [U.notice('warn', '脱钩结果缺失', '当前口径与方案没有核心结果。')];
    const gapByYear = new Map(gaps.map((gap) => [gap.year, gap.reason])), sources = (EF.economicAccounts && EF.economicAccounts.sources) || [];
    const sourceNode = (sourceId) => { const source = sources.find((item) => item.id === sourceId), url = source && isHttpsUrl(source.url) ? source.url : null; return source && source.title ? (url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: source.title + ' ↗' }) : source.title) : (sourceId || '缺失'); };
    const seriesRows = result.series.map((row) => ({ cls: gapByYear.has(row.year) ? 'is-gap' : null, cells: [String(row.year), ghaText(row.ef_gha), U.isNum(row.realGdpIndex) ? fmt(row.realGdpIndex, 4) : '—（缺失）', row.year === config.seriesStart ? '基年 = 1' : gapByYear.has(row.year) ? '缺口：' + gapByYear.get(row.year) : row.ef_gha === null ? 'EF 缺失' : ''] }));
    const pairRows = result.pairs.map((pair) => [`${pair.fromYear}→${pair.toYear}`, signedGhaText(pair.deltaEF_gha), pct(pair.gEF, 2), pct(pair.gGDP, 2), fmt(pair.elasticity, 3), DECOUPLING_LABELS[pair.classification] || '—']);
    const linkRows = result.pairs.map((pair) => [`${pair.fromYear}→${pair.toYear}`, `${shownOrMissing(pair.releaseId)} · ${ECON_STAGES[pair.releaseStage] || '缺失'}`, U.isNum(pair.baseYear) ? pair.baseYear + ' 年价格' : '—', shownOrMissing(pair.publishedAt), sourceNode(pair.sourceId), shownOrMissing(pair.dataCutoffAt)]);
    const gapText = gaps.map((gap) => `${gap.year} 年：${gap.reason}。该年 EF 保留，实量指数缺失，不生成 ${gap.year - 1}→${gap.year} 配对。`);
    const missing = result.missing.map(growthLinkLabel).filter((text) => !gaps.some((gap) => text.startsWith(`${gap.year - 1}→${gap.year}`))), warnings = result.warnings.filter((text) => !gaps.some((gap) => text.startsWith(`${gap.year - 1}→${gap.year}`)));
    return [
      gaps.length ? el('div', { 'data-decoupling-gap': gaps.map((gap) => gap.year).join(',') }, [U.notice('warn', '序列缺口（未用初步核算或旧值补齐）', gapText)]) : null,
      missing.length ? U.notice('info', '核心缺项', missing) : null,
      warnings.length ? U.notice('warn', '核心提示', warnings) : null,
      el('h4', { class: 'subhead', text: `国家总量序列（${labelOf(DECOUPLING_BASES, basis)}）` }),
      U.dataTable([{ label: '年份' }, { label: 'EF（gha，年度总量）', num: true }, { label: '实量指数（' + config.seriesStart + '=1）', num: true }, { label: '说明' }], seriesRows, { class: 'decoupling-table', wrapClass: 'decoupling-series', label: '脱钩序列' }),
      el('h4', { class: 'subhead', text: `年度对（${labelOf(DECOUPLING_SCHEMES, scheme)}）` }),
      U.dataTable([{ label: '期间' }, { label: 'ΔEF（gha）', num: true }, { label: 'EF 增长率 gEF', num: true }, { label: '实际 GDP 增长率 gGDP', num: true }, { label: '弹性', num: true }, { label: '状态' }], pairRows, { class: 'decoupling-table', wrapClass: 'decoupling-pairs', label: '脱钩年度对' }),
      el('p', { class: 'compare-note', text: scheme === 'directional' ? '方向方案只识别绝对脱钩与相对脱钩；“—”表示该方案不作判定（GDP 未增长或 EF 增速不低于 GDP 增速）。' : `Tapio 2005 八态与压力零增长；弹性 0.8、1.2 边界容差 ${result.classificationTolerance === null ? '—' : result.classificationTolerance}。` }),
      U.disclosure('实际增速链接版本与来源', 'book', [U.dataTable([{ label: '期间' }, { label: '发布版本' }, { label: '公告价格基期' }, { label: '发布日期' }, { label: '来源' }, { label: '数据截止' }], linkRows, { class: 'decoupling-table', wrapClass: 'decoupling-links', label: '实际增速链接' })]),
      el('dl', { class: 'econ-meta' }, [['当前口径', `${labelOf(DECOUPLING_BASES, basis)} · ${labelOf(DECOUPLING_SCHEMES, scheme)}`], ['足迹账户', shownOrMissing(result.accountEdition)], ['实际 GDP', result.realGdpMethod === 'official-yoy-chain' ? '逐年官方实际增速连乘（实量指数）' : shownOrMissing(result.realGdpMethod)], ['修订策略', result.revisionPolicy === 'latest-official-at-cutoff' ? '截止日前最新官方发布' : shownOrMissing(result.revisionPolicy)], ['数据截止', shownOrMissing(result.dataCutoffAt)]].flatMap(([term, value]) => [el('dt', { text: term }), el('dd', { text: value })])),
      el('p', { class: 'compare-note', text: '实量指数由逐年官方实际增速连乘得到，不是不变价 GDP 金额；各年公告价格基期不同，只用于增长率比较。EF 为年度总量，不随年平均日换算。' }),
      el('p', { class: 'compare-note', text: '强度（EF/GDP）下降或出现脱钩，不替代压力判断：压力仍看 EF 与承载力之比（见上方环境压力）。脱钩只描述方向与弹性，不代表政策因果。' })
    ];
  }
  function decouplingCard(res) {
    const decoupling = res.economic && res.economic.decoupling;
    if (!decoupling || !decoupling.config) return el('span', { hidden: true });
    const config = decoupling.config, body = el('div', { class: 'decoupling-body', 'aria-live': 'polite' });
    const renderBody = () => { U.clear(body); body.setAttribute('data-basis', decouplingView.basis); body.setAttribute('data-scheme', decouplingView.scheme); body.append(...decouplingBody(decoupling).filter(Boolean)); };
    const basisControl = U.segmented({ field: '足迹口径', options: DECOUPLING_BASES, value: decouplingView.basis, onChange: (value) => { decouplingView.basis = value; renderBody(); } });
    const schemeControl = U.segmented({ field: '分类方案', options: DECOUPLING_SCHEMES, value: decouplingView.scheme, onChange: (value) => { decouplingView.scheme = value; renderBody(); } });
    renderBody();
    return U.card({ title: `时间序列脱钩（${config.seriesStart}–${config.seriesEnd}）`, sub: '国家总量 EF 与官方实际增速链；gEF、gGDP、弹性与分类均来自核心计算', icon: 'database', class: 'decoupling-card' }, [
      el('div', { class: 'decoupling-controls', 'data-decoupling-controls': '' }, [basisControl.node, schemeControl.node]),
      body
    ]);
  }
  const SCENARIO_DEFAULT_DRAFT = { gdp: '0', ef: '0', limit: '' };
  const SCENARIO_FIELDS = [
    { key: 'gdp', prop: 'gdpDeltaPct', label: 'GDP 变化', hint: '相对 2023 年现价 GDP，必须大于 −100%', rule: { minExclusive: -100 } },
    { key: 'ef', prop: 'efDeltaPct', label: '消费口径 EF 变化', hint: '相对 2023 年消费口径 EF 总量，不小于 −100%', rule: { min: -100 } },
    { key: 'limit', prop: 'maxTotalEfIncreasePct', label: '总 EF 变化上限', optional: true, hint: '留空表示不设上限；填写时不小于 −100%', rule: { min: -100 } }
  ];
  /** 情景草稿只存在于本页内存：draft 为输入框原文，applied 为最近一次成功应用的三项假设，attempt 为最近一次失败的应用提示。 */
  const scenarioUi = { draft: { ...SCENARIO_DEFAULT_DRAFT }, applied: null, attempt: null };
  const scenarioCore = () => (typeof EF !== 'undefined' && EF.core && EF.core.scenario && typeof EF.core.scenario.evaluate === 'function' ? EF.core.scenario : null);
  const scenarioValidator = (field) => { const check = U.numberValidator({ label: field.label, optional: !!field.optional, ...field.rule }); return (raw) => { const res = check(raw); return res.ok || !/\d$/.test(res.message) ? res : { ...res, message: res.message.replace(/-(\d)/, '−$1') + '%' }; }; };
  function parseScenarioDraft(draft) {
    const assumptions = {}, invalid = [];
    for (const field of SCENARIO_FIELDS) { const res = scenarioValidator(field)(draft[field.key]); if (res.ok) assumptions[field.prop] = res.value; else invalid.push({ key: field.key, message: res.message }); }
    return invalid.length ? { ok: false, invalid } : { ok: true, assumptions };
  }
  const sameAssumptions = (a, b) => !!a && !!b && SCENARIO_FIELDS.every((field) => a[field.prop] === b[field.prop]);
  const DEFAULT_ASSUMPTIONS = parseScenarioDraft(SCENARIO_DEFAULT_DRAFT).assumptions;
  const signedPctPoint = (value) => !U.isNum(value) ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '±') + Math.abs(value).toFixed(2) + '%';
  const amountText = (value, digits) => U.isNum(value) ? value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—';
  const signedAmountText = (value, digits) => !U.isNum(value) ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '±') + amountText(Math.abs(value), digits);
  const DEFICIT_STATUS = { deficit: '赤字', balance: '平衡', surplus: '盈余' };
  const assumptionText = (a) => a ? `GDP ${signedPctPoint(a.gdpDeltaPct)}、EF ${signedPctPoint(a.efDeltaPct)}、总 EF 变化上限 ${a.maxTotalEfIncreasePct === null ? '未设' : signedPctPoint(a.maxTotalEfIncreasePct)}` : '—';
  function evaluateScenario(result, assumptions) {
    const core = scenarioCore(), consumption = result.economic && result.economic.consumption;
    if (!core) return { ok: false, kind: 'unavailable', messages: ['情景核心（EF.core.scenario）未加载，无法计算情景。'] };
    if (!consumption) return { ok: false, kind: 'unavailable', messages: ['缺少国家消费口径经济数据，无法建立情景。'] };
    let evaluation;
    try { evaluation = core.evaluate(consumption, { ...assumptions }); } catch (e) { return { ok: false, kind: 'invalid', messages: [e.message] }; }
    if (!evaluation || evaluation.validationStatus === 'invalid' || !evaluation.scenario || !evaluation.result) {
      const messages = evaluation ? [...(evaluation.errors || []), ...(evaluation.violations || [])] : [];
      return { ok: false, kind: 'invalid', messages: messages.length ? messages : ['核心判定该情景无效。'] };
    }
    return { ok: true, evaluation };
  }
  function attachScenario(result, input, assumptions) {
    const outcome = evaluateScenario(result, assumptions);
    if (outcome.ok) { result.economic.scenario = outcome.evaluation; input.scenario = { ...assumptions }; }
    return outcome;
  }
  function detachScenario(result, input) {
    if (result && result.economic) delete result.economic.scenario;
    if (input) delete input.scenario;
  }
  function scenarioResult(evaluation, period) {
    const base = evaluation.baseline, next = evaluation.scenario, delta = evaluation.result, limit = evaluation.constraints ? evaluation.constraints.maxTotalEfIncreasePct : null, violations = evaluation.violations || [];
    const deficitCell = (side) => `${amountText(side.deficit_gha, 0)} · ${DEFICIT_STATUS[side.deficitStatus] || '状态缺失'}`;
    const rows = [
      ['GDP（亿元，现价）', amountText(base.gdp_亿元, 2), amountText(next.gdp_亿元, 2), signedAmountText(delta.gdpDelta_亿元, 2), signedPctPoint(delta.gdpDeltaPct)],
      ['消费口径 EF（gha）', amountText(base.ef_gha, 0), amountText(next.ef_gha, 0), signedAmountText(delta.efDelta_gha, 0), signedPctPoint(delta.efDeltaPct)],
      ['足迹强度 EF/GDP（gha/万元）', amountText(base.intensity_ghaPer10kCNY, 4), amountText(next.intensity_ghaPer10kCNY, 4), signedAmountText(delta.intensityDelta_ghaPer10kCNY, 4), signedPctPoint(delta.intensityDeltaPct)],
      ['赤字 EF−BC（gha）', deficitCell(base), deficitCell(next), signedAmountText(delta.deficitDelta_gha, 0), '— 不报告']
    ];
    return el('div', { class: 'scenario-result', 'data-scenario': 'result', 'data-validation': evaluation.validationStatus }, [
      el('div', { class: 'scenario-violations', 'data-scenario': 'violation', 'data-count': String(violations.length) }, [violations.length
        ? U.notice('bad', `违反所填约束（${violations.length} 项）`, violations)
        : U.notice('info', '未触发所填约束', limit === null ? '未设置总 EF 变化上限，没有可检查的约束；这不表示情景已通过验证。' : `总 EF 变化未超过上限 ${signedPctPoint(limit)}；这不表示情景已通过验证。`)]),
      evaluation.errors && evaluation.errors.length ? U.notice('bad', '核心错误', evaluation.errors) : null,
      U.dataTable([{ label: '指标（年度总量）' }, { label: '基准 2023', num: true }, { label: '情景', num: true }, { label: '变化', num: true }, { label: '相对变化', num: true }], rows, { class: 'scenario-table', label: '情景基准与变化对比' }),
      el('dl', { class: 'econ-meta' }, [
        ['用户假设', assumptionText({ ...evaluation.changes, maxTotalEfIncreasePct: limit })],
        ['基准', '中国 2023 年度 · 消费口径 EF · 现价 GDP'],
        ['承载力', `保持基准 ${amountText(base.bc_gha, 0)} gha，不随情景变化`],
        ['赤字状态', `${DEFICIT_STATUS[base.deficitStatus] || '缺失'} → ${DEFICIT_STATUS[next.deficitStatus] || '缺失'}`],
        ['验证状态', evaluation.validationStatus === 'unverified' ? '未独立验证（unverified）' : shownOrMissing(evaluation.validationStatus)]
      ].flatMap(([term, value]) => [el('dt', { text: term }), el('dd', { text: value })])),
      evaluation.warnings && evaluation.warnings.length ? U.notice('warn', '核心提示', evaluation.warnings) : null,
      period === 'day' ? U.notice('info', '仍按年度显示', '当前为年平均日视图，但情景按年度总量计算，上表不做 ÷365 换算。') : null,
      el('p', { class: 'compare-note', text: '相对变化只在基准值大于 0 时计算，否则显示 —；赤字可能为零或变号，只报告绝对变化与赤字/平衡/盈余状态。' })
    ]);
  }
  function scenarioCard(res, period) {
    if (!res.economic || !res.economic.consumption) return el('span', { hidden: true });
    const appliedEvaluation = () => (res.economic.scenario && scenarioUi.applied ? res.economic.scenario : null);
    const status = el('p', { class: 'scenario-status', 'data-scenario': 'status' }), output = el('div', { class: 'scenario-output' });
    const controls = SCENARIO_FIELDS.map((field) => {
      const control = U.numberField({ key: 'scenario.' + field.key, label: field.label, unit: '%', value: scenarioUi.draft[field.key], optional: !!field.optional, hint: field.hint, validate: scenarioValidator(field), onChange: () => {} });
      control.input.setAttribute('data-scenario', field.key);
      control.input.addEventListener('input', () => { scenarioUi.draft[field.key] = control.input.value; if (scenarioUi.attempt) { scenarioUi.attempt = null; const stale = output.querySelector('.scenario-attempt'); if (stale) stale.remove(); } syncStatus(); });
      const check = control.validate(scenarioUi.draft[field.key]); if (!check.ok) control.setError(check.message);
      return { field, control };
    });
    function syncStatus() {
      const parsed = parseScenarioDraft(scenarioUi.draft), applied = appliedEvaluation() ? scenarioUi.applied : null;
      let state, text;
      if (!parsed.ok) { state = 'invalid'; text = applied ? '输入无效，不能应用；下方仍是上次有效结果，导出与打印不含当前草稿。' : '输入无效，不能应用；修正标红字段后再应用。'; }
      else if (applied && sameAssumptions(parsed.assumptions, applied)) { state = 'applied'; text = '已应用：下方结果与导出使用这组假设。'; }
      else if (applied) { state = 'pending'; text = '有未应用的修改：下方仍是上次应用的结果，按“应用情景”或 Enter 更新。'; }
      else if (sameAssumptions(parsed.assumptions, DEFAULT_ASSUMPTIONS)) { state = 'idle'; text = '尚未应用情景，基础结果与导出不含情景。'; }
      else { state = 'pending'; text = '有未应用的草稿：按“应用情景”或 Enter 后才计算，草稿不进入导出。'; }
      status.setAttribute('data-state', state); if (status.textContent !== text) status.textContent = text;
    }
    function renderOutput() {
      U.clear(output);
      const attempt = scenarioUi.attempt, evaluation = appliedEvaluation();
      if (attempt) output.appendChild(el('div', { class: 'scenario-attempt' }, [U.notice('bad', attempt.kind === 'unavailable' ? '情景未计算' : '未应用：输入无效', [...attempt.messages, evaluation ? `下方保留上次有效结果（${assumptionText(scenarioUi.applied)}）。` : '当前没有已应用的情景，基础结果未改变。'])]));
      if (evaluation) output.appendChild(scenarioResult(evaluation, period));
      syncStatus();
    }
    function apply() {
      if (!rLast || rLast.res !== res) return;
      const parsed = parseScenarioDraft(scenarioUi.draft);
      if (!parsed.ok) {
        scenarioUi.attempt = { kind: 'invalid', messages: parsed.invalid.map((item) => item.message) };
        for (const item of parsed.invalid) controls.find((c) => c.field.key === item.key).control.setError(item.message);
        renderOutput(); controls.find((c) => c.field.key === parsed.invalid[0].key).control.input.focus(); return;
      }
      const outcome = attachScenario(res, rLast.input, parsed.assumptions);
      if (!outcome.ok) { scenarioUi.attempt = { kind: outcome.kind, messages: outcome.messages }; renderOutput(); return; }
      scenarioUi.applied = { ...parsed.assumptions }; scenarioUi.attempt = null;
      publishRegional(res, rLast.input); renderOutput();
    }
    function reset() {
      if (rLast && rLast.res === res) detachScenario(res, rLast.input);
      scenarioUi.draft = { ...SCENARIO_DEFAULT_DRAFT }; scenarioUi.applied = null; scenarioUi.attempt = null;
      for (const { field, control } of controls) control.setValue(SCENARIO_DEFAULT_DRAFT[field.key]);
      if (rLast && rLast.res === res) publishRegional(res, rLast.input);
      renderOutput();
    }
    renderOutput();
    return U.card({ title: '总量外生情景（用户假设）', sub: '在中国 2023 年消费口径 EF 与现价 GDP 基准上，按输入的百分比变化计算；承载力不变', icon: 'sliders', class: 'scenario-card' }, [
      U.notice('warn', '用户假设，不是预测', 'GDP 与 EF 的变化幅度都是你输入的外生假设，本项目未独立验证（unverified）；不涉及产业、就业或投资，不表示应当采取的政策。'),
      el('form', { class: 'scenario-form', novalidate: true, 'aria-label': '情景假设', onsubmit: (event) => { event.preventDefault(); apply(); } }, [
        el('div', { class: 'scenario-fields' }, controls.map((c) => c.control.node)),
        el('div', { class: 'page-actions scenario-actions' }, [
          U.button({ text: '应用情景', icon: 'check', kind: 'primary', attrs: { type: 'submit', 'data-scenario': 'apply' } }),
          U.button({ text: '清除情景', icon: 'reset', kind: 'ghost', attrs: { 'data-scenario': 'reset' }, onClick: reset })
        ]),
        status
      ]),
      output
    ]);
  }
  function renderCountryResult(pane, res, period) {
    const view = EF.core.scale.present(res, period), display = view.display, unit = period === 'day' ? 'gha/人·日' : 'gha/人·年', periodValue = (value) => EF.core.scale.valueForPeriod(value, period), pressure = res.pressure;
    const perLand = (side, land) => side && side.percapita_by_land ? side.percapita_by_land[land] : null;
    const production = display.ef_production, consumption = display.ef_consumption, biocapacity = display.bc;
    pane.append(
      U.card({ title: '国家结果：中国（2023）', sub: 'NEFBA 2026 内置账户；国家压力默认使用消费口径', icon: 'map' }, [U.kpiGrid([{ k: '人均生产足迹', v: fmt(production.per_capita, period === 'day' ? 8 : 4), u: unit }, { k: '人均消费足迹', v: consumption ? fmt(consumption.per_capita, period === 'day' ? 8 : 4) : '—', u: unit }, { k: '人均承载力', v: fmt(biocapacity.per_capita, period === 'day' ? 8 : 4), u: unit }, { k: '压力倍数（消费 EF/BC）', v: fmt(pressure.pressure_ratio, 2), u: '需求 ÷ 承载力', tone: 'blue' }, { k: '消费口径赤字/盈余', v: fmt(periodValue(pressure.deficit_per_capita), period === 'day' ? 8 : 4), u: unit, tone: pressure.deficit_per_capita === null ? '' : pressure.deficit_per_capita > 0 ? 'bad' : 'ok' }]), el('p', { class: 'compare-note', text: view.presentation.label + '仅作展示转换；人口、比例和年度 canonical 结果不重复折算。' })]),
      U.card({ title: '六类供需（人均）', sub: '需求六类；承载力五类，碳吸收地供给不适用', icon: 'layers' }, [U.dataTable([{ label: '地类' }, { label: '生产足迹', num: true }, { label: '消费足迹', num: true }, { label: '承载力', num: true }], C.LANDS.map((land) => [C.LAND_DISPLAY_NAMES[land], fmt(perLand(production, land), period === 'day' ? 8 : 5), consumption ? fmt(perLand(consumption, land), period === 'day' ? 8 : 5) : '—', land === 'carbon' ? '不适用' : fmt(perLand(biocapacity, land), period === 'day' ? 8 : 5)]), { class: 'six-land-table', label: '国家六类供需' }), el('p', { class: 'compare-note', text: '森林承载力可服务林产品或碳吸收，但只计一次；碳吸收需求没有独立的碳吸收地供给。' })]),
      U.card({ title: '环境压力与账户核验', icon: 'globe' }, [U.kpiGrid([{ k: '碳足迹占比（生产）', v: pct(res.carbon_share), u: '碳吸收需求 ÷ 生产需求' }, { k: '消费口径碳占比', v: pct(pressure.carbon_share), u: '消费碳吸收 ÷ 消费总需求' }, { k: '人口', v: res.population.toLocaleString('zh-CN'), u: '人（不随日值换算）' }]), el('p', { class: 'compare-note', text: `公布值：生产 ${res.account.published.production_per_capita}、消费 ${res.account.published.consumption_per_capita}、承载力 ${res.account.published.biocap_per_capita} gha/人；完整分项和：生产 ${res.account.componentSums.production_per_capita}、消费 ${res.account.componentSums.consumption_per_capita}、承载力 ${res.account.componentSums.biocap_per_capita}。差异为账户舍入，不强行改平。` }), el('a', { href: res.account.url, target: '_blank', rel: 'noopener', text: '查看 NEFBA 2026 官方账户工作簿 ↗' })]),
      economicCard(res, period, null),
      scenarioCard(res, period),
      decouplingCard(res),
      extensionCard(res, period)
    );
    if (res.warnings.length) pane.appendChild(U.notice('warn', '口径与限制', res.warnings));
    if (res.coverage.missing.length) pane.appendChild(U.notice('bad', '账户缺项（未用 0 或旧值填充）', res.coverage.missing));
    if (res.account.documents) pane.appendChild(U.disclosure('权威定义与版本来源', 'book', [el('ul', null, res.account.documents.map((item) => el('li', null, [el('a', { href: item.url, target: '_blank', rel: 'noopener', text: item.title + ' ↗' })])))]));
    pane.appendChild(snapshotTable(res.params) || el('span', { hidden: true }));
  }
  function countryDecoupling() {
    const forScheme = (classificationScheme) => ({
      production: EF.core.decoupling.forNational(EF.economicAccounts, EF.core.national.nationalAccount, { efBasis: 'production', classificationScheme }),
      consumption: EF.core.decoupling.forNational(EF.economicAccounts, EF.core.national.nationalAccount, { efBasis: 'consumption', classificationScheme })
    });
    return { config: clone(EF.economicAccounts.decoupling), directional: forScheme('directional'), 'tapio-2005': forScheme('tapio-2005') };
  }
  function publishCountry(period) {
    const result = EF.core.footprintIntensity.attachEconomic(EF.core.national.nationalAccount({ country: 'china', year: 2023 }), EF.economicAccounts), input = { scale: 'country', country: 'china', year: 2023 };
    if (result.economic) result.economic.decoupling = countryDecoupling();
    result.pressure = EF.core.pressure.forRegional(result); result.presentation = { period };
    if (scenarioUi.applied && !attachScenario(result, input, scenarioUi.applied).ok) scenarioUi.applied = null;
    rLast = { res: result, sens: null, input, error: null }; publishRegional(result, input);
  }
  const extensionCard = (res, period) => extensions.card(res, { period, republish: () => { if (rLast && rLast.res === res) publishRegional(res, rLast.input); } });
  let nationalAccountCache = null;
  const nationalReference = () => nationalAccountCache || (nationalAccountCache = EF.core.national.nationalAccount({ country: 'china', year: 2023 }));
  /* 城市与国家列取自同一 regional 快照；只有本人列随个人页最近有效快照更新。 */
  function attachComparison(result, input) {
    result.comparison = EF.core.regional.crossScaleComparison({ personal: personalSnapshot(), city: { result, input }, country: nationalReference() });
  }
  function publishCity(evaluation, input, opts, scale, period) {
    const base = evaluation.base; base.scale = scale;
    base.options = { eqfSet: opts.eqfSet, yfSet: opts.yfSet, yieldSet: opts.yieldSet, oceanMode: opts.oceanMode };
    const result = scale === 'person' ? base : EF.core.footprintIntensity.attachEconomic(base, EF.economicAccounts, { cityInput: input });
    const demandMissing = result.ef_production.missing.length > 0;
    if (scale === 'person') {
      result.pressure = EF.core.pressure.calculate({ efGha: demandMissing ? null : result.ef_production.per_capita, bcGha: P.value('acct.world.2025.biocap_percapita'), carbonGha: demandMissing ? null : result.ef_production.percapita_by_land.carbon, population: 1, basis: 'person', reference: '世界人均生物承载力（2025 估计）' });
      result.scale_note = '城市人均 = 全市生产足迹 ÷ 常住人口，只换算一次；不是本人问卷，也不代表本地完整消费足迹。压力参照世界人均承载力，便于与本人问卷的地球数口径对照，不等同于本地生态赤字。';
    } else result.pressure = EF.core.pressure.forRegional(result, 'production');
    result.six_classes = EF.core.contributions.regionalSixClasses(input, opts);
    attachComparison(result, input);
    result.presentation = { period }; rLast = { res: result, sens: scale === 'city' ? evaluation : null, input, error: null }; publishRegional(result, input);
  }
  const SIDE_LABELS = { production: '生产', bioImports: '调入', bioExports: '调出', supply: '供给' };
  const periodTools = (period) => ({ value: (x) => EF.core.scale.valueForPeriod(x, period), digits: period === 'day' ? 8 : 4, unit: period === 'day' ? 'gha/人·日' : 'gha/人·年', flow: period === 'day' ? 'gha/日' : 'gha/年' });
  const totalText = (value) => !U.isNum(value) ? '—' : Math.abs(value) >= 1000 ? Math.round(value).toLocaleString('zh-CN') : fmt(value, 2);
  const deficitNote = (value, res) => value === null || value === undefined ? (res.bc.missing.length ? '面积待补' : '需求待补') : value > 0 ? '生态赤字' : value < 0 ? '盈余' : '平衡';
  function scopeMeta(res, input, period) {
    const energy = input && input.energy ? input.energy.boundary : null, popType = (input && input.popType) || '人口口径未填';
    return el('dl', { class: 'econ-meta scope-meta', 'data-scope': 'city' }, [
      ['核算年份', res.year ? res.year + ' 年' : '未填'],
      ['人口分母', `${res.population.toLocaleString('zh-CN')} 人（${popType}）；城市人均 = 全市总量 ÷ 人口，只换算一次`],
      ['核算范围', (res.ef_consumption ? '生产口径；消费口径只调整生物资源调入调出' : '生产口径') + (energy ? `；能源按${energy === 'primary' ? '一次能源' : '终端'}口径` : '')],
      ['12% 扣除', '承载力扣 12% 与不扣分列，赤字两种都报'],
      ['展示周期', period === 'day' ? '年平均日（年值 ÷ 365）' : '年度']
    ].flatMap(([term, text]) => [el('dt', { text: term }), el('dd', { text })]));
  }
  function cityMainCard(res, input, period, scale) {
    const { value, digits, unit, flow } = periodTools(period), ef = res.ef_production, efc = res.ef_consumption, bc = res.bc, def = res.deficit_per_capita_deducted, partial = ef.missing.length > 0;
    const bcNote = bc.missing.length ? '面积待补' : null;
    const rows = [
      ['生态足迹（生产口径）', ef.gha, ef.per_capita, partial ? '已知项小计，缺项见下方提示' : '六类需求合计'],
      efc ? ['消费口径（只调整生物资源）', efc.gha, efc.per_capita, partial ? '已知项小计' : '能源与隐含碳未调整'] : null,
      ['承载力（不扣 12%）', bc.gha, bc.per_capita, bcNote || '五类供给；碳吸收地不适用'],
      ['承载力（扣 12%）', bc.gha_deducted, bc.per_capita_deducted, bcNote || '扣除 12% 生物多样性保护'],
      ['赤字/盈余（扣 12%）', res.deficit_gha_deducted, res.deficit_per_capita_deducted, deficitNote(res.deficit_per_capita_deducted, res)],
      ['赤字/盈余（不扣 12%）', res.deficit_gha, res.deficit_per_capita, deficitNote(res.deficit_per_capita, res)]
    ].filter(Boolean).map(([label, total, perCapita, note]) => ({ cells: [label, totalText(value(total)), fmt(value(perCapita), digits), note] }));
    const title = scale === 'person' ? `城市人均${res.name ? '：' + res.name : ''}${res.year ? `（${res.year} 年）` : ''}` : `区域结果${res.name ? '：' + res.name : ''}${res.year ? `（${res.year} 年）` : ''}`;
    return U.card({ title, sub: '全市总量与城市人均同屏；人口只换算一次', icon: 'map', class: 'city-main-card' }, [
      U.kpiGrid([
        { k: partial ? '全市生产足迹（已知项小计）' : '全市生产足迹', v: totalText(value(ef.gha)), u: flow },
        { k: partial ? '城市人均生产足迹（已知项小计）' : '城市人均生产足迹', v: fmt(value(ef.per_capita), period === 'day' ? 8 : 3), u: unit },
        { k: '人均赤字（扣 12%）', v: fmt(value(def), period === 'day' ? 8 : 3), u: def === null ? deficitNote(def, res) : unit + ' · ' + deficitNote(def, res), tone: def === null ? '' : def > 0 ? 'bad' : 'ok' },
        { k: partial ? '碳吸收地占已知小计' : '碳吸收地占足迹', v: pct(res.carbon_share), u: partial ? '分母为已知项小计' : '碳 vs 非碳', tone: 'blue' }
      ]),
      U.dataTable([{ label: '指标' }, { label: `全市总量（${flow}）`, num: true }, { label: `城市人均（${unit}）`, num: true }, { label: '说明' }], rows, { class: 'scale-table', label: '全市总量与城市人均' }),
      scopeMeta(res, input, period),
      scale === 'person' ? U.notice('info', '城市人均边界', res.scale_note) : null,
      efc ? null : el('p', { class: 'compare-note', text: tradeGaps(res).length ? '调入调出有未填数量的行，暂不给消费口径。' : '未提供调入调出数据，仅给生产口径。' }),
      el('p', { class: 'compare-note', text: (period === 'day' ? '年平均日（年值 ÷ 365）' : '年度') + '只改变展示单位，不改变年度结果。' })
    ]);
  }
  function snapshotLine(person) {
    if (person.status === 'missing') return U.notice('info', '还没有本人问卷结果', '完成个人研究版问卷后，本人列引用最近一次有效结果；城市和国家列不受影响。');
    const snap = person.snapshot || {}, time = snap.published_at ? new Date(snap.published_at).toLocaleString('zh-CN', { hour12: false }) : null;
    const text = snap.source === 'saved-draft' ? `本人列：本机保存的最近有效问卷${time ? '（存档时间 ' + time + '）' : ''}；本次尚未打开个人研究版。` : `本人列：个人研究版最近有效快照 #${snap.sequence}${time ? '，生成于 ' + time : ''}。`;
    return el('p', { class: 'compare-note', 'data-compare-snapshot': snap.source || '' }, [text]);
  }
  function comparisonCard(res, period) {
    const cmp = res.comparison;
    if (!cmp) return el('span', { hidden: true });
    const { value, digits, unit } = periodTools(period), { person, city, country } = cmp.columns, missingPerson = person.status === 'missing';
    const perCapita = (column, x) => column.status === 'missing' ? '未填写' : fmt(value(x), digits);
    const labelled = (text, column) => column.status === 'partial' ? text + '（待补）' : text;
    const head = [{ label: '项目' }, { label: '本人问卷', num: true }, { label: '城市人均', num: true }, { label: `${country.name} ${country.year}`, num: true }];
    const rows = [
      ...C.LANDS.map((land) => [C.LAND_DISPLAY_NAMES[land], perCapita(person, person.percapita_by_land[land]), fmt(value(city.percapita_by_land[land]), digits), fmt(value(country.percapita_by_land[land]), digits)]),
      { cls: 'is-total', cells: [`合计（${unit}）`, labelled(perCapita(person, person.per_capita), person), labelled(fmt(value(city.per_capita), digits), city), fmt(value(country.per_capita), digits)] },
      ['碳足迹占比', missingPerson ? '未填写' : pct(person.carbon_share), pct(city.carbon_share), pct(country.carbon_share)],
      ['压力倍数 EF/BC', missingPerson ? '未填写' : fmt(person.pressure_ratio, 2), `${fmt(city.pressure_ratio, 2)}（扣 12%：${fmt(city.pressure_ratio_deducted, 2)}）`, fmt(country.pressure_ratio, 2)]
    ];
    const scope = [
      ['核算口径', '消费口径研究估计', '生产口径', '消费口径'],
      ['年份', person.year_note, city.year ? city.year + ' 年' : '未填', country.year + ' 年'],
      ['人口分母', person.denominator, city.denominator, country.denominator],
      ['核算范围', person.boundary, city.boundary, country.boundary],
      ['参数选择', person.parameters || '未记录', city.parameters || '未记录', country.parameters || '—'],
      ['压力参照', person.pressure_reference, `${city.pressure_reference}（扣与不扣 12% 分列）`, country.pressure_reference],
      ['12% 扣除', person.deduction, city.deduction, country.deduction]
    ];
    const diffText = (diff) => diff.status === 'reference' ? `${U.signed(value(diff.value), digits)} ${unit}` : diff.status === 'blocked' ? diff.reason : '不相减，只解释差别';
    const cityCountry = cmp.differences.find((diff) => diff.key === 'city-country');
    return U.card({ title: '跨尺度对照：本人 · 城市人均 · 国家', sub: `人均 ${unit}；三列口径不同，不排名`, icon: 'layers', class: 'compare-card' }, [
      el('div', { class: 'compare-head' }, [snapshotLine(person), U.button({ text: missingPerson ? '填写个人问卷' : '修改个人问卷', icon: missingPerson ? 'edit' : 'user', kind: missingPerson ? 'primary' : 'ghost', size: 'sm', attrs: { 'data-role': 'fill-personal' }, onClick: () => goTo('personal') })]),
      person.status === 'partial' ? U.notice('warn', '本人结果有缺项', person.missing.length ? person.missing.slice(0, 4) : '居住能源或合计待补，压力倍数和差值暂不计算。') : null,
      U.dataTable(head, rows, { class: 'compare-table', label: '本人、城市人均与国家人均对照' }),
      U.disclosure('各列年份、人口分母、范围与压力参照', 'info', [U.dataTable([{ label: '项目' }, { label: '本人问卷' }, { label: '城市人均' }, { label: `${country.name} ${country.year}` }], scope, { class: 'compare-table compare-scope', label: '对照口径说明' })], true),
      el('h4', { class: 'subhead', text: '同口径参考差值（不排名）' }),
      el('ul', { class: 'compare-diffs' }, cmp.differences.map((diff) => el('li', { 'data-diff': diff.key, 'data-status': diff.status }, [
        el('strong', { text: diff.label + '：' }), el('span', { class: 'compare-diff-value', text: diffText(diff) }),
        ...diff.cautions.map((text) => el('span', { class: 'compare-caution', text }))
      ]))),
      cityCountry && cityCountry.by_land ? U.disclosure(`城市 − ${country.name}分地类差值（生产口径，${unit}）`, 'database', [U.dataTable([{ label: '地类' }, { label: '城市人均', num: true }, { label: `${country.name}人均（生产）`, num: true }, { label: '差值', num: true }], C.LANDS.map((land) => [C.LAND_DISPLAY_NAMES[land], fmt(value(city.percapita_by_land[land]), digits), fmt(value(country.production_by_land[land]), digits), U.signed(value(cityCountry.by_land[land]), digits)]), { class: 'compare-table', label: '城市与国家分地类差值' })]) : null,
      ...cmp.notes.map((text) => el('p', { class: 'compare-note', text }))
    ]);
  }
  function sixClassCell(side, value) {
    if (!side) return '—';
    if (side.status === 'not_applicable') return '不适用';
    if (side.status === 'known') return totalText(value(side.total_gha));
    return side.known_gha === null ? '待补' : '已知 ' + totalText(value(side.known_gha));
  }
  function sixClassCard(res, period) {
    const six = res.six_classes;
    if (!six) return el('span', { hidden: true });
    const { value, flow } = periodTools(period), totals = six.totals, trade = !!totals.consumption;
    const head = [{ label: '地类' }, { label: '生产需求', num: true }, ...(trade ? [{ label: '消费需求', num: true }] : []), { label: '供给', num: true }, { label: '缺项' }, { label: '系数来源（数据年）' }];
    const rows = six.rows.map((row) => [C.LAND_DISPLAY_NAMES[row.land], sixClassCell(row.production, value), ...(trade ? [sixClassCell(row.consumption, value)] : []), row.supply_applicable ? sixClassCell(row.supply, value) : '不适用',
      row.missing.length ? row.missing.map((item) => `${SIDE_LABELS[item.side]}：${item.question}`).join('；') : '无',
      row.sources.map((item) => item.label + (item.years.length ? `（${item.years.join('、')}）` : '')).join('；') || '—']);
    rows.push({ cls: 'is-total', cells: ['合计', sixClassCell(totals.production, value), ...(trade ? [sixClassCell(totals.consumption, value)] : []), sixClassCell(totals.supply, value), `${totals.production.missing.length + totals.supply.missing.length} 项`, '活动量和面积均为本页输入'] });
    const gaps = six.rows.filter((row) => row.production.status === 'missing').map((row) => row.name);
    const factorText = (factor) => `${factor.id} = ${factor.value === null ? '未查到' : factor.value} ${factor.unit || ''}（${factor.dataYear === null ? '年份未查到' : factor.dataYear}；${factor.source.length > 60 ? factor.source.slice(0, 60) + '…' : factor.source}）`;
    const detail = six.records.map((row) => [C.LAND_NAMES[row.land], SIDE_LABELS[row.side], row.question, row.value === null ? '未填' : `${row.value} ${row.unit}`, row.gha === null ? '待补' : totalText(value(row.gha)), el('span', { class: 'factor-list' }, row.factors.map((factor) => el('span', { text: factorText(factor) })))]);
    return U.card({ title: `六类需求与五类供给（全市总量 ${flow}）`, sub: '需求六类、供给五类分列；逐类列缺项与系数来源', icon: 'layers', class: 'six-class-card' }, [
      gaps.length ? U.notice('warn', '六类需求有缺项', `${gaps.join('、')}只有已知小计或待补，暂不计算完整压力、赤字和经济强度。某类确无产出请录入 0。`) : null,
      U.dataTable(head, rows, { class: 'six-class-table', label: '六类需求与五类供给' }),
      el('p', { class: 'compare-note', text: '碳足迹只有需求，没有碳吸收地供给；林地承载力只计一次。' + (trade ? '消费需求 = 生产 + 调入 − 调出，只调整生物资源，能源与隐含碳未调整。' : '未提供调入调出时只给生产需求。') }),
      U.disclosure(`逐项换算与来源（${six.records.length} 项）`, 'book', [U.dataTable([{ label: '地类' }, { label: '口径' }, { label: '项目' }, { label: '年度量' }, { label: flow, num: true }, { label: '系数（数据年；来源）' }], detail, { class: 'six-class-detail', label: '逐项换算与来源' })])
    ]);
  }
  function refreshRegional(pane, mode = 'draft') {
    if (!observed.node.hidden) { regionalPeriodControl.setValue('observed'); observed.show(); return; }
    regionalPeriodControl.setValue(prefs.period);
    const n = Object.keys(rErrors).length, g = regional, requestedScale = prefs.regionalScale || 'city', requestedPeriod = prefs.period || 'year';
    // 实测日内切换空间尺度时，年度快照仍保留切换前的尺度。
    if (mode === 'period' && rLast?.res && rLast.res.scale !== requestedScale) mode = 'scale';
    if (mode === 'period') {
      if (regionalScaleControl) regionalScaleControl.setValue(requestedScale); if (regionalPeriodControl) regionalPeriodControl.setValue(requestedPeriod);
      if (rLast && rLast.res) { rLast.res.presentation = { period: requestedPeriod }; if (rLast.res.scale !== 'country' && rLast.input) attachComparison(rLast.res, rLast.input); publishRegional(rLast.res, rLast.input); }
    } else if (requestedScale === 'country' && (mode === 'scale' || !n)) {
      try { publishCountry(requestedPeriod); } catch (e) { rLast = { res: rLast && rLast.res, sens: rLast && rLast.sens, input: rLast && rLast.input, error: e.message }; }
    } else if (mode === 'scale' || !n) {
      try {
        let evaluation = null, publishedInput = null, publishedOpts = null, commitDraft = false;
        if (mode === 'scale' && rCityValid) { publishedInput = clone(rCityValid.input); publishedOpts = cityOpts(rCityValid.opts); evaluation = C.regionalSensitivity(publishedInput, publishedOpts); }
        else if (!n) {
          publishedInput = regionalInput(g); publishedOpts = cityOpts(g.opts);
          evaluation = C.regionalSensitivity(publishedInput, publishedOpts); commitDraft = true;
        }
        if (evaluation) {
          publishCity(evaluation, publishedInput, publishedOpts, requestedScale, requestedPeriod);
          if (commitDraft) { rCityValid = { input: clone(publishedInput), opts: clone(g.opts), draft: clone(regional) }; store.save('regional', regional); }
        } else if (mode === 'scale') { rLast = { res: null, sens: null, input: null, error: '尚无完整有效的城市输入，请先修正标红字段。' }; publish('regional', null, null); }
      } catch (e) { rLast = { res: rLast && rLast.res, sens: rLast && rLast.sens, input: rLast && rLast.input, error: e.message }; }
    }
    U.clear(pane); if (n && requestedScale !== 'country') pane.appendChild(staleBanner(n)); if (rLast && rLast.error) pane.appendChild(U.notice('bad', '计算出错', rLast.error));
    if (!rLast || !rLast.res) return;
    const res = rLast.res, scale = res.scale || requestedScale, period = res.presentation && res.presentation.period === 'day' ? 'day' : 'year';
    if (scale === 'country') { renderCountryResult(pane, res, period); return; }
    const sens = rLast.sens, ef = res.ef_production, def = res.deficit_per_capita_deducted, view = EF.core.scale.present(res, period), unit = period === 'day' ? 'gha/人·日' : 'gha/人·年', periodValue = (value) => EF.core.scale.valueForPeriod(value, period), pressure = res.pressure;
    const perCapitaEf = (land) => ef.percapita_by_land ? ef.percapita_by_land[land] : null;
    const maxL = Math.max(0, ...C.LANDS.flatMap((l) => [perCapitaEf(l) ?? 0, bcPerPerson(res, l) ?? 0]));
    const line = (v, cls) => v === null || v === undefined ? el('em', { text: '—' }) : el('div', { class: 'dual-line' }, [el('div', { class: 'bar-track' }, [el('div', { class: 'bar-fill ' + cls, style: `width:${(maxL > 0 ? Math.min(100, v / maxL * 100) : 0).toFixed(2)}%` })]), el('em', { text: fmt(periodValue(v), period === 'day' ? 8 : 4) })]);
    pane.append(
      cityMainCard(res, rLast.input, period, scale),
      comparisonCard(res, period),
      sixClassCard(res, period),
      U.card({ title: '分地类（人均 ' + unit + '）', sub: '同一刻度下比较足迹与承载力；碳吸收地供给不适用', icon: 'layers', aside: el('div', { class: 'legend-inline' }, [el('span', null, [el('span', { class: 'dot c-carbon' }), '足迹']), el('span', null, [el('span', { class: 'dot c-bc' }), '承载力'])]) }, [el('div', { class: 'dual-bars' }, C.LANDS.map((l) => el('div', { class: 'dual-row' }, [el('span', { text: C.LAND_DISPLAY_NAMES[l] }), line(perCapitaEf(l), 'c-carbon'), line(bcPerPerson(res, l), 'c-bc')]))), U.disclosure('分地类数值表', 'database', [U.dataTable([{ label: '地类' }, { label: '足迹（' + unit + '）', num: true }, { label: '承载力（' + unit + '）', num: true }], C.LANDS.map((l) => [C.LAND_DISPLAY_NAMES[l], fmt(periodValue(perCapitaEf(l)), period === 'day' ? 8 : 4), l === 'carbon' ? '不适用' : fmt(periodValue(bcPerPerson(res, l)), period === 'day' ? 8 : 4)]), { label: '分地类' })])]),
      U.card({ title: '碳', icon: 'flame' }, [U.dataTable([{ label: '项目' }, { label: '数值', num: true }, { label: '说明' }], [['CO₂ 排放量（吨/' + (period === 'day' ? '日' : '年') + '）', fmt(periodValue(res.carbon.co2_t), period === 'day' ? 8 : 1), '按分品种燃料与电力'], ['K（gha·年/tCO₂）', fmt(res.carbon.K, 4), `区间 ${fmt(res.carbon.K_low, 4)}—${fmt(res.carbon.K_high, 4)}（只传播森林固碳率）`], ['碳吸收地（gha/' + (period === 'day' ? '日' : '年') + '）', fmt(periodValue(res.carbon.gha), period === 'day' ? 8 : 1), `区间 ${fmt(periodValue(res.carbon.gha_low), period === 'day' ? 8 : 1)}—${fmt(periodValue(res.carbon.gha_high), period === 'day' ? 8 : 1)}（只传播森林固碳率）`]], { label: '碳' })])
    );
    pane.appendChild(U.card({ title: '环境压力（可追溯指标）', sub: pressure.reference + '；不合成主观评分', icon: 'globe' }, [U.kpiGrid([{ k: '压力倍数（EF/BC）', v: fmt(pressure.pressure_ratio, 2), u: '需求 ÷ 承载力' }, { k: pressure.deficit_per_capita === null ? '供需差额（待补数据）' : '生态赤字/盈余', v: fmt(periodValue(pressure.deficit_per_capita), period === 'day' ? 8 : 4), u: unit }, { k: '碳足迹占比', v: pct(pressure.carbon_share), u: '碳吸收需求 ÷ 总需求', tone: 'blue' }]), el('p', { class: 'compare-note', text: pressure.note + (scale === 'person' ? ' 个人视图使用世界人均承载力参照，不等同于本地生态赤字。' : '') })]));
    if (scale === 'city') pane.appendChild(economicCard(res, period, rLast.input && rLast.input.economic));
    pane.appendChild(extensionCard(res, period));
    if (res.warnings.length) pane.appendChild(U.notice('warn', '提示', res.warnings));
    appendRegionalNotices(pane, res, period);
    if (sens) pane.appendChild(U.card({ title: '敏感性分析（人均 ' + unit + '）', sub: def === null ? '供需数据补齐后显示各情景的赤字' : '比较各情景的赤字符号是否一致', icon: 'sliders' }, [U.dataTable([{ label: '情景' }, { label: '足迹', num: true }, { label: '承载力', num: true }, { label: '承载力扣 12%', num: true }, { label: '赤字（扣 12%）', num: true }, { label: '碳占比', num: true }], sens.rows.map((w) => [w.label, fmt(periodValue(w.ef_per_capita), period === 'day' ? 8 : 3), fmt(periodValue(w.bc_per_capita), period === 'day' ? 8 : 3), fmt(periodValue(w.bc_deducted), period === 'day' ? 8 : 3), fmt(periodValue(w.deficit), period === 'day' ? 8 : 3), pct(w.carbon_share)]), { label: '敏感性分析' }), el('p', { class: 'compare-note', style: 'margin-top:.75rem', text: '碳吸收地的不确定性来自森林固碳率 0.73 ± 0.37。' })]));
    pane.append(
      U.disclosure('能源分品种（活动量为年度）', 'bolt', [U.dataTable([{ label: '燃料' }, { label: '数量（年）', num: true }, { label: '单位' }, { label: 'tCO₂/' + (period === 'day' ? '日' : '年'), num: true }, { label: '低位发热量' }, { label: '含碳量' }, { label: '氧化率' }], [...res.energy_detail.byFuel.map((f) => [f.name, fmt(f.amount, 2), f.unit, f.co2_t === null ? '缺 ' + f.missing : fmt(periodValue(f.co2_t), period === 'day' ? 8 : 1), f.ncv === null ? '未查到' : fmt(f.ncv, 3), fmt(f.cc, 1), fmt(f.ox, 2)]), ...(res.energy_detail.electricity ? [['电力', fmt(res.energy_detail.electricity.kWh, 0), 'kWh', fmt(periodValue(res.energy_detail.electricity.co2_t), period === 'day' ? 8 : 1), '—', '—', '因子 ' + res.energy_detail.electricity.gridFactor]] : [])], { label: '能源分品种' })]),
      U.disclosure('生物资源分项（活动量与单产为年度）', 'leaf', [res.bio_items.length ? U.dataTable([{ label: '产品' }, { label: '数量（年）', num: true }, { label: '单产或折算值', num: true }, { label: '地类' }, { label: 'gha/' + (period === 'day' ? '日' : '年'), num: true }], res.bio_items.map((it) => [it.name, `${fmt(it.amount, 1)} ${it.unit}`, fmt(it.yield, 1) + (it.yieldFallback ? '（旧值）' : it.product === 'sugar' && res.yieldSet === 'fao-2024' ? '（估算）' : ''), C.LAND_NAMES[it.land], fmt(periodValue(it.gha), period === 'day' ? 8 : 1)]), { label: '生物资源分项' }) : U.emptyState('没有填写生物资源数量。', 'leaf')]),
      snapshotTable(res.params) || el('span', { hidden: true })
    );
  }


    return { mount: renderRegional, refresh: () => { const pane = document.getElementById('regional-result'); if (pane) refreshRegional(pane, 'period'); } };
  }
  return { create };
}));
