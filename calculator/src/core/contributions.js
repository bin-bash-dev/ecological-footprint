/* 年度未修约贡献。直接读取原始答案，避免把旧清单中的默认值当作实测量。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('./land.js'), require('./factors.js'), require('./bio.js'), require('./energy.js'), require('./carbon.js'), require('./personal.js'));
  else {
    const core = root.EF.core;
    core.contributions = factory(root.EF.params, core.land, core.factors, core.bio, core.energy, core.carbon, core.personal);
  }
}(typeof self !== 'undefined' ? self : this, function (P, L, F, Bio, Energy, Carbon, Personal) {
  'use strict';
  const NA = 'not_applicable';
  const amount = (value, id) => L.isNum(value) ? L.reqNN(value, id) : null;
  const people = n => L.isNum(n) && n > 0 ? n : null;
  const eqfSet = opts => opts.eqfSet || 'nfa-2026-derived';
  const yieldSet = opts => opts.yieldSet || 'fao-2024';
  const manual = (id, value, unit) => ({ id, value, unit, dataYear: null, source: '用户输入', confidence: 'low', url: '' });
  function factor(entry, override) {
    if (L.isNum(override)) return manual(entry.id + '.override', override, entry.unit);
    const { id, value, unit, dataYear, source, confidence, url, note } = entry;
    return { id, value, unit, dataYear, source, confidence, url, note };
  }
  function record(fields) {
    const { id, value, gha, kind = 'activity', method = 'measured', denominator = 1, factors = [] } = fields;
    const status = value === NA ? NA : L.isNum(gha) ? 'known' : 'missing';
    return { kind, method, denominator, factors, period: 'year', ...fields, status,
      value: amount(value, id), gha: status === 'known' ? gha : null };
  }
  function subtotal(rows) {
    const known = rows.filter(row => row.status === 'known');
    const missing = rows.filter(row => row.status === 'missing').map(row => row.id);
    const known_gha = known.length ? known.reduce((sum, row) => sum + row.gha, 0) : null;
    return { known_gha, total_gha: missing.length ? null : known_gha, missing,
      status: missing.length ? 'missing' : known.length ? 'known' : NA,
      coverage: known.length + missing.length ? known.length / (known.length + missing.length) : null };
  }
  function summarize(records) {
    const by_land = Object.fromEntries(L.LANDS.map(land => [land, subtotal(records.filter(row => row.land === land))]));
    const summary = subtotal(records);
    // 按稳定地类顺序合计，避免另一种加法顺序造成末位差异。
    if (summary.known_gha !== null) summary.known_gha = L.LANDS.reduce((sum, land) => sum + (by_land[land].known_gha ?? 0), 0);
    if (!summary.missing.length) summary.total_gha = summary.known_gha;
    return { records, by_land, ...summary };
  }
  function eqfFactors(opts, land) {
    const factors = [factor(P.EQF_SETS[eqfSet(opts)].entries[land])];
    if (F.scaleOf(opts) !== 1) factors.push(manual('eqfScale', opts.eqfScale, '倍'));
    return factors;
  }
  function productRecord(product, fields, opts) {
    const { id, name, land, unit, feedMethod, faoNote } = product;
    const quantity = amount(fields.value, fields.id);
    const adjusted = fields.multiplierBase;
    const input = quantity === null ? null : adjusted ? quantity * adjusted.value : quantity;
    const info = P.yieldOf(yieldSet(opts), id), override = opts.yieldOverrides?.[id];
    const y = L.isNum(override) ? manual(`yield.override.${id}`, override, unit + '/hm2') : factor(info.entry);
    const row = Bio.bioFootprint([{ product: id, amount: input }], opts).items[0];
    const exporting = fields.flow === 'bioExports';
    return record({ question: name, unit, land, ...fields, amount: input, amount_unit: unit,
      factors: [...(adjusted ? [adjusted] : []), y, ...eqfFactors(opts, land)],
      yieldFallback: !L.isNum(override) && info.fallback, feedMethod: feedMethod || null, limitation: faoNote,
      formula: (exporting ? '−' : '') + (adjusted ? '档位倍率 × 人均量' : '数量') + ' ÷ 世界单产 × 均衡因子',
      gha: row ? (exporting ? -row.gha : row.gha) : null });
  }
  function areaRecord(land, fields, opts) {
    const yfSet = opts.yfSet || 'china-2026-derived', combined = yfSet === 'account-gha-per-ha';
    const conversion = F.bcFactor(yfSet, opts, land), denominator = fields.denominator === undefined ? 1 : fields.denominator;
    const factors = [factor(P.YF_SETS[yfSet].entries[land])];
    if (!combined) factors.push(...eqfFactors(opts, land === 'built' ? 'crop' : land));
    else if (F.scaleOf(opts) !== 1) factors.push(manual('eqfScale', opts.eqfScale, '倍'));
    const area = amount(fields.value, fields.id), shared = fields.unit === 'm2';
    return record({ land, factors, ...fields, formula: (shared ? '占地面积 ÷ 共享人数 ÷ 10000' : '面积') +
      (combined ? ' × 账户每公顷承载力' : ' × 产量因子 × 均衡因子'),
      gha: shared ? Personal.sharedAreaGha(area, denominator, conversion) : area === null ? null : area * conversion });
  }
  function carbonRecord(fields, co2, opts) {
    const k = Carbon.carbonK(opts), { denominator = 1 } = fields;
    const factors = [...fields.factors, factor(P.CARBON.S, opts.S), factor(P.get('carbon.ocean.' + k.oceanMode)), ...eqfFactors(opts, 'forest')];
    return record({ ...fields, factors, land: 'carbon', co2_t: co2, K: k.K,
      formula: fields.formula + ' × K ÷ 分母；K = 12/44 × (1 − 海洋吸收份额) × 林地均衡因子 ÷ 固碳率',
      gha: co2 === null ? null : co2 === 0 ? 0 : denominator === null ? null : co2 * k.K / denominator });
  }
  function fuelRecord(id, fields, opts, energy = {}, divisor = 1) {
    const fuel = P.fuel(id);
    if (!fuel) throw new Error('未知燃料 ' + id);
    const overrides = { ncv: energy.ncv?.[id], cc: energy.cc?.[id], ox: energy.ox?.[id] };
    const factors = Object.entries(overrides).map(([key, value]) => factor(fuel[key + 'Entry'], value));
    const quantity = amount(fields.value, fields.id);
    const co2 = quantity === null ? null : quantity === 0 ? 0 : Energy.fuelCO2(id, quantity / divisor, overrides).co2_t;
    return carbonRecord({ question: fuel.name, unit: fuel.unit, ...fields, factors,
      formula: '燃料量' + (divisor === 1 ? '' : ' ÷ 1000') + ' × 低位热值 ÷ 1000 × 含碳量 × 氧化率 × 44/12' }, co2, opts);
  }
  function grid(value) {
    const national = P.ELECTRICITY.national;
    return factor(national, L.isNum(value) && value !== national.value ? L.reqNN(value, 'gridFactor') : null);
  }
  function electricityRecord(fields, opts, gridFactor) {
    const base = fields.multiplierBase, emission = grid(gridFactor), quantity = amount(fields.value, fields.id);
    const kWh = quantity === null ? null : base ? quantity * base.value : quantity;
    return carbonRecord({ unit: 'kWh', question: '用电量', ...fields, factors: base ? [base, emission] : [emission],
      formula: (base ? '档位倍率 × 人均用电量' : '用电量') + ' × 电力因子 ÷ 1000' }, kWh === null ? null : kWh * emission.value / 1000, opts);
  }
  function carRecord(transport, opts) {
    const { car_type: type, car_km: value } = transport;
    const fields = { id: 'transport.car_km', question: '小汽车里程', unit: 'km', value };
    const km = amount(value, fields.id);
    if (type === 'ev') {
      const kWh = amount(transport.ev_kWh, 'ev_kWh'), emission = grid(opts.gridFactor);
      const conflict = km === 0 && kWh > 0;
      const co2 = km === null || conflict ? null : km === 0 ? 0 : kWh === null ? null : kWh * emission.value / 1000;
      return carbonRecord({ ...fields, factors: [manual('ev_kWh', kWh, 'kWh'), emission],
        limitation: conflict ? '里程为零但用电量大于零，请核对。' : null, formula: '实测车用电量 × 电力因子 ÷ 1000' }, co2, opts);
    }
    const liters = amount(transport.car_l_per100km, 'car_l_per100km');
    const fuel = ['gasoline', 'diesel'].includes(type) ? P.fuel(type) : null;
    const density = fuel ? Personal.carDensity(type) : null;
    const factors = [manual('car_l_per100km', liters, 'L/100km')];
    if (fuel) factors.push({ ...factor(P.CO2E[type]), id: 'density.' + type, unit: 'kg/L', value: density },
      ...[fuel.ncvEntry, fuel.ccEntry, fuel.oxEntry].map(entry => factor(entry)));
    const co2 = km === 0 ? 0 : km === null || !fuel || liters === null ? null : Energy.fuelCO2(type, Personal.carFuelTonnes(km, liters, type)).co2_t;
    return carbonRecord({ ...fields, factors, formula: '里程 × 百公里油耗 ÷ 100 × 密度 ÷ 1000 × 低位热值 ÷ 1000 × 含碳量 × 氧化率 × 44/12' }, co2, opts);
  }
  function personalVariable(input, opts) {
    const { food = {}, housing = {}, quick = {}, transport = {} } = input;
    const area = ['urban', 'rural'].includes(input.area) ? input.area : 'national';
    const amounts = food.mode === 'detailed' ? Personal.foodAmounts(input, area) : null;
    const rows = P.PRODUCTS.filter(p => p.baseline).map(product => {
      const id = 'food.' + product.id;
      if (amounts) {
        const ref = amounts[product.id];
        if (ref.source !== 'national') return productRecord(product, { id, value: food.amounts?.[product.id] }, opts);
        const row = productRecord(product, { id, value: ref.amount, method: 'national' }, opts);
        row.factors.unshift(factor(P.get(`food.${product.id}.national`)));
        return row;
      }
      const group = Personal.PROD_GROUP[product.id];
      const key = Object.hasOwn(food.answers || {}, product.id) ? product.id : group;
      return productRecord(product, { id, value: food.answers?.[key], method: 'band', unit: '倍', answer: key,
        question: key === group ? Personal.QUICK[group].label : product.name, multiplierBase: factor(P.get(`food.${product.id}.${area}`)) }, opts);
    });
    const denominator = input.householdConfirmed === false ? null : people(input.householdSize);
    const detailed = input.electricityMode === 'actual' || (input.electricityMode !== 'quick' && housing.electricity_kWh != null);
    rows.push(electricityRecord(detailed ? { id: 'housing.electricity_kWh', value: housing.electricity_kWh, denominator } :
      { id: 'housing.electricity_kWh', value: quick.electricity, method: 'band', unit: '倍', multiplierBase: factor(P.get('base.residential_electricity_percapita')) }, opts, opts.gridFactor));
    for (const [id, key, unit] of [['naturalgas', 'naturalGas_m3', 'm3'], ['lpg', 'lpg_kg', 'kg'], ['rawcoal', 'coal_kg', 'kg']]) {
      rows.push(fuelRecord(id, { id: 'housing.' + key, value: housing[key], unit, denominator }, opts, {}, 1000));
    }
    rows.push(carRecord(transport, opts));
    for (const [key, question, emission] of Personal.PASSENGER_MODES) {
      const value = transport[key], quantity = amount(value, key);
      rows.push(carbonRecord({ id: 'transport.' + key, question, unit: '人公里', value, factors: [factor(emission)],
        formula: '人公里 × 排放因子 ÷ 1000000' }, quantity === null ? null : Personal.passengerCO2(quantity, emission.value), opts));
    }
    return rows;
  }
  function researchEstimate(input, opts, variable, materials, conversions) {
    const account = factor(P.get('acct.china.2023.efc_percapita'));
    const components = P.ACCOUNTS.china['2023'].efc_components_percapita;
    const component = land => ({ ...account, id: account.id + '.' + land, value: components[land] });
    const excluded = materials.map(row => row.land);
    const records = [...variable, ...materials, ...conversions];
    for (const land of ['forest', 'built']) {
      if (excluded.includes(land)) continue;
      records.push(record({ id: 'baseline.' + land, land, question: L.LAND_META[land].name, kind: 'baseline', method: 'national',
        value: components[land], unit: account.unit, factors: [component(land)], formula: '中国 2023 年人均分项', gha: components[land] }));
    }
    const national = Personal.getNatBaseline(eqfSet(opts), yieldSet(opts), opts);
    const goods = amount(Object.hasOwn(input, 'goodsLevel') ? input.goodsLevel : input.quick?.goods, 'goodsLevel');
    const share = factor(P.SERVICE.scalableShare, input.scalableShare);
    if (share.value < 0 || share.value > 1) throw new Error('参数 scalableShare 必须在 0—1 之间');
    const direct = subtotal(variable).total_gha;
    const model = goods === null || direct === null ? null : Personal.calibrate(direct, national, share.value, goods, excluded);
    for (const land of L.LANDS) {
      if (excluded.includes(land)) continue;
      records.push(record({ id: 'allocation.' + land, land, question: '商品与私人服务消费水平', value: goods, unit: '倍',
        kind: 'allocation', method: 'model', factors: [account, component(land), share], direct_gha: direct,
        national_variable_gha: national.variableNat, gap_gha: national.gap, denominator: L.sumLands(components),
        formula: 'max(差额, 0) × (1 − 可调比例 + 可调比例 × 本人可变量 ÷ 全国可变量 × 消费倍数) × 全国分项 ÷ 全国分项和',
        gha: model?.byLand[land] ?? null }));
    }
    return summarize(records);
  }
  function personalContributions(input = {}, opts = {}) {
    const variable = personalVariable(input, opts);
    const wood = productRecord(P.product('timber'), { id: 'timber_m3', value: input.timber_m3 }, opts);
    const built = areaRecord('built', { id: 'builtUp_m2', value: input.builtUp_m2, question: '实际占地', unit: 'm2',
      denominator: Number.isInteger(input.builtUsers) ? people(input.builtUsers) : null }, opts);
    const conversions = Personal.unsupportedInputs(input).map(({ entry, ...row }) => record({ ...row, factors: [factor(entry)],
      formula: row.gha === 0 ? '活动量为零，无需换算' : entry.note }));
    const records = [...variable, wood, built, ...conversions];
    const research = researchEstimate(input, opts, variable, [wood, built].filter(row => row.value !== null),
      conversions.filter(row => row.value !== null));
    const measured = research.records.filter(row => row.method === 'measured' && row.status === 'known').reduce((sum, row) => sum + row.gha, 0);
    return { activity: summarize(records), research, traceable_coverage: research.total_gha > 0 ? measured / research.total_gha : null };
  }
  function regionalContributions(input = {}, opts = {}) {
    const population = L.reqPos(input.population, 'population'), year = input.year ?? null;
    const energy = input.energy || {}, areas = input.areas || {};
    const regional = { kind: 'regional', year };
    const flows = flow => (input[flow] || []).map(({ product, amount: value }, index) => {
      const item = P.product(product);
      if (!item) throw new Error('未知产品 ' + product);
      return productRecord(item, { ...regional, flow, value, id: `${flow}.${index}.${product}` }, opts);
    });
    const production = flows('bio');
    for (const land of ['crop', 'forest', 'grazing', 'fishing']) {
      if (!production.some(row => row.land === land)) production.push(record({ ...regional, id: 'bio.' + land, land,
        question: L.LAND_META[land].name, unit: '产品实物量', formula: '待提供产品数量和单位', value: null, gha: null }));
    }
    production.push(areaRecord('built', { ...regional, id: 'builtUp_ha', question: '建设用地占地', value: input.builtUp_ha, unit: 'ha' }, opts));
    const fuels = Object.entries(energy.fuels || {});
    for (const [fuel, value] of fuels) {
      production.push(fuelRecord(fuel, { ...regional, id: 'energy.fuels.' + fuel, value }, opts, energy));
    }
    if (energy.boundary === 'terminal') {
      production.push(electricityRecord({ ...regional, id: 'energy.electricity_kWh', value: energy.electricity_kWh }, opts, energy.gridFactor));
    } else if (!fuels.length) {
      production.push(record({ ...regional, id: 'energy.fuels', land: 'carbon', question: '一次能源', unit: '燃料实物量',
        formula: '待提供燃料数量和单位', value: null, gha: null }));
    }
    const supply = L.LAND5.map(land => areaRecord(land, { ...regional, id: 'areas.' + land, question: L.LAND_META[land].name, value: areas[land], unit: 'ha' }, opts));
    if (Object.hasOwn(areas, 'orchard')) supply.push(areaRecord('crop', { ...regional, id: 'areas.orchard', question: '园地', value: areas.orchard, unit: 'ha' }, opts));
    const trade = [...flows('bioImports'), ...flows('bioExports')];
    const region = records => {
      const summary = summarize(records);
      return { ...summary, year, population, per_capita: summary.total_gha === null ? null : summary.total_gha / population };
    };
    return { production: region(production), supply: { ...region(supply), carbon_supply: NA },
      consumption: trade.length ? { ...region([...production, ...trade]), scope: '仅调整生物资源调入调出' } : null };
  }
  const SOURCE_KINDS = [['yield.override', '世界单产（手动）'], ['yield', '世界单产'], ['eqfScale', '均衡因子倍率（手动）'], ['eqf', '均衡因子'], ['yf', '产量因子'],
    ['fuel', '燃料热值、含碳量与氧化率'], ['elec', '电力排放因子'], ['gridFactor', '电力排放因子（手动）'], ['carbon', '森林固碳率与海洋吸收']];
  const sourceKind = id => (SOURCE_KINDS.find(([prefix]) => id === prefix || id.startsWith(prefix + '.')) || [null, id.split('.')[0]])[1];
  const compactRecord = (row, side) => ({ id: row.id, side, land: row.land, question: row.question, value: row.value, unit: row.unit, gha: row.gha, status: row.status, formula: row.formula,
    factors: row.factors.map(({ id, value, unit, dataYear, source, url }) => ({ id, value, unit, dataYear: dataYear ?? null, source: source || '', url: url || '' })) });
  const subtotalView = summary => ({ status: summary.status, total_gha: summary.total_gha, known_gha: summary.known_gha, missing: [...summary.missing], coverage: summary.coverage });
  function landSources(rows) {
    const kinds = new Map();
    for (const row of rows) for (const factor of row.factors) {
      const label = sourceKind(factor.id), entry = kinds.get(label) || { label, years: new Set(), sources: new Set(), urls: new Set() };
      if (factor.dataYear !== null) entry.years.add(factor.dataYear);
      if (factor.source) entry.sources.add(factor.source);
      if (factor.url) entry.urls.add(factor.url);
      kinds.set(label, entry);
    }
    return [...kinds.values()].map(entry => ({ label: entry.label, years: [...entry.years].sort(), sources: [...entry.sources], urls: [...entry.urls] }));
  }
  /** 区域六类展示：需求六类（生产、仅生物资源调整的消费）、供给五类，逐类列缺项与系数来源。 */
  function regionalSixClasses(input = {}, opts = {}) {
    const { production, consumption, supply } = regionalContributions(input, opts);
    const trade = consumption ? consumption.records.filter(row => row.flow === 'bioImports' || row.flow === 'bioExports') : [];
    const records = [...production.records.map(row => compactRecord(row, 'production')), ...trade.map(row => compactRecord(row, row.flow)),
      ...supply.records.map(row => compactRecord(row, 'supply'))];
    const rows = L.LANDS.map(land => {
      const own = records.filter(row => row.land === land);
      return { land, name: L.LAND_META[land].name, supply_applicable: L.LAND_META[land].supply,
        production: subtotalView(production.by_land[land]), consumption: consumption ? subtotalView(consumption.by_land[land]) : null, supply: subtotalView(supply.by_land[land]),
        missing: own.filter(row => row.status === 'missing').map(({ id, side, question }) => ({ id, side, question })), sources: landSources(own) };
    });
    return { year: input.year ?? null, population: production.population, rows, records,
      totals: { production: { ...subtotalView(production), per_capita: production.per_capita },
        consumption: consumption ? { ...subtotalView(consumption), per_capita: consumption.per_capita, scope: consumption.scope } : null,
        supply: { ...subtotalView(supply), per_capita: supply.per_capita, carbon_supply: NA } } };
  }
  return { personalContributions, regionalContributions, regionalSixClasses, personalVariable, productRecord, electricityRecord, fuelRecord, summarize };
}));
