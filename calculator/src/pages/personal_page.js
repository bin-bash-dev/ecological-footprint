/* personal 页面：mount 接收明确依赖，不读取其他页面 DOM。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('../calc.js'), require('../cases.js'), require('../ui.js'), require('../store.js'), require('./helpers.js'));
  else { root.EF = root.EF || {}; root.EF.pages = root.EF.pages || {}; root.EF.pages.personal = factory(root.EF.params, root.EF.calc, root.EF.cases, root.EF.ui, root.EF.store, root.EF.pageHelpers); }
}(typeof self !== 'undefined' ? self : this, function (P, C, K, U, ST, H) {
  'use strict';
  const { el, fmt, pct, icon } = U, clone = ST.clone;
  const { pageHead, EQF_OPTS, YF_OPTS, YIELD_OPTS, GRID_OPTS, OCEAN_OPTS, validOpt, snapshotTable, staleBanner, errSet, oneOf } = H;
  const products = P.PRODUCTS.filter(product => product.baseline);
  const foodDefaults = value => Object.fromEntries(products.map(product => [product.id, value]));
  const animalIds = C.QUICK_GROUPS.animal;
  const PERSONAL_DEF = {
    area: 'national', householdSize: 2.52, householdConfirmed: false,
    answers: { meat: 1, animal: 1, plant: 1, ...Object.fromEntries(animalIds.map(id => [id, 1])) },
    quick: { electricity: 1, goods: 1 }, electricityMode: 'quick',
    housing: { electricity_kWh: null, naturalGas_m3: null, lpg_kg: null, coal_kg: null },
    transport: { car_km: null, car_type: 'gasoline', car_l_per100km: null, ev_kWh: null, bus_pkm: null, rail_pkm: null, hsr_pkm: null, air_pkm: null },
    foodMode: 'quick', amounts: foodDefaults(null), references: foodDefaults(false),
    timber_m3: null, paper_kg: null, builtUp_m2: null, builtUsers: null,
    opts: { eqfSet: 'nfa-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account', gridFactor: 0.5306, scalableShare: 0.5 }
  };
  function restorePersonal(saved) {
    const p = ST.mergeKnown(PERSONAL_DEF, saved), d = PERSONAL_DEF;
    p.area = oneOf(p.area, ['national', 'urban', 'rural'], d.area); p.electricityMode = oneOf(p.electricityMode, ['quick', 'actual'], d.electricityMode); p.foodMode = oneOf(p.foodMode, ['quick', 'detailed'], d.foodMode); p.transport.car_type = oneOf(p.transport.car_type, ['gasoline', 'diesel', 'ev'], d.transport.car_type);
    p.opts.eqfSet = validOpt(p.opts.eqfSet, EQF_OPTS, d.opts.eqfSet); p.opts.yieldSet = validOpt(p.opts.yieldSet, YIELD_OPTS, d.opts.yieldSet); p.opts.oceanMode = oneOf(p.opts.oceanMode, ['account', 'anthro'], d.opts.oceanMode);
    if (!GRID_OPTS.some((o) => Number(o[0]) === p.opts.gridFactor)) p.opts.gridFactor = d.opts.gridFactor;
    for (const k of ['meat', 'animal', 'plant']) if (!C.QUICK[k].options.some((o) => o[1] === p.answers[k])) p.answers[k] = 1;
    for (const k of ['electricity', 'goods']) if (!C.QUICK[k].options.some((o) => o[1] === p.quick[k])) p.quick[k] = 1;
    for (const id of animalIds) {
      if (!C.QUICK.animal.options.some(([, value]) => value === saved?.answers?.[id])) p.answers[id] = p.answers.animal;
    }
    for (const product of products) {
      if (p.amounts[product.id] < 0) p.amounts[product.id] = null;
      if (p.amounts[product.id] !== null) p.references[product.id] = false;
    }
    // 旧存档自动填入的 7.5 L/100km 和 2.52 人缺少用户确认记录。
    if (typeof saved?.householdConfirmed !== 'boolean') {
      if (p.transport.car_l_per100km === 7.5) p.transport.car_l_per100km = null;
      p.householdConfirmed = p.householdSize !== d.householdSize;
    }
    if (!(p.householdSize > 0 && p.householdSize <= 30)) { p.householdSize = d.householdSize; p.householdConfirmed = false; }
    if (!Number.isInteger(p.builtUsers) || p.builtUsers < 1) p.builtUsers = null;
    for (const key of ['timber_m3', 'paper_kg', 'builtUp_m2']) if (p[key] < 0) p[key] = null;
    if (!(p.opts.scalableShare >= 0 && p.opts.scalableShare <= 1)) p.opts.scalableShare = d.opts.scalableShare;
    return p;
  }
  function personalInput(p) {
    const { area, householdSize, householdConfirmed, electricityMode, timber_m3, paper_kg, builtUp_m2, builtUsers } = p;
    return { area, householdSize, householdConfirmed, electricityMode, timber_m3, paper_kg, builtUp_m2, builtUsers,
      food: { mode: p.foodMode, answers: { ...p.answers }, amounts: { ...p.amounts }, references: { ...p.references } },
      quick: { ...p.quick, electricity: electricityMode === 'actual' ? null : p.quick.electricity },
      housing: { ...p.housing, electricity_kWh: electricityMode === 'actual' ? p.housing.electricity_kWh : null },
      transport: { ...p.transport }, scalableShare: p.opts.scalableShare, goodsLevel: p.quick.goods };
  }
  function observationReport(result) {
    const { activity, presentation, energy, scope, source, name, population } = result;
    const known = activity.records.filter(row => row.status === 'known');
    const supplied = activity.records.filter(row => row.value !== null);
    const missing = activity.records.filter(row => row.status === 'missing').map(row => row.question);
    const value = x => x === null ? '待补' : fmt(x, 8);
    const metrics = [{ k: '当日已知小计', v: value(activity.known_gha), u: presentation.unit },
      { k: '活动覆盖', v: `${known.length} / ${activity.records.length}`, u: '已换算项 / 清单项' }];
    if (result.kind === 'regional') metrics.push({ k: '城市人均已知小计', v: value(result.known_per_capita), u: population ? `gha/人 · ${population} 人` : '当日人口待补' });
    const rows = supplied.map(row => {
      const liters = row.factors.find(factor => factor.id === 'car_l_per100km');
      const fuel = liters ? `，油耗 ${liters.value === null ? '待补' : liters.value + ' ' + liters.unit}` : '';
      return [row.question, `${row.value} ${row.unit}${fuel}`, value(row.gha), row.formula];
    });
    return U.card({ title: presentation.label, sub: `${name ? name + ' · ' : ''}${scope}。来源：${source}`, class: 'observation-report', icon: 'layers' }, [
      U.kpiGrid(metrics),
      energy.missing.length ? U.notice('warn', '当日能源有缺项', '仅计入已知活动。能源合计待补，不引用年度用量。') : null,
      U.dataTable([{ label: '活动' }, { label: '当日原始量' }, { label: presentation.unit, num: true }, { label: '换算方法' }], rows, { label: '实测日活动换算' }),
      missing.length ? U.notice('info', '待补活动或参数', missing.join('、')) : null,
      ...result.notes.map(text => el('p', { class: 'compare-note', text }))
    ]);
  }
  function observationEditor(kind, pane, deps) {
    const { store, publish, prefs, savePrefs } = deps, O = EF.core.observation;
    const personal = kind === 'personal', key = kind + 'Observed';
    const saved = store.get('observations')?.[kind];
    const records = Object.fromEntries(Object.entries(saved?.records || {}).filter(([date, record]) => { const input = record?.input || record; return O.isDate(date) && date === input?.date && input.period === 'observed'; }));
    const sourceDefault = personal ? '本人记录（自报）' : '城市活动记录（用户填报）';
    let last = null;
    const status = el('p', { role: 'status', class: 'compare-note' });
    const stale = message => { status.textContent = message + (last ? ` 结果、导出与打印仍为 ${last.input.date} 的有效记录。` : ' 尚无可导出的实测记录。'); };
    const edited = () => stale(history.select.value ? '再次保存将更新所选日期。' : '修改后请保存并核算。');
    const dateField = U.textField({ key: 'observed.date', type: 'date', label: '实测日期', onChange: edited });
    const source = U.textField({ label: '当日数据来源', value: sourceDefault, onChange: edited });
    const name = personal ? null : U.textField({ label: '城市名称', optional: true, onChange: edited });
    const numbers = {};
    function number(id, label, unit, rules = {}) {
      const field = U.numberField({ key: 'observed.' + id, label, unit, optional: true, min: 0, ...rules, onChange: edited });
      numbers[id] = field; return field.node;
    }
    const city = personal ? null : el('div', { class: 'row2' }, [name.node, number('population', '当日人口', '人', { min: 1, integer: true })]);
    const sections = O.fields(kind).map(([title, group], index) => U.section({ title, open: index === 0 || personal }, [
      el('div', { class: 'row2' }, group.map(([id, label, unit]) => number(id, label, unit)))
    ]));
    const history = U.selectField({ label: '已保存日期', options: [], onChange: date => load(date) });
    function syncHistory() {
      history.select.replaceChildren(new Option('新建记录', ''), ...Object.keys(records).sort().reverse().map(date => new Option(date, date)));
      history.select.value = last?.input.date || '';
    }
    function show() {
      U.clear(pane);
      if (last) pane.appendChild(observationReport(last.result));
      else pane.appendChild(U.notice('info', '尚无实测日记录', '请选择日期并填写当日活动，保存后查看已知小计。实测日与年度问卷分别保存。'));
      publish(kind, last?.result || null, last?.input || null);
    }
    function remember() {
      const all = store.get('observations') || {};
      all[kind] = { selected: last.input.date, records }; store.save('observations', all);
    }
    function load(date, initial = false) {
      const record = records[date], input = record?.input || record;
      try {
        if (record) last = record.result ? { input, result: record.result } : O.calculate(kind, record);
        dateField.input.value = date; source.input.value = input?.source || sourceDefault;
        if (name) name.input.value = input?.name || '';
        for (const [id, field] of Object.entries(numbers)) {
          const value = id === 'population' ? input?.population : input?.values[id];
          field.setValue(value == null ? '' : String(value));
        }
        history.select.value = record ? date : '';
        if (record) {
          status.textContent = `已载入 ${date} 的实测记录。`;
          if (!initial) { remember(); show(); }
        } else if (!initial) edited();
      } catch (error) { stale(error.message); }
    }
    function apply() {
      const values = {};
      for (const [id, field] of Object.entries(numbers)) {
        const check = field.validate(field.input.value);
        if (!check.ok) { stale(check.message); field.input.focus(); return; }
        values[id] = check.value;
      }
      const { population, ...activities } = values;
      try {
        last = O.calculate(kind, { date: dateField.input.value, source: source.input.value, name: name?.input.value, population, values: activities });
      } catch (error) { stale(error.message); return; }
      records[last.input.date] = { ...last.input, result: last.result }; remember(); syncHistory(); show();
      status.textContent = `已保存 ${last.input.date} 的实测记录。`;
    }
    const node = el('div', { class: 'split-form observation-form', hidden: true }, [
      U.card({ title: '当日活动记录', sub: '每个日期单独保存。未调查留空，确认没有填 0。' }, [
        el('div', { class: 'row2' }, [dateField.node, history.node]), city, source.node,
        U.button({ text: '保存并核算当日活动', kind: 'primary', onClick: apply }), status
      ]), ...sections
    ]);
    syncHistory();
    if (O.isDate(saved?.selected)) load(saved.selected, true);
    dateField.input.addEventListener('input', () => {
      const date = dateField.input.value;
      if (date && date !== history.select.value && (history.select.value || records[date])) load(date);
    });
    function control(onChange) {
      return U.segmented({ field: '时间尺度', value: prefs[key] ? 'observed' : prefs.period,
        options: [['year', '年度'], ['day', '年平均日'], ['observed', '指定实测日']], onChange: value => {
          prefs[key] = value === 'observed';
          if (!prefs[key]) prefs.period = value;
          savePrefs(); onChange();
        } });
    }
    return { node, control, show };
  }
  function create(deps = {}) {
    const saved = deps.saved || {}, store = deps.store, publish = deps.publish || (() => {}), prefs = deps.prefs || {}, savePrefs = deps.savePrefs || (() => {});
    let personal = restorePersonal(saved.personal), pErrors = {}, pLast = null, pValidDraft = null, personalPeriodControl = null, observed, resetButton;

  function renderPersonal(page) {
    U.clear(page); pErrors = {};
    const p = personal, pane = el('div', { class: 'split-result', id: 'personal-result', tabindex: '-1', 'aria-live': 'polite' }), changed = () => refreshPersonal(pane);
    observed = observationEditor('personal', pane, deps);
    personalPeriodControl = observed.control(() => refreshPersonal(pane, !pLast));
    const num = (obj, k, o) => U.numberField({ key: k, value: obj[k], optional: true, min: 0, debounceMs: 150, onChange: errSet(pErrors, k + (o.errKey || ''), (res) => { if (res.ok) obj[k] = res.value; changed(); }), ...o }).node;
    const qSel = (st, k, hint) => { const q = C.QUICK[k]; return U.selectField({ key: k, label: q.label, hint, options: q.options.map((o) => [String(o[1]), o[0]]), value: String(st[k]), onChange: (v) => { st[k] = parseFloat(v); changed(); } }).node; };
    const grp = (kids, vis) => el('div', { class: 'stack-col', hidden: !vis }, kids);
    const animalFields = el('div', { class: 'row2' });
    const drawAnimals = () => {
      U.clear(animalFields);
      for (const id of animalIds) {
        const product = P.product(id);
        const options = C.QUICK.animal.options.map(([, value]) => {
          const { amount } = C.foodAmounts({ food: { answers: { [id]: value } } }, p.area)[id];
          return [value, `${value} 倍 · ${fmt(amount, 1)} kg/年`];
        });
        animalFields.appendChild(U.selectField({ key: id, label: product.name, hint: EF.core.land.LAND_META[product.land].name,
          options, value: p.answers[id], onChange: value => { p.answers[id] = Number(value); changed(); } }).node);
      }
    };
    drawAnimals();
    const qFood = grp([qSel(p.answers, 'meat', '草地 · 畜禽沿用旧法，未拆分饲料与放牧'), animalFields,
      el('p', { class: 'field-hint', text: '禽、鱼、蛋、奶各自按所选地区 2024 年人均量 × 档位估算。四项可分别调整。' }),
      qSel(p.answers, 'plant', '耕地')], p.foodMode === 'quick');
    const foodBody = el('tbody'), references = [];
    for (const pr of products) {
      const id = pr.id, baseline = fmt(pr.baseline.national, 1);
      const field = U.numberField({ key: 'food-' + id, label: pr.name, value: p.amounts[id], optional: true, min: 0, placeholder: '未填', debounceMs: 150,
        onChange: errSet(pErrors, 'food.' + id, res => { if (res.ok) p.amounts[id] = res.value; changed(); }) });
      field.node.querySelector('.field-label').classList.add('sr-only');
      const check = el('input', { type: 'checkbox', 'aria-label': `${pr.name}采用全国参照` });
      const useReference = value => {
        check.checked = field.input.disabled = p.references[id] = value;
        field.input.placeholder = value ? '全国参照' : '未填';
        if (value) { p.amounts[id] = null; field.setValue(null); delete pErrors['food.' + id]; }
      };
      useReference(p.references[id]);
      check.addEventListener('change', () => { useReference(check.checked); changed(); });
      references.push(() => { if (field.input.value.trim() === '') useReference(true); });
      foodBody.appendChild(el('tr', { 'data-product': pr.name }, [
        el('th', { scope: 'row' }, [el('span', { class: 'cell-title', text: pr.name }), el('small', { class: 'cell-sub', text: [EF.core.land.LAND_META[pr.land].name, pr.parts].filter(Boolean).join(' · ') })]),
        el('td', null, [field.node]), el('td', { class: 'num' }, [el('label', null, [check, ' ' + baseline])])
      ]));
    }
    const dFood = grp([U.notice('info', null, '每人每年用量以 kg 计。留空待补，确认没有填 0。勾选全国参照会清空该项实填值，并使用 2024 年全国人均量。'),
      U.button({ text: '空白项采用全国参照', kind: 'ghost', onClick: () => { references.forEach(apply => apply()); changed(); } }),
      el('div', { class: 'table-wrap' }, [el('table', { class: 'table food-table' }, [el('thead', null, [el('tr', null, [el('th', { text: '食物与地类' }), el('th', { text: '实填 kg' }), el('th', { class: 'num', text: '全国参照' })])]), foodBody])])], p.foodMode === 'detailed');
    const eQuick = grp([qSel(p.quick, 'electricity')], p.electricityMode === 'quick'), eAct = grp([num(p.housing, 'electricity_kWh', { label: '家庭年用电量', unit: 'kWh/年', hint: '全国人均生活用电 997 kWh/年（2023，《中国统计年鉴2025》表 9-13）' })], p.electricityMode === 'actual');
    const fCar = grp([num(p.transport, 'car_l_per100km', { label: '百公里油耗', unit: 'L', hint: '未填时仅在研究估计中按 7.5 L/100km；汽油 0.775 kg/L × 2.92 kgCO₂/kg，约 173.7 gCO₂/公里' })], p.transport.car_type !== 'ev'), evCar = grp([num(p.transport, 'ev_kWh', { label: '电动车年耗电', unit: 'kWh', hint: '留空按 0.16 kWh/公里 × 0.5306 kgCO₂/kWh，约 84.9 gCO₂/公里估算' })], p.transport.car_type === 'ev');
    const form = el('div', { class: 'split-form', id: 'personal-form' }, [
      U.section({ id: 'basic', title: '基本信息', sub: '地区与家庭人数', icon: 'home', open: true }, [U.segmented({ field: '常住地区与城乡', hint: '决定食品消费基线', value: p.area, options: [['national', '全国居民 2024'], ['urban', '城镇居民 2024'], ['rural', '农村居民 2024']], onChange: (v) => { p.area = v; drawAnimals(); changed(); } }).node, U.numberField({ key: 'householdSize', label: '共同居住人数', unit: '人', value: p.householdSize, minExclusive: 0, max: 30, hint: '家庭能源按人数分摊。默认 2.52 人仅作估算，请填写实际人数', debounceMs: 150, onChange: errSet(pErrors, 'householdSize', (res) => { if (res.ok) { p.householdSize = res.value; p.householdConfirmed = true; } changed(); }) }).node]),
      U.section({ id: 'food', title: '饮食', sub: '快速问卷或逐项清单', icon: 'food', open: true }, [U.segmented({ field: '食物数据来源', value: p.foodMode, options: [['quick', '快速问卷倍数'], ['detailed', '逐项实际数量']], onChange: (v) => { p.foodMode = v; qFood.hidden = v !== 'quick'; dFood.hidden = v !== 'detailed'; changed(); } }).node, qFood, dFood]),
      U.section({ id: 'materials', title: '木材与纸品', sub: '林地 · 每人每年', icon: 'layers', open: true }, [
        el('div', { class: 'row2' }, [num(p, 'timber_m3', { label: '木材原木当量', unit: 'm³/年' }), num(p, 'paper_kg', { label: '纸品用量', unit: 'kg/年' })]),
        el('p', { class: 'field-hint', text: '填有依据的原木当量。纸品缺少原木折算系数，用量为正时只记缺项，不与木材相加。' })
      ]),
      U.section({ id: 'land', title: '实际占地', sub: '建设用地 · 按共享人数分摊', icon: 'map', open: true }, [
        el('div', { class: 'row2' }, [num(p, 'builtUp_m2', { label: '实际占地面积', unit: 'm²' }), num(p, 'builtUsers', { label: '占地共享人数', minExclusive: 0, integer: true, unit: '人' })]),
        el('p', { class: 'field-hint', text: '请填有依据的全年共用地块占地，含本人在内的共享人数另填。建筑楼面面积和出行里程无法直接折算占地。' })
      ]),
      U.section({ id: 'energy', title: '家庭能源', sub: '碳足迹 · 电、天然气、液化石油气、煤', icon: 'bolt', open: true }, [U.segmented({ field: '家庭用电口径', value: p.electricityMode, options: [['quick', '按全国平均倍数'], ['actual', '填实际电量']], onChange: (v) => { p.electricityMode = v; eQuick.hidden = v !== 'quick'; eAct.hidden = v !== 'actual'; changed(); } }).node, eQuick, eAct, el('div', { class: 'row3' }, [num(p.housing, 'naturalGas_m3', { label: '管道天然气', unit: 'm³/年' }), num(p.housing, 'lpg_kg', { label: '液化石油气', unit: 'kg/年' }), num(p.housing, 'coal_kg', { label: '生活用煤', unit: 'kg/年' })]), el('p', { class: 'field-hint', text: '燃料填家庭年用量，再按人数分摊。天然气、液化石油气和煤留空时仅在研究估计中采用全国人均值，不使用请填 0。' })]),
      U.section({ id: 'transport', title: '交通', sub: '碳足迹 · 小汽车与公共交通', icon: 'car', open: true }, [el('div', { class: 'row2' }, [num(p.transport, 'car_km', { label: '小汽车里程', unit: 'km/年' }), U.segmented({ field: '动力', value: p.transport.car_type, options: [['gasoline', '汽油'], ['diesel', '柴油'], ['ev', '纯电']], onChange: (v) => { p.transport.car_type = v; fCar.hidden = v === 'ev'; evCar.hidden = v !== 'ev'; changed(); } }).node]), fCar, evCar, el('p', { class: 'field-hint', text: '逐项清单需填写小汽车年里程和以下四种客运的年人公里。确认没有乘坐请填 0，留空时只显示已知小计。' }), el('div', { class: 'row2' }, [num(p.transport, 'bus_pkm', { label: '公交', unit: '人公里/年', hint: '42.47 gCO₂/人公里（柴油公交，样本年份未查到）' }), num(p.transport, 'rail_pkm', { label: '轨道交通', unit: '人公里/年', hint: '30.48 gCO₂/人公里（采用高铁系数）' })]), el('div', { class: 'row2' }, [num(p.transport, 'hsr_pkm', { label: '高铁', unit: '人公里/年', hint: '30.48 gCO₂/人公里（含站段用能与维修养护）' }), num(p.transport, 'air_pkm', { label: '民航', unit: '人公里/年', hint: '飞行阶段 95.3 gCO₂/人公里，不含高空非 CO₂ 效应' })])]),
      U.section({ id: 'goods', title: '消费', sub: '商品与私人服务', icon: 'bag', open: true }, [qSel(p.quick, 'goods', '基准：2023 年全国居民六类消费支出合计 12718 元/人·年（国家统计局）。这是消费支出的相对档位，不是生态足迹。')]),
      U.section({ id: 'assumptions', title: '参数与假设', sub: '均衡因子、单产、海洋吸收、电网因子、分摊比例', icon: 'sliders' }, [
        ...[['均衡因子集', EQF_OPTS, 'eqfSet'], ['世界单产集', YIELD_OPTS, 'yieldSet'], ['海洋吸收份额口径', OCEAN_OPTS, 'oceanMode'], ['电网因子（kgCO₂/kWh）', GRID_OPTS, 'gridFactor', true]].map(([lb, opts, k, isF]) => U.selectField({ label: lb, options: opts, value: String(p.opts[k]), onChange: (v) => { p.opts[k] = isF ? parseFloat(v) : v; changed(); } }).node),
        U.numberField({ key: 'scalableShare', label: '社会分摊中随消费缩放的比例', value: p.opts.scalableShare, min: 0, max: 1, hint: '其余按国家人均固定；GFN 未公开政府与军队的分摊公式，这是可调假设。', debounceMs: 150, onChange: errSet(pErrors, 'scalableShare', (res) => { if (res.ok) p.opts.scalableShare = res.value; changed(); }) }).node
      ])
    ]);
    resetButton = U.button({ text: '恢复默认输入', icon: 'reset', kind: 'ghost', onClick: () => { const snap = Object.keys(pErrors).length ? clone(pValidDraft || PERSONAL_DEF) : clone(personal); personal = clone(PERSONAL_DEF); renderPersonal(page); U.toast('已恢复个人研究版默认输入。', { action: { label: '撤销', run: () => { personal = snap; renderPersonal(page); } } }); } });
    page.append(pageHead('个人研究版', '个人生态足迹（研究口径）', '快速问卷或逐项清单；清单法直接部分与校准分摊分开显示，每个参数带来源与数据年。', [U.jumpButton(() => pane), personalPeriodControl.node, resetButton]), el('div', { class: 'split' }, [form, observed.node, pane]));
    refreshPersonal(pane);
  }
  function refreshPersonal(pane, recalculate = true) {
    const active = prefs.personalObserved, wasObserved = !observed.node.hidden;
    resetButton.hidden = active;
    observed.node.hidden = !active; document.getElementById('personal-form').hidden = active;
    personalPeriodControl.setValue(active ? 'observed' : prefs.period);
    if (active) { observed.show(); return; }
    const p = personal, n = Object.keys(pErrors).filter((key) => p.foodMode === 'detailed' || !key.startsWith('food.')).length;
    if (!recalculate) {
      const period = prefs.period || 'year'; if (personalPeriodControl) personalPeriodControl.setValue(period);
      if (pLast && pLast.res && (wasObserved || pLast.res.presentation?.period !== period)) { pLast.res.presentation = { period }; publish('personal', pLast.res, pLast.input); }
    }
    if (recalculate && !n) {
      const inp = personalInput(p);
      try {
        const result = C.personalFootprint(inp, p.opts);
        result.activity = EF.core.contributions.personalContributions(inp, p.opts).activity;
        result.pressure = EF.core.pressure.forPersonal(result); result.presentation = { period: prefs.period || 'year' };
        pLast = { res: result, input: inp, error: null }; pValidDraft = clone(personal); store.save('personal', personal); publish('personal', pLast.res, pLast.input);
      } catch (e) { pLast = { res: pLast && pLast.res, input: pLast && pLast.input, error: e.message }; }
    }
    U.clear(pane); if (n) pane.appendChild(staleBanner(n)); if (pLast && pLast.error) pane.appendChild(U.notice('bad', '计算出错', pLast.error));
    if (!pLast || !pLast.res) return;
    const res = pLast.res, w = P.ACCOUNTS.world, ch = P.ACCOUNTS.china, m = res.by_module, a = res.allocation, T = res.total_gha, period = res.presentation && res.presentation.period === 'day' ? 'day' : 'year', view = EF.core.scale.present(res, period), display = view.display, periodUnit = period === 'day' ? 'gha/人·日' : 'gha/人·年', periodValue = (value) => EF.core.scale.valueForPeriod(value, period);
    const activity = res.activity, digits = period === 'day' ? 8 : 5;
    const sources = { detailed: '本人填写', measured: '本人填写', national: '全国参照', quick: '档位估算', band: '档位估算', missing: '待补' };
    const jump = (id, label) => U.button({ text: label, size: 'sm', kind: 'ghost', onClick: () => {
      const section = document.querySelector(`#personal-form [data-section="${id}"]`);
      section.open = true; section.querySelector('summary').focus(); section.scrollIntoView({ block: 'start' });
    } });
    const landFields = { crop: 'food', grazing: 'food', fishing: 'food', built: 'land', forest: 'materials', carbon: 'energy' };
    const trace = U.card({ title: '本人活动清单', sub: '已知小计包含档位与主动采用的参照。与研究估计有重叠，请勿相加。', icon: 'map' }, [
      U.kpiGrid([{ k: '本人可追溯覆盖率', v: pct(res.traceable_coverage), u: '仅实填贡献 ÷ 研究估计，排除参照、档位、默认值和分摊' },
        { k: '清单已知小计', v: fmt(periodValue(activity.known_gha), digits), u: periodUnit },
        { k: '清单合计', v: activity.total_gha === null ? '待补数据' : fmt(periodValue(activity.total_gha), digits), u: periodUnit }]),
      U.dataTable([{ label: '地类与补填' }, { label: '已知小计', num: true }, { label: '待补项目' }], C.LANDS.map(land => {
        const item = activity.by_land[land];
        const missing = activity.records.filter(row => row.land === land && row.status === 'missing').map(row => row.question);
        return [el('span', null, [jump(landFields[land], EF.core.land.LAND_META[land].name), land === 'carbon' ? jump('transport', '交通') : null]),
          fmt(periodValue(item.known_gha), digits), missing.join('、') || '无缺项'];
      }), { label: '六类本人活动与待补项' }),
      U.disclosure('查看活动量与换算步骤', 'layers', [U.dataTable([{ label: '活动' }, { label: '年度输入' }, { label: '换算方法' }, { label: periodUnit, num: true }],
        activity.records.map(row => [row.question, row.value === null ? '未填' : `${row.value} ${row.unit} · ${sources[row.method]}`,
          row.formula + (row.denominator > 1 ? `（分母 ${row.denominator}）` : ''), row.gha === null ? '待补' : fmt(periodValue(row.gha), digits)]), { label: '活动量与换算步骤' })]),
      ...res.allocation.excluded_lands.map(land => {
        const { baseline_gha, allocation_gha } = m[land].excluded;
        return U.notice('info', `${C.LAND_NAMES[land]}原研究估计（仅供对照）`, `该类按申报范围核算。下列两项不再计入合计。全国固定值 ${fmt(periodValue(baseline_gha), digits)}，估算分摊 ${fmt(periodValue(allocation_gha), digits)} ${periodUnit}。`);
      })
    ]);
    const parts = [
      { label: '食物（清单法）', value: m.food.gha, cls: 'c-food', note: '实物量 ÷ 世界单产 × 均衡因子' },
      { label: '居住能源（清单法）', value: m.housing.gha, cls: 'c-housing', note: '排放量 × K；电量 ' + (m.housing.electricity_kWh === null ? '未填' : fmt(m.housing.electricity_kWh, 0) + ' kWh（家庭）') },
      { label: '交通（清单法）', value: m.transport.gha, cls: 'c-transport', note: '排放量 × K' },
      ...['built', 'forest'].map(land => ({ label: `${C.LAND_NAMES[land]}（${sources[m[land].method]}）`, value: m[land].gha, cls: 'c-' + land, note: m[land].note })),
      { label: '校准分摊（随消费缩放）', value: a.scaled_gha, cls: 'c-scaled', note: a.ratio === null ? '待补清单' : `缩放比例 ${a.scalable_share}，消费倍数 ${a.ratio} × 商品水平 ${a.goods_level}` },
      { label: '校准分摊（国家人均固定）', value: a.fixed_gha, cls: 'c-fixed', note: '政府消费、固定资本形成等' }
    ];
    pane.append(
      U.card({ title: '个人结果（研究估计）', icon: 'user', class: 'personal-kpis' }, [U.kpiGrid([{ k: period === 'day' ? '人均生态足迹（年平均日）' : '人均生态足迹', v: T === null ? '待补数据' : period === 'day' ? fmt(display.total_gha, 6) : fmt(T, 2), u: periodUnit }, { k: '需要几个地球', v: fmt(res.planets, 2), u: `分母：世界人均承载力 ${res.world_biocapacity_per_capita} gha/年`, tone: 'blue' }, { k: '个人超载日', v: res.planets === null ? '待补数据' : res.overshoot_day_of_year === null ? '未超载' : `第 ${res.overshoot_day_of_year} 天`, u: '365 ÷ 地球数' }, { k: '清单法覆盖率', v: pct(res.coverage), u: '含固定基线和估算用量' }]), el('p', { class: 'compare-note', style: 'margin-top:.75rem', text: `${view.presentation.label}仅改变展示单位，不改变年度计算。对照：中国 2023 年人均消费足迹 ${ch['2023'].efc_percapita} gha（2026 版账户）；世界 2023 年人均生产足迹 ${w['2023'].efp_percapita} gha、2025 年估计 ${w['2025'].efp_percapita} gha；世界人均承载力 2023 年 ${w['2023'].biocap_percapita}、2025 年 ${w['2025'].biocap_percapita} gha。` })]),
      trace,
      U.card({ title: '分模块', sub: '清单法直接部分与校准分摊分开显示', icon: 'layers' }, [T === null ? U.notice('info', null, '完整合计待补。请查看缺项提示，核对活动量、共享人数和折算系数。') : U.stackedBar(parts, '个人足迹分模块构成'), U.dataTable([{ label: '模块' }, { label: periodUnit, num: true }, { label: '占总量', num: true }, { label: '说明' }], [...parts.map((x) => [x.label, fmt(periodValue(x.value), period === 'day' ? 6 : 3), T > 0 ? pct(x.value / T) : '—', x.note]), { cls: 'is-total', cells: ['合计', period === 'day' ? fmt(display.total_gha, 6) : fmt(T, 2), T > 0 ? '100%' : '—', `账户人均 ${res.baseline.national_per_capita_efc} gha；清单法覆盖的国家人均值 ${res.baseline.national_direct_gha} gha；缺口 ${res.baseline.gap} gha`] }], { label: '分模块' })]),
      U.card({ title: '六类生态足迹（教材分类）', sub: '研究估计；校准差额按中国 2023 年消费账户六类构成显式分摊', icon: 'map' }, [U.dataTable([{ label: '地类' }, { label: '清单/固定基线', num: true }, { label: '估算分摊', num: true }, { label: '合计（' + periodUnit + '）', num: true }, { label: '占总量', num: true }], C.LANDS.map((land) => { const item = display.by_land[land]; return [EF.core.land.LAND_META[land].name, fmt(item.direct_gha, period === 'day' ? 8 : 5), fmt(item.allocation_gha, period === 'day' ? 8 : 5), fmt(item.total_gha, period === 'day' ? 8 : 5), pct(item.share)]; }), { class: 'six-land-table', label: '个人完整六类生态足迹' }), U.notice('info', '六类口径与估算边界', '耕地、草地、渔场、林产品、建设用地、森林碳吸收对应国家账户六类。校准差额的地类归属是本项目估算，不是官方个人分解；直接/固定基线与估算分摊分列，不用 0 或旧值补缺。'), T === null ? null : U.bars(C.LANDS.map((land) => { const item = display.by_land[land]; return { label: C.LAND_DISPLAY_NAMES[land], value: item.total_gha || 0, share: item.share || 0, cls: 'c-' + land, valueText: fmt(item.total_gha, period === 'day' ? 8 : 5) + ' ' + periodUnit }; }))]),
      U.card({ title: '环境压力（可追溯指标）', sub: res.pressure.reference + '；不合成主观评分', icon: 'globe' }, [U.kpiGrid([{ k: '压力倍数（EF/BC）', v: fmt(res.pressure.pressure_ratio, 2), u: '需求 ÷ 承载力' }, { k: period === 'day' ? '生态赤字/盈余（年平均日）' : '生态赤字/盈余', v: fmt(periodValue(res.pressure.deficit_per_capita), period === 'day' ? 8 : 4), u: periodUnit }, { k: '碳足迹占比', v: pct(res.pressure.carbon_share), u: '碳吸收需求 ÷ 总需求', tone: 'blue' }]), el('p', { class: 'compare-note', text: res.pressure.note + ' 个人参照为世界人均承载力，不等同于本地生态赤字。' })]),
      U.card({ title: '碳排放清单', sub: '与足迹账户并行，不折算成 gha', icon: 'flame' }, [U.dataTable([{ label: '项目' }, { label: '吨 CO₂ 或 CO₂e/' + (period === 'day' ? '日' : '年'), num: true }, { label: '口径' }], [['食物', fmt(periodValue(res.co2.food_tCO2e), period === 'day' ? 8 : 3), '消费端生命周期 CO₂e（CFLCAD）'], ['居住能源', fmt(periodValue(res.co2.energy_tCO2), period === 'day' ? 8 : 3), '直接 CO₂'], ['交通', fmt(periodValue(res.co2.transport_tCO2), period === 'day' ? 8 : 3), '直接 CO₂'], { cls: 'is-total', cells: ['合计（混合口径，仅供参考）', fmt(periodValue(res.co2.mixed_total), period === 'day' ? 8 : 3), '两种口径相加，仅作量级参考'] }], { label: '碳排放清单' }), el('p', { class: 'compare-note', style: 'margin-top:.75rem', text: `对照：按 2026 版账户，中国 2023 年人均消费碳足迹 ${fmt(ch['2023'].efc_components_percapita.carbon, 3)} gha，折合 ${fmt(ch['2023'].efc_components_percapita.carbon / C.carbonK({ eqfSet: 'nfa-2026-derived' }).K, 2)} tCO₂/人（生产 + 进口 − 出口口径，含政府消费与固定资本形成）。` })])
    );
    if (res.warnings.length) pane.appendChild(U.notice('warn', '提示', res.warnings));
    if (res.missing.length) pane.appendChild(U.notice('bad', '缺项（未计入，未用零填充）', res.missing));
    pane.append(
      U.disclosure('食物分项明细', 'food', [U.dataTable([{ label: '食物' }, { label: '来源' }, { label: '数量（年）', num: true }, { label: '单产或折算值', num: true }, { label: '地类' }, { label: periodUnit, num: true }], m.food.items.map((it) => [it.name, sources[it.source], `${fmt(it.amount, 1)} ${it.unit}`, fmt(it.yield, 1) + (it.yieldFallback ? '（旧值）' : it.product === 'sugar' && res.yieldSet === 'fao-2024' ? '（估算）' : ''), C.LAND_NAMES[it.land], fmt(periodValue(it.gha), period === 'day' ? 8 : 4)]), { label: '食物分项明细' })]),
      U.disclosure('交通分项明细', 'car', [m.transport.items.length ? U.dataTable([{ label: '方式' }, { label: '年活动量' }, { label: 'tCO₂/' + (period === 'day' ? '日' : '年'), num: true }, { label: '系数' }], m.transport.items.map((it) => [it.mode, it.activity, fmt(periodValue(it.co2_t), period === 'day' ? 8 : 4), it.factor]), { label: '交通分项明细' }) : U.emptyState('未填写交通活动。', 'car')]),
      snapshotTable(res.params) || el('span', { hidden: true })
    );
  }


    return { mount: renderPersonal, refresh: () => { const pane = document.getElementById('personal-result'); if (pane) refreshPersonal(pane, false); } };
  }
  return { create, restorePersonal, personalInput, observationEditor, observationReport };
}));
