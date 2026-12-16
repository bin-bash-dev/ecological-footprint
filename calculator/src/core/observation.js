/* 实测日只计算当日直接活动的年生产力等价需求，不调用年度默认值、校准或分摊。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('./land.js'), require('./personal.js'), require('./contributions.js'), require('./economic_account.js'));
  else {
    const core = root.EF.core;
    core.observation = factory(root.EF.params, core.land, core.personal, core.contributions, core.economicAccount);
  }
}(typeof self !== 'undefined' ? self : this, function (P, L, Personal, Contributions, Dates) {
  'use strict';
  const isDate = date => Dates.isIsoDate(date) && !date.startsWith('0000-');
  const foods = P.PRODUCTS.filter(product => product.baseline);
  const personalFields = [
    ['本人居住能源（已分摊）', [['housing.electricity_kWh', '本人用电量', 'kWh'], ['housing.naturalGas_m3', '天然气', 'm3'], ['housing.lpg_kg', '液化石油气', 'kg'], ['housing.coal_kg', '生活用煤', 'kg']]],
    ['出行', [['transport.car_km', '汽油车里程（本人分摊后）', 'km'], ['transport.car_l_per100km', '汽油车百公里油耗', 'L/100km'],
      ...Personal.PASSENGER_MODES.map(([key, label]) => ['transport.' + key, label, '人公里'])]],
    ['餐食（按原料重量）', foods.map(p => ['food.' + p.id, p.name, p.unit])]
  ];
  const cityFields = [
    ['终端用电', [['energy.electricity_kWh', '全市终端用电量', 'kWh']]],
    ['当日生产', P.PRODUCTS.map(p => ['bio.' + p.id, p.name, p.unit])],
    ['终端燃料（不含发电供热用量）', P.FUELS.map(f => ['fuel.' + f.id, f.name, f.unit])]
  ];
  function fields(kind) {
    if (kind !== 'personal' && kind !== 'regional') throw new Error('仅支持个人和城市的指定实测日。');
    return L.clone(kind === 'personal' ? personalFields : cityFields);
  }
  function normalize(kind, draft) {
    const { date, source, population = null } = draft;
    if (!isDate(date)) throw new Error('请选择真实的实测日期（YYYY-MM-DD）。');
    if ((draft.kind != null && draft.kind !== kind) || (draft.days != null && draft.days !== 1)) throw new Error('核算范围或期间与实测日不符。');
    if (draft.period != null && draft.period !== 'observed') throw new Error('请单独录入该日活动，不能将年度输入改为实测日。');
    if (typeof source !== 'string' || !source.trim()) throw new Error('请填写当日数据来源。');
    const values = {}, units = {};
    for (const [, group] of fields(kind)) for (const [id, label, unit] of group) {
      const value = draft.values?.[id] ?? null;
      if (value !== null && draft.units && draft.units[id] !== unit) throw new Error(`${label}的原始单位与清单不一致。`);
      values[id] = value === null ? null : L.reqNN(value, label);
      units[id] = unit;
    }
    const personal = kind === 'personal';
    if (!personal && population !== null && (!Number.isSafeInteger(population) || population < 1)) throw new Error('当日人口必须为正整数。');
    const scope = personal ? '本人餐食、已分摊的居住能源和出行' : '全市当日生产和终端能源，不含调入调出及发电供热用燃料';
    return { kind, date, period: 'observed', days: 1, scope, source: source.trim(), values, units,
      ...(personal ? {} : { name: typeof draft.name === 'string' ? draft.name.trim() : '', population }) };
  }
  function personalRecords(values) {
    const group = key => Object.fromEntries(Object.entries(values).filter(([id]) => id.startsWith(key + '.')).map(([id, value]) => [id.split('.')[1], value]));
    return Contributions.personalVariable({ householdSize: 1, electricityMode: 'actual', housing: group('housing'),
      food: { mode: 'detailed', amounts: group('food') }, transport: { car_type: 'gasoline', ...group('transport') } }, {});
  }
  function cityRecords(values) {
    const field = id => ({ id, value: values[id], kind: 'regional' });
    return [Contributions.electricityRecord(field('energy.electricity_kWh'), {}),
      ...P.PRODUCTS.map(product => Contributions.productRecord(product, field('bio.' + product.id), {})),
      ...P.FUELS.map(fuel => Contributions.fuelRecord(fuel.id, field('fuel.' + fuel.id), {}))];
  }
  function calculate(kind, draft = {}) {
    const input = normalize(kind, draft), { values, date, period, days, scope, source } = input, personal = kind === 'personal';
    const rows = personal ? personalRecords(values) : cityRecords(values);
    if (!rows.some(row => row.value !== null)) throw new Error('请至少填写一项当日活动。确实没有时可填 0。');
    if (rows.some(row => row.co2_t != null && !L.isNum(row.co2_t))) throw new Error('活动量超出可计算范围。');
    const activity = Contributions.summarize(rows.map(row => ({ ...row, period, date, source })));
    if (activity.known_gha !== null && !L.isNum(activity.known_gha)) throw new Error('活动量合计超出可计算范围。');
    const known = activity.known_gha, energy = activity.records.filter(row => row.id.startsWith(personal ? 'housing.' : 'energy.') || row.id.startsWith('fuel.'));
    const { known_gha, total_gha, missing, coverage } = Contributions.summarize(energy);
    const comparison = { status: 'blocked', value: null, reason: '实测日只覆盖所填活动，与年度、年平均日和国家年度账户不作差值比较。' };
    const notes = [
      '当日实物量直接按世界单产和均衡因子换算，能源与里程先换算直接 CO₂，再按年固碳率换算。gha 表示按一年生产力折算的等价面积，不是当日实际占地或日生产力。',
      '缺少固定占地期间分摊和当日承载力依据，完整足迹、承载力与压力暂不计算。',
      personal ? '不补全国均值或社会分摊。用电按全国电网因子计算，公交等按人公里计算。' : '缺少当日 GDP，不计算经济强度。年度 GDP 不用于实测日。',
      comparison.reason
    ];
    return { input, result: { kind, period, date, days, scope, source, activity, known_gha: known, total_gha: null,
      energy: { known_gha, total_gha, missing, coverage },
      ...(personal ? {} : { name: input.name, population: input.population, known_per_capita: known === null || input.population === null ? null : known / input.population, economic: null }),
      presentation: { period, days, label: `指定实测日 · ${date}`, unit: personal ? 'gha/人' : 'gha' },
      fixed_gha: null, bc: null, pressure: null, comparison, notes } };
  }
  return { fields, calculate, isDate };
}));
