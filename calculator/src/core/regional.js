/* 城市生产/消费核算与敏感性；公开结果只含可序列化业务字段。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('./land.js'), require('./factors.js'), require('./carbon.js'), require('./energy.js'), require('./bio.js'), require('./biocapacity.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.regional = factory(root.EF.params, root.EF.core.land, root.EF.core.factors, root.EF.core.carbon, root.EF.core.energy, root.EF.core.bio, root.EF.core.biocapacity); }
}(typeof self !== 'undefined' ? self : this, function (P, L, F, Carbon, Energy, Bio, BC) {
  'use strict';
  const BIO_LANDS = ['crop', 'forest', 'grazing', 'fishing'];
  const snapCache = Object.create(null);
  const cachedSnap = (key, ids) => { if (!snapCache[key]) snapCache[key] = P.snapshot(ids); return snapCache[key].map((item) => ({ ...item })); };
  function evaluateRegional(input = {}, opts = {}) {
    input = input || {}; opts = opts || {}; const population = L.reqPos(input.population, 'population'), eqfSet = opts.eqfSet || 'nfa-2026-derived', yfSet = opts.yfSet || 'china-2026-derived', yieldSet = opts.yieldSet || 'fao-2024', scale = F.scaleOf(opts);
    const bioOpts = { eqfSet, yieldSet, yieldOverrides: opts.yieldOverrides, eqfScale: scale };
    const bio = Bio.bioFootprint(input.bio || [], bioOpts), energy = Energy.energyFootprint(input.energy || {}, opts);
    const builtFactor = F.bcFactor(yfSet, opts, 'built'), builtHa = L.isNum(input.builtUp_ha) ? L.reqNN(input.builtUp_ha, 'builtUp_ha') : null;
    const productionMissing = [...bio.missing, ...energy.missing];
    if (!input.bio?.length) productionMissing.push('bio');
    else if (opts.requireLandClasses) for (const land of BIO_LANDS) if (!input.bio.some((row) => P.product(row.product).land === land)) productionMissing.push('bio.' + land);
    const fuelEntries = Object.entries(input.energy?.fuels || {}), blankFuels = fuelEntries.filter(([, value]) => !L.isNum(value)).map(([id]) => 'fuels.' + id);
    productionMissing.push(...blankFuels);
    if (energy.boundary === 'primary' && !blankFuels.length && !fuelEntries.some(([, value]) => L.isNum(value))) productionMissing.push('fuels');
    const production = { ...bio.gha_by_land, carbon: bio.gha_by_land.carbon + energy.gha };
    if (builtHa !== null) production.built += builtHa * builtFactor; else productionMissing.push('builtUp_ha');
    const warnings = new Set([...bio.warnings, ...energy.warnings]), tradeMissing = [], yields = new Map();
    const collectYields = (items) => {
      for (const item of items) {
        if (yields.has(item.product)) continue;
        const entry = L.isNum(opts.yieldOverrides?.[item.product]) ? { id: `yield.override.${item.product}`, value: item.yield, unit: item.unit + '/hm2', dataYear: null, source: '用户手动指定', url: '', confidence: 'low' } : { ...P.yieldOf(yieldSet, item.product).entry };
        yields.set(item.product, entry);
      }
    };
    collectYields(bio.items); let consumption = null;
    if (input.bioImports?.length || input.bioExports?.length) {
      const trade = (key) => {
        const flows = Bio.bioFootprint(input[key], bioOpts); collectYields(flows.items);
        for (const warning of flows.warnings) warnings.add(warning);
        for (const missing of flows.missing) tradeMissing.push(`${key}.${missing}`);
        return flows.gha_by_land;
      };
      const imports = trade('bioImports'), exports = trade('bioExports');
      if (!tradeMissing.length) {
        consumption = L.addLands(L.addLands(production, imports), exports, -1);
        warnings.add('消费口径只调整了生物资源项，能源与隐含碳的调入调出未调整，不能称为完整消费足迹。');
      }
    }
    const bc = BC.biocapacity(input.areas || {}, { eqfSet, yfSet, eqfScale: scale, population });
    const canCompare = bc.gha_total !== null && !productionMissing.length, efTotal = L.sumLands(production), efcTotal = consumption ? L.sumLands(consumption) : null, carbonShare = efTotal > 0 ? production.carbon / efTotal : null;
    const missingLand = new Set();
    for (const key of productionMissing) {
      if (key === 'bio') for (const land of BIO_LANDS) missingLand.add(land);
      else if (key.startsWith('bio.')) missingLand.add(key.slice(4));
      else if (key === 'builtUp_ha') missingLand.add('built');
      else if (key === 'electricity' || key === 'fuels' || key.startsWith('fuels.')) missingLand.add('carbon');
      else { const product = P.product(key.split('（')[0]); if (product) missingLand.add(product.land); }
    }
    if (energy.missing.length) missingLand.add('carbon');
    const perCapita = (lands, missing = new Set()) => L.roundLands(Object.fromEntries(L.LANDS.map((land) => [land, missing.has(land) ? null : L.isNum(lands[land]) ? lands[land] / population : null])), 8);
    const byLand = (lands) => Object.fromEntries(L.LANDS.map((land) => [land, missingLand.has(land) ? null : L.round(lands[land])]));
    const bcDeducted = bc.gha_total === null ? null : bc.gha_total * 0.88;
    const out = {
      name: input.name || '', year: input.year || null, population, boundary: consumption ? 'production+consumption' : 'production',
      ef_production: { missing: productionMissing, gha_by_land: byLand(production), percapita_by_land: perCapita(production, missingLand), gha: L.round(efTotal), per_capita: L.round(efTotal / population) },
      ef_consumption: consumption ? { missing: [...productionMissing], gha_by_land: byLand(consumption), percapita_by_land: perCapita(consumption, missingLand), gha: L.round(efcTotal), per_capita: L.round(efcTotal / population) } : null,
      bc: { known_gha: L.round(bc.known_gha), missing: bc.missing, gha_by_land: L.roundLands(bc.gha_by_land), percapita_by_land: perCapita(bc.gha_by_land), gha: L.round(bc.gha_total), gha_deducted: L.round(bcDeducted), per_capita: L.round(bc.gha_per_capita), per_capita_deducted: L.round(bc.gha_per_capita_deducted), factor_by_land: bc.factor_by_land, carbon_supply: 'not_applicable' },
      deficit_gha: !canCompare ? null : L.round(efTotal - bc.gha_total), deficit_gha_deducted: !canCompare ? null : L.round(efTotal - bcDeducted),
      deficit_per_capita: !canCompare ? null : L.round(efTotal / population - bc.gha_per_capita), deficit_per_capita_deducted: !canCompare ? null : L.round(efTotal / population - bc.gha_per_capita_deducted),
      carbon_share: carbonShare === null ? null : L.round(carbonShare),
      carbon: { co2_t: L.round(energy.co2_t), K: L.round(energy.K), K_low: L.round(energy.K_low), K_high: L.round(energy.K_high), gha: L.round(energy.gha), gha_low: L.round(energy.gha_low), gha_high: L.round(energy.gha_high) },
      bio_items: bio.items, energy_detail: energy, coverage: { bio_items: bio.items.length, fuels: energy.byFuel.length, missing: productionMissing.concat(bc.missing, tradeMissing) },
      warnings: [...warnings], eqfSet, yfSet, yieldSet,
      params: [...yields.values(), ...cachedSnap(`r|${eqfSet}|${yfSet}`, [...L.LAND5.map((land) => `eqf.${eqfSet}.${land}`), ...['crop', 'forest', 'grazing', 'fishing'].map((land) => `yf.${yfSet}.${land}`), 'carbon.S', 'carbon.S.low', 'carbon.S.high', 'carbon.ocean.account', 'carbon.ocean.anthro'])]
    };
    const raw = { efTotal, bcTotal: bc.gha_total, carbonGha: energy.gha, builtGha: builtHa !== null ? builtHa * builtFactor : 0, co2_t: energy.co2_t };
    /* 旧属性测试/调用方的只读兼容出口；本模块内部不读取它。 */
    Object.defineProperty(out, '_raw', { value: raw, enumerable: false });
    return { out, raw };
  }
  function regionalFootprint(input = {}, opts = {}) { return evaluateRegional(input, opts).out; }
  function regionalSensitivity(input, opts = {}) {
    const evaluated = evaluateRegional(input, opts), base = evaluated.out, { efTotal, bcTotal, carbonGha, builtGha, co2_t } = evaluated.raw;
    const population = base.population, nonCarbon = efTotal - carbonGha, scale = F.scaleOf(opts), areas = input.areas || {};
    const row = (label, ef, bc, carbon, p = population) => ({ label, ef_per_capita: L.round(ef / p), carbon_share: ef > 0 ? L.round(carbon / ef) : null, bc_per_capita: bc === null ? null : L.round(bc / p), bc_deducted: bc === null ? null : L.round(bc * 0.88 / p), deficit: bc === null || base.ef_production.missing.length ? null : L.round((ef - bc * 0.88) / p) });
    const kAnthro = Carbon.carbonK({ ...opts, oceanMode: 'anthro' }).K;
    const bioLegacy = Bio.bioGhaScalar(input.bio, base.eqfSet, 'legacy-1990s', opts.yieldOverrides, scale);
    const legacyOpts = { ...opts, eqfSet: 'legacy-1999', yfSet: 'italy-1999' }, carbon1999 = co2_t * Carbon.carbonK(legacyOpts).K;
    const bio1999 = Bio.bioGhaScalar(input.bio, 'legacy-1999', base.yieldSet, opts.yieldOverrides, scale);
    const built1999 = L.isNum(input.builtUp_ha) ? input.builtUp_ha * F.bcFactor('italy-1999', legacyOpts, 'built') : 0;
    const bc1999 = BC.biocapacity(areas, legacyOpts).gha_total;
    return { base, rows: [
      { label: '基准', ef_per_capita: base.ef_production.per_capita, bc_per_capita: base.bc.per_capita, bc_deducted: base.bc.per_capita_deducted, deficit: base.deficit_per_capita_deducted, carbon_share: base.carbon_share },
      row('均衡因子 −10%', efTotal * 0.9, bcTotal === null ? null : bcTotal * 0.9, carbonGha * 0.9),
      row('均衡因子 +10%', efTotal * 1.1, bcTotal === null ? null : bcTotal * 1.1, carbonGha * 1.1),
      row('森林固碳率取上界 1.10（碳足迹最小）', nonCarbon + base.energy_detail.gha_low, bcTotal, base.energy_detail.gha_low),
      row('森林固碳率取下界 0.36（碳足迹最大）', nonCarbon + base.energy_detail.gha_high, bcTotal, base.energy_detail.gha_high),
      row('海洋吸收份额改用人为排放口径', nonCarbon + co2_t * kAnthro, bcTotal, co2_t * kAnthro),
      row('世界单产改用 1990 年代旧值', bioLegacy + builtGha + carbonGha, bcTotal, carbonGha),
      row('均衡因子改用 1999 年意大利算例', bio1999 + built1999 + carbon1999, bc1999, carbon1999),
      row('人口 +5%', efTotal, bcTotal, carbonGha, population * 1.05),
      row('人口 −5%', efTotal, bcTotal, carbonGha, population * 0.95)
    ] };
  }
  const DEDUCTION = 0.88;
  const numberOrNull = (value) => (L.isNum(value) ? value : null);
  const landValues = (read) => Object.fromEntries(L.LANDS.map((land) => [land, numberOrNull(read(land))]));
  const ratio = (demand, supply) => (L.isNum(demand) && L.isNum(supply) && supply > 0 ? L.round(demand / supply, 6) : null);
  const difference = (a, b) => (L.isNum(a) && L.isNum(b) ? L.round(a - b, 6) : null);
  const OCEAN_TEXT = { account: '账户口径（÷ 化石排放）', anthro: '人为排放口径（÷ 人为排放）' };
  const setLabel = (sets, id) => (sets && sets[id] && sets[id].label) || id;
  const PARAMETER_TEXT = {
    eqfSet: (value) => '均衡因子 ' + setLabel(P.EQF_SETS, value), yfSet: (value) => '产量因子 ' + setLabel(P.YF_SETS, value), yieldSet: (value) => '世界单产 ' + setLabel(P.YIELD_SETS, value),
    oceanMode: (value) => '海洋吸收份额 ' + (OCEAN_TEXT[value] || value), gridFactor: (value) => `电网因子 ${value} kgCO₂/kWh`, scalableShare: (value) => `社会分摊可调比例 ${value}`
  };
  const parameterText = (options, keys) => (options ? keys.filter((key) => options[key] !== undefined && options[key] !== null).map((key) => PARAMETER_TEXT[key](options[key])).join('；') : '') || '未记录';
  const PERSON_META = { key: 'person', label: '本人问卷', basis: 'consumption-research', year: null,
    year_note: '问卷未记录日期，按一年活动填写；食物基线 2024 年，校准账户中国 2023 年',
    boundary: '研究估计：本人清单 + 全国固定基线 + 校准分摊（消费口径）',
    pressure_reference: '世界人均生物承载力（2025 估计）', deduction: '不扣 12%（个人参照没有该惯例）' };
  function personColumn(snapshot) {
    if (!snapshot || !snapshot.result) return { ...PERSON_META, status: 'missing', denominator: '本人 1 人', parameters: '未填写', per_capita: null, percapita_by_land: landValues(() => null), carbon_share: null, pressure_ratio: null, biocapacity_per_capita: null, traceable_coverage: null, missing: [], snapshot: null };
    const result = snapshot.result, pressure = result.pressure || {}, complete = L.isNum(result.total_gha) && pressure.status !== 'missing-demand', options = snapshot.options || null;
    return { ...PERSON_META, status: complete ? 'complete' : 'partial',
      denominator: L.isNum(result.householdSize) ? `本人 1 人；家庭能源按共同居住 ${result.householdSize} 人分摊` : '本人 1 人',
      parameters: parameterText(options, ['eqfSet', 'yieldSet', 'oceanMode', 'gridFactor', 'scalableShare']),
      per_capita: numberOrNull(result.total_gha), percapita_by_land: landValues((land) => result.by_land && result.by_land[land] && result.by_land[land].total_gha),
      carbon_share: numberOrNull(pressure.carbon_share), pressure_ratio: numberOrNull(pressure.pressure_ratio), biocapacity_per_capita: numberOrNull(result.world_biocapacity_per_capita),
      traceable_coverage: numberOrNull(result.traceable_coverage), missing: [...(result.missing || [])],
      snapshot: { source: snapshot.source || 'personal-page', sequence: snapshot.sequence ?? null, published_at: snapshot.publishedAt || null, input: L.clone(snapshot.input || null), options: L.clone(options) } };
  }
  function cityColumn(result, input = {}) {
    const ef = result.ef_production, bc = result.bc, complete = !ef.missing.length, population = result.population;
    const bcDeducted = L.isNum(bc.gha) ? bc.gha * DEDUCTION : null, popType = input.popType || '人口', options = result.options || { eqfSet: result.eqfSet, yfSet: result.yfSet, yieldSet: result.yieldSet };
    return { key: 'city', label: '城市人均', basis: 'production', status: complete ? 'complete' : 'partial', name: result.name || '', year: result.year ?? null,
      population, population_type: input.popType || null, denominator: `全市总量 ÷ ${popType} ${population.toLocaleString('zh-CN')} 人（只换算一次）`,
      boundary: result.ef_consumption ? '生产口径（本地生产压力）；消费口径只调整了生物资源调入调出' : '生产口径（本地生产压力）',
      energy_boundary: input.energy ? input.energy.boundary || null : null, factor_sets: { eqfSet: result.eqfSet, yfSet: result.yfSet, yieldSet: result.yieldSet },
      options: L.clone(options), parameters: parameterText(options, ['eqfSet', 'yfSet', 'yieldSet', 'oceanMode']),
      total_gha: ef.gha, per_capita: ef.per_capita, percapita_by_land: landValues((land) => ef.percapita_by_land && ef.percapita_by_land[land]),
      consumption_per_capita: result.ef_consumption ? result.ef_consumption.per_capita : null, carbon_share: complete ? numberOrNull(result.carbon_share) : null,
      biocapacity_per_capita: bc.per_capita, biocapacity_per_capita_deducted: bc.per_capita_deducted,
      pressure_ratio: complete ? ratio(ef.gha, bc.gha) : null, pressure_ratio_deducted: complete ? ratio(ef.gha, bcDeducted) : null,
      pressure_reference: '当前区域承载力', deduction: '承载力扣 12% 与不扣分列（国内文献惯例）', missing: [...ef.missing], supply_missing: [...bc.missing] };
  }
  function countryColumn(account) {
    const consumption = account.ef_consumption, production = account.ef_production, bc = account.bc;
    return { key: 'country', label: `${account.name}账户`, basis: 'consumption', status: consumption ? 'complete' : 'partial', name: account.name, year: account.year, population: account.population,
      denominator: `账户人口 ${account.population.toLocaleString('zh-CN')} 人；直接取人均分项`, boundary: '消费口径（生产 + 进口 − 出口），含政府消费与固定资本形成',
      parameters: 'NEFBA 2026 公布分项（无可调参数）',
      per_capita: consumption ? consumption.per_capita : null, percapita_by_land: landValues((land) => consumption && consumption.percapita_by_land[land]),
      production_per_capita: production.per_capita, production_by_land: landValues((land) => production.percapita_by_land && production.percapita_by_land[land]),
      carbon_share: consumption ? ratio(consumption.percapita_by_land.carbon, consumption.per_capita) : null, biocapacity_per_capita: bc.per_capita,
      pressure_ratio: consumption ? ratio(consumption.gha, bc.gha) : null, pressure_reference: `${account.name} ${account.year} 账户承载力`, deduction: '不扣 12%（国家账户没有固定扣除比例）',
      source: account.account ? account.account.source : null, url: account.account ? account.account.url : null };
  }
  function comparisonDifferences(person, city, country) {
    const cityBlocked = city.status === 'complete' ? null : '城市生产足迹只有已知小计，不计算差值。';
    const personBlocked = person.status === 'missing' ? '没有本人有效问卷快照。' : person.status === 'complete' ? null : '本人结果有缺项，不计算差值。';
    const cityCautions = [`年份：城市 ${city.year ?? '未填'} 年，${country.name}账户 ${country.year} 年${city.year === country.year ? '' : '，年份不同'}。`,
      `系数：城市用所选均衡因子 ${city.factor_sets.eqfSet}、单产 ${city.factor_sets.yieldSet}；账户为 NEFBA 2026 公布分项。`,
      city.energy_boundary === 'terminal' ? '能源边界：城市为终端口径（电力按排放因子计），账户按生产侧排放核算。' : '能源边界：城市为一次能源口径，账户按生产侧排放核算。'];
    return [
      { key: 'city-country', pair: ['city', 'country'], basis: 'production', label: `城市人均 − ${country.name}人均（均为生产口径）`, status: cityBlocked ? 'blocked' : 'reference', reason: cityBlocked,
        value: cityBlocked ? null : difference(city.per_capita, country.production_per_capita),
        by_land: cityBlocked ? null : landValues((land) => difference(city.percapita_by_land[land], country.production_by_land[land])), cautions: cityCautions },
      { key: 'person-country', pair: ['person', 'country'], basis: 'consumption', label: `本人 − ${country.name}人均消费足迹（相对消费基准）`, status: personBlocked ? 'blocked' : 'reference', reason: personBlocked,
        value: personBlocked ? null : difference(person.per_capita, country.per_capita), by_land: null,
        cautions: [`本人结果是研究估计，校准分摊按${country.name} ${country.year} 年消费账户六类构成计算；差值反映本人填写和档位相对全国参照的偏离，不是官方个人分解。`] },
      { key: 'person-city', pair: ['person', 'city'], basis: 'cross', label: '本人与城市人均', status: 'explain-only', reason: null, value: null, by_land: null,
        cautions: ['本人为消费口径研究估计（含政府消费与固定资本形成分摊），城市人均为本地生产压力 ÷ 常住人口；边界不同，不相减，也不据此判断高低。'] }
    ];
  }
  /** personal：本人最近有效问卷快照 { result, input, options, source, sequence, publishedAt }，options 为问卷所选参数；city：{ result, input } 为区域页同一快照；country：国家账户结果。 */
  function crossScaleComparison({ personal = null, city, country } = {}) {
    if ([personal?.result, city?.result, country].some(result => result?.period === 'observed')) {
      return { status: 'blocked', reason: '实测日与年度账户的期间不同，不能计算跨周期差值。', differences: [] };
    }
    const person = personColumn(personal), cityCol = cityColumn(city.result, city.input), countryCol = countryColumn(country);
    return { order: ['person', 'city', 'country'], columns: { person, city: cityCol, country: countryCol }, differences: comparisonDifferences(person, cityCol, countryCol),
      notes: ['城市人均 = 全市生产足迹 ÷ 人口，只换算一次；本人列和中国列直接取人均值，不再乘除城市人口。',
        '12% 生物多样性扣除只用于城市承载力（国内文献惯例），扣与不扣分列；世界人均参照与国家账户承载力均不扣。',
        '三列的年份、分母和核算范围不同：只在同口径之间给出参考差值，跨口径只解释差别，不排名。'] };
  }
  return { regionalFootprint, regionalSensitivity, crossScaleComparison };
}));
