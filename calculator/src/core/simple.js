/* 简略版专用估算：当地证据、全国账户整链补缺与当地活动量校正分离，无 DOM。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('../classroom.js'), require('./personal.js'), require('./national.js'), require('./biocapacity.js'), require('./land.js'), require('./carbon.js'), require('../cases.js'), require('./bio.js'), require('./energy.js'), require('../local_accounts.js'), require('./local_intensity.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.simple = factory(root.EF.params, root.EF.classroom, root.EF.core.personal, root.EF.core.national, root.EF.core.biocapacity, root.EF.core.land, root.EF.core.carbon, root.EF.cases, root.EF.core.bio, root.EF.core.energy, root.EF.localAccounts, root.EF.core.localIntensity); }
}(typeof self !== 'undefined' ? self : this, function (P, Classroom, Personal, National, Biocapacity, Land, Carbon, Cases, Bio, Energy, LocalAccounts, LocalIntensity) {
  'use strict';
  const PERSONAL_FOOD_KEYS = ['grain', 'vegetables', 'fruit', 'meat', 'fish'];
  const PERSONAL_INPUT_KEYS = [...PERSONAL_FOOD_KEYS, 'commute', 'longMode', 'monthlyKWh', 'monthlyWaterM3'];
  const CITY_OPTIONS = [{ id: 'sanming', name: '三明市', years: [2020, 2023] }, { id: 'fujian', name: '福建省', years: [2010] }, { id: 'changting', name: '长汀县', years: [2003] }];
  const PERSONAL_NATIONAL_YEAR = 2023;
  const MAX_RESIDENTS = 1e9;
  const OPTS = { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'personal-mixed-2024-legacy', oceanMode: 'account' };

  /** 远程代步工具（按全国平均年度长途出行里程估算：每年 2 次往返、每次往返 760 km，合计 1,520 人公里/年） */
  const LONG_MODE_OPTIONS = Object.freeze([
    Object.freeze({ value: 'none', label: '很少/不出行', icon: 'home', desc: '当年无显著跨城长途出行' }),
    Object.freeze({ value: 'hsr', label: '高铁/动车', icon: 'train', desc: '约 30.48 gCO₂/人公里（毛保华团队 2019）' }),
    Object.freeze({ value: 'bus', label: '长途客车', icon: 'bus', desc: '约 42.47 gCO₂/人公里（田佩宁等 2024）' }),
    Object.freeze({ value: 'air', label: '民航飞机', icon: 'plane', desc: '约 95.3 gCO₂/人公里（毛保华团队 2019）' })
  ]);
  const LONG_MODE_SET = new Set(LONG_MODE_OPTIONS.map((o) => o.value));
  const DEFAULT_LONG_MODE = 'hsr';
  const LONG_TRIP_PKM = 2 * 760;

  /** 家庭用水五档（3 人户城镇均值参考：人均 176 L/天 ≈ 5.3 m³/人·月 ≈ 16 m³/户·月） */
  const WATER_LEVELS = Object.freeze([
    Object.freeze({ id: 'very-low', label: '很低', monthlyWaterM3: 8, desc: '短时间淋浴（5分钟内），一周洗衣1—2次，注意节水' }),
    Object.freeze({ id: 'low', label: '偏低', monthlyWaterM3: 12, desc: '日常淋浴（约8分钟），一周洗衣2—3次，手洗碗筷为主' }),
    Object.freeze({ id: 'medium', label: '中等', monthlyWaterM3: 16, desc: '每天淋浴（10—15分钟），一周洗衣3—4次，正常做饭洗碗' }),
    Object.freeze({ id: 'high', label: '偏高', monthlyWaterM3: 22, desc: '淋浴较长或常泡澡，几乎每天洗衣，用水较宽裕' }),
    Object.freeze({ id: 'very-high', label: '很高', monthlyWaterM3: 30, desc: '多人长时间淋浴或频繁泡澡，每天洗衣且常洗车/浇花' })
  ]);
  const DEFAULT_WATER_M3 = 16;
  const WATER_KWH_PER_M3 = 0.55; // 城市供水约 0.25 + 污水处理约 0.30 kWh/m³

  const round = (value) => Land.round(value);
  const roundLands = (lands, digits) => Land.roundLands(lands, digits);
  const sumLands = (lands) => Land.sumLands(lands);
  const mapLands = (read) => Object.fromEntries(Land.LANDS.map((land) => [land, read(land)]));

  function waterLevel(monthlyWaterM3) {
    const val = typeof monthlyWaterM3 === 'number' && isFinite(monthlyWaterM3) ? monthlyWaterM3 : DEFAULT_WATER_M3;
    let best = WATER_LEVELS[0], bestDist = Math.abs(val - best.monthlyWaterM3);
    for (const level of WATER_LEVELS) {
      const dist = Math.abs(val - level.monthlyWaterM3);
      if (dist < bestDist) { best = level; bestDist = dist; }
    }
    return best;
  }

  function normalizeLongMode(mode) {
    return LONG_MODE_SET.has(mode) ? mode : DEFAULT_LONG_MODE;
  }

  function carbonFactorK() {
    return Carbon.carbonK(OPTS).K;
  }

  function longTravelCarbonGha(longMode) {
    const mode = normalizeLongMode(longMode);
    if (mode === 'none') return 0;
    const paramId = mode === 'air' ? 'co2e.transport.air' : mode === 'hsr' ? 'co2e.transport.hsr' : 'co2e.transport.bus_diesel';
    const gPerPkm = P.value(paramId);
    const tCo2 = (LONG_TRIP_PKM * gPerPkm) / 1e6;
    return tCo2 * carbonFactorK();
  }

  function waterCarbonGha(monthlyWaterM3, householdSize = 3) {
    const m3 = typeof monthlyWaterM3 === 'number' && isFinite(monthlyWaterM3) && monthlyWaterM3 >= 0 ? monthlyWaterM3 : DEFAULT_WATER_M3;
    const kWhPerCapitaYear = (m3 * 12 / householdSize) * WATER_KWH_PER_M3;
    const tCo2 = (kWhPerCapitaYear * P.value('elec.co2.national')) / 1000;
    return tCo2 * carbonFactorK();
  }

  function electricityCarbonGha(monthlyKWh, householdSize = 3) {
    const kWhPerCapitaYear = (monthlyKWh * 12) / householdSize;
    const tCo2 = (kWhPerCapitaYear * P.value('elec.co2.national')) / 1000;
    return tCo2 * carbonFactorK();
  }

  const defaultLongCarbon = longTravelCarbonGha(DEFAULT_LONG_MODE);
  const defaultWaterCarbon = waterCarbonGha(DEFAULT_WATER_M3);

  function normalizePersonal(input = {}) {
    const visible = {};
    for (const key of [...PERSONAL_FOOD_KEYS, 'commute', 'monthlyKWh']) {
      if (input && input[key] !== undefined) visible[key] = input[key];
    }
    const base = Classroom.normalize({ ...Classroom.DEFAULTS, ...visible, area: 'urban' });
    base.longMode = normalizeLongMode(input && input.longMode);
    base.monthlyWaterM3 = waterLevel(input && input.monthlyWaterM3).monthlyWaterM3;
    return base;
  }

  function personal(input = {}) {
    const normalized = normalizePersonal(input);
    const inventoryInput = Classroom.toPersonalInput(normalized);
    const estimated = Personal.personalFootprint(inventoryInput, { ...OPTS, scalableShare: 0 });
    const classroom = Classroom.calculate(normalized);
    if (!Land.isNum(estimated.total_gha)) throw new Error('简略版个人估算未能生成完整结果。');

    const longGha = longTravelCarbonGha(normalized.longMode);
    const waterGha = waterCarbonGha(normalized.monthlyWaterM3);
    const longDelta = longGha - defaultLongCarbon;
    const waterDelta = waterGha - defaultWaterCarbon;

    const totalGha = round(Math.max(0, estimated.total_gha + longDelta + waterDelta));
    const direct = round(classroom.direct_gha + longGha + waterGha);
    const other = round(Math.max(0, totalGha - direct));
    const worldBc = estimated.world_biocapacity_per_capita;
    const planets = worldBc > 0 ? round(totalGha / worldBc) : estimated.planets;
    const overshootDay = totalGha > worldBc ? Math.max(1, Math.min(365, Math.round(365 * worldBc / totalGha))) : null;

    const modules = classroom.modules.filter((item) => Land.isNum(item.gha)).map((item) => {
      let gha = item.gha;
      let label = item.name;
      if (item.id === 'housing') { gha = round(gha + waterGha); label = '家庭能源与用水'; }
      if (item.id === 'transport') { gha = round(gha + longGha); label = '日常与远程出行'; }
      return { id: item.id, label, gha, share: totalGha > 0 ? gha / totalGha : 0 };
    });
    const modSum = modules.reduce((sum, m) => sum + m.gha, 0);
    const rest = round(Math.max(0, totalGha - modSum));
    modules.push({ id: 'estimated-other', label: '其他消费、公共服务与未填写项（估算）', gha: rest, share: totalGha > 0 ? rest / totalGha : 0 });

    const byLand = mapLands((land) => {
      const row = { ...estimated.by_land[land] };
      if (land === 'carbon') {
        row.direct_gha = round(Math.max(0, row.direct_gha + longGha + waterGha));
        row.total_gha = round(Math.max(0, row.total_gha + longDelta + waterDelta));
      }
      return row;
    });
    const byLandSum = Land.LANDS.reduce((s, land) => s + byLand[land].total_gha, 0);
    for (const land of Land.LANDS) byLand[land].share = byLandSum > 0 ? byLand[land].total_gha / byLandSum : 0;

    return {
      kind: 'simple-personal', input: normalized, total_gha: totalGha, direct_gha: direct, other_gha: rest,
      planets, overshoot_day_of_year: overshootDay, world_biocapacity_per_capita: worldBc,
      modules, by_land: byLand,
      adjustable_by_land: mapLands((land) => land === 'forest' || land === 'built' ? 0 : byLand[land].direct_gha),
      national_reference: { year: PERSONAL_NATIONAL_YEAR, per_capita: National.nationalAccount({ year: PERSONAL_NATIONAL_YEAR }).ef_consumption.per_capita },
      estimates: [
        '食堂只调整主食、素菜、水果、畜肉和海鲜；禽肉、蛋类、奶类、食用油和糖默认采用2024年城镇居民人均量。',
        '日常出行按单程 3 km、每日往返、每年 200 天估算；远程出行按每年 2 次往返（约 1,520 人公里）估算并计入碳足迹。',
        `家庭能源包含用电与家庭用水（供水/污水处理综合电耗 ${WATER_KWH_PER_M3} kWh/m³ 折算碳足迹），燃气等其他杂项按全国人均默认估算。`,
        '估算值用于课堂简化展示，不是实测清单；详细版仍保留原有缺项与可追溯覆盖口径。'
      ], params: estimated.params
    };
  }

  /** 根据个人问卷结果生成针对性改进建议（纯函数，无 DOM）；changes 是可直接写回问卷的调整值。 */
  function personalAdvice(result) {
    if (!result || !result.input) return [];
    const s = result.input;
    const tips = [];
    const moderatePower = Classroom.ELECTRICITY_LEVELS.find((level) => level.id === 'medium').monthlyKWh;
    const moderateWater = WATER_LEVELS.find((level) => level.id === 'medium').monthlyWaterM3;
    if (s.meat > 1.2) {
      tips.push({
        id: 'meat',
        priority: 'high',
        title: '适当减少畜肉频率',
        detail: `你当前的畜肉消费约为城镇人均的 ${Number(s.meat).toFixed(1)} 倍，牧草地足迹偏高。每周用 1—2 餐豆制品或禽蛋替代猪牛羊肉，可直接降低食物碳与土地足迹。`,
        changes: { meat: 1 }
      });
    }
    if (s.fish > 1.3) {
      tips.push({
        id: 'fish',
        priority: 'medium',
        title: '合理搭配水产品',
        detail: `当前海鲜消费约为城镇人均的 ${Number(s.fish).toFixed(1)} 倍，建议适度控制频次并优先选择可持续来源，减轻渔业水域压力。`,
        changes: { fish: 1 }
      });
    }
    if (s.commute === 'gasoline') {
      tips.push({
        id: 'commute-gas',
        priority: 'high',
        title: '日常切换低碳通勤方式',
        detail: '燃油小汽车日常通勤的直接碳排放明显高于公交、地铁和步行/骑行。条件允许时优先选择公共交通或拼车出行。',
        changes: { commute: 'bus' }
      });
    } else if (s.commute === 'ev') {
      tips.push({
        id: 'commute-ev',
        priority: 'medium',
        title: '纯电通勤可进一步绿色化',
        detail: '纯电车相比燃油车显著减排，但仍消耗电网电力。中短途通勤可优先步行、骑行或地铁，进一步降低碳吸收地压力。',
        changes: { commute: 'walk' }
      });
    }
    if (s.longMode === 'air') {
      tips.push({
        id: 'long-air',
        priority: 'high',
        title: '中长途优先选择高铁/动车',
        detail: '民航单人公里碳排放约为高铁的 3.1 倍（95.3 vs 30.48 gCO₂/人公里）。1000 公里以内的跨城出行优先改乘高铁可大幅削减出行碳足迹。',
        changes: { longMode: 'hsr' }
      });
    }
    const elecLevel = Classroom.electricityLevel(s.monthlyKWh);
    if (elecLevel.id === 'high' || elecLevel.id === 'heavy') {
      tips.push({
        id: 'power',
        priority: 'high',
        title: '降低家庭用电高峰负载',
        detail: `当前用电为「${elecLevel.label}」档（约 ${Math.round(elecLevel.monthlyKWh)} kWh/月）。空调调高 1℃、随手关闭待机电源及选用一级能效家电通常可省电 10%—20%。`,
        changes: { monthlyKWh: moderatePower }
      });
    }
    const wLevel = waterLevel(s.monthlyWaterM3);
    if (wLevel.id === 'high' || wLevel.id === 'very-high') {
      tips.push({
        id: 'water',
        priority: 'medium',
        title: '节约家庭用水降低水处理能耗',
        detail: `当前家庭用水为「${wLevel.label}」档（约 ${wLevel.monthlyWaterM3} m³/月）。缩短淋浴时间、安装节水花洒和一水多用可同时减少淡水消耗与供水/污水处理碳排放。`,
        changes: { monthlyWaterM3: moderateWater }
      });
    }
    if (s.grain > 1.5) {
      tips.push({
        id: 'food-waste',
        priority: 'low',
        title: '按需取餐避免剩食',
        detail: `主食消费约为城镇人均的 ${Number(s.grain).toFixed(1)} 倍。食堂按需盛饭、光盘行动能直接减少耕地资源浪费。`,
        changes: { grain: 1.5 }
      });
    }
    if (tips.length === 0) {
      tips.push({
        id: 'keep',
        priority: 'low',
        title: '当前生活习惯较为低碳',
        detail: '你的饮食、日常与远程出行以及家庭水电消耗均控制在较合理水平，可继续保持并向家人朋友分享绿色生活习惯。',
        changes: null
      });
    }
    if (result.total_gha > result.national_reference.per_capita) {
      const combined = tips.reduce((changes, tip) => tip.changes ? Object.assign(changes, tip.changes) : changes, {});
      const hasChanges = Object.keys(combined).length > 0;
      tips.push({
        id: 'ref',
        priority: 'medium',
        title: '关注高于全国参照的部分',
        detail: `当前估算足迹 ${result.total_gha.toFixed(3)} gha/年，高于 ${result.national_reference.year} 年全国人均消费足迹（${result.national_reference.per_capita.toFixed(3)} gha/年）。${hasChanges ? '点击可一次应用上方全部可调整建议。' : '可点击「重新填写问卷」体验不同生活方式的差异。'}`,
        changes: hasChanges ? combined : null
      });
    }
    return tips;
  }

  const LOCAL_PRODUCTS = { '粮食': 'grain', '油脂类': 'oil', '肉类': 'meat', '猪牛羊肉': 'meat', '蛋类及蛋制品': 'eggs', '奶和奶制品': 'milk', '禽类': 'poultry', '蔬菜及菜制品': 'vegetables', '水产品': 'fish', '干鲜瓜果类': 'fruit', '水果': 'fruit', '甘蔗': 'sugar' };
  const scaleNullable = (value, factor) => Land.isNum(value) ? value * factor : null;
  const scaleLocalLands = (lands, factor) => Object.fromEntries(Land.LANDS.map((land) => [land, scaleNullable(lands[land], factor)]));

  function localBioScope(record, kind, residents) {
    const section = kind === 'production' ? record.production : record.householdConsumption, prefix = kind === 'production' ? 'production.bio' : 'householdConsumption.bio';
    const perCapita = kind === 'householdConsumption', factor = perCapita ? 1 : residents / record.population.value, items = [], missing = section.missing.filter((key) => key.startsWith(prefix));
    for (const row of section.bio) {
      const product = LOCAL_PRODUCTS[row.item];
      if (!product || (kind === 'production' && row.item === '油料')) { missing.push(`${prefix}.${row.item}.product-or-yield-mismatch`); continue; }
      if (!Land.isNum(row.value) || row.value < 0) { missing.push(`${prefix}.${row.item}`); continue; }
      if (row.unit === '公斤/人') items.push({ product, amount: row.value * residents });
      else if (row.unit === '吨') items.push({ product, amount: row.value * 1000 });
      else if (row.unit === '万吨') items.push({ product, amount: row.value * 10000000 });
      else missing.push(`${prefix}.${row.item}.unit`);
    }
    const result = Bio.bioFootprint(items, record.opts), allMissing = [...new Set([...missing, ...result.missing])];
    return { id: kind === 'production' ? 'production-bio' : 'household-food', label: kind === 'production' ? '当地生产 · 生物资源（非消费）' : '当地居民直接消费 · 食品（部分）', scope: section.scope,
      status: allMissing.length ? 'partial' : 'complete', missing: allMissing, gha: allMissing.length ? null : scaleNullable(result.gha, factor), known_gha: result.items.length ? scaleNullable(result.known_gha, factor) : null,
      gha_by_land: scaleLocalLands(result.gha_by_land, factor), known_gha_by_land: scaleLocalLands(result.known_gha_by_land, factor), items: result.items, yieldSet: result.yieldSet };
  }

  function localIndustrialScope(record, residents) {
    const section = record.industrialEnergy, factor = residents / record.population.value, energy = { boundary: 'terminal', fuels: {}, electricity_kWh: null, gridFactor: P.value('elec.co2.福建') }, missing = section.missing.slice();
    for (const row of section.input) {
      if (!Land.isNum(row.value) || row.value < 0) { missing.push(`industrialEnergy.${row.id}`); continue; }
      if (row.id === 'electricity' && row.unit === '万千瓦时') energy.electricity_kWh = row.value * 10000;
      else if (row.id === 'naturalGas' && row.unit === '万立方米') energy.fuels.naturalgas = row.value * 10000;
      else if (row.id === 'rawcoal_terminal' && row.unit === '吨') energy.fuels.rawcoal = row.value;
      else if (row.id === 'coke_terminal' && row.unit === '吨') energy.fuels.coke = row.value;
      else if (row.id === 'electricity_terminal' && row.unit === '千瓦时') energy.electricity_kWh = row.value;
      else missing.push(`industrialEnergy.${row.id}.unit-or-product`);
    }
    if (!section.input.length) return { id: 'industrial-energy', label: '当地能源 · 已核范围', scope: section.scope, status: 'missing', missing, gha: null, known_gha: null, co2_t: null };
    const result = Energy.energyFootprint(energy, record.opts);
    return { id: 'industrial-energy', label: '当地能源 · 已核范围（非全社会）', scope: section.scope, status: 'partial', missing,
      gha: missing.length ? null : scaleNullable(result.gha, factor), known_gha: scaleNullable(result.gha, factor), co2_t: scaleNullable(result.co2_t, factor), input: energy, gridFactorDataYear: P.get('elec.co2.福建').dataYear, detail: result };
  }

  function localEvidence(record, residents) {
    const scopes = [localBioScope(record, 'production', residents), localBioScope(record, 'householdConsumption', residents), localIndustrialScope(record, residents)];
    const completeConsumption = completeLocalConsumption(record);
    return { id: record.id, status: completeConsumption ? 'complete' : 'partial', complete: !!completeConsumption, completeConsumption, population: record.population, scopes, missing: [...new Set(scopes.flatMap((scope) => scope.missing))], trade: record.trade,
      sources: record.sources, notes: record.notes, unmodelledAreas: record.unmodelledAreas, areaProvenance: record.areaProvenance, areaNotes: record.areaNotes || {} };
  }

  function completeLocalConsumption(record) {
    const consumption = record.consumption;
    if (!consumption || consumption.complete !== true || !Land.LANDS.every((land) => Land.isNum(consumption.percapita_by_land?.[land]) && consumption.percapita_by_land[land] >= 0)) return null;
    return consumption;
  }

  function cityYear(city = 'sanming', year = 2020) {
    const option = CITY_OPTIONS.find((item) => item.id === city);
    if (typeof year === 'string') year = Number(year);
    if (!option || !option.years.includes(year)) throw new Error('简略版暂只提供有底表的地区年份。');
    const record = LocalAccounts.get(city, year);
    if (!record) throw new Error('缺少所选地区年份的当地数据，不回退其他地区或年份。');
    const areas = { ...record.areas };
    if (record.areaProvenance.orchard === 'included-in-crop') { areas.crop += areas.orchard; delete areas.orchard; }
    return { city: record.city, name: option.name, year: record.year, population: record.population.value, populationSource: record.population.source, populationUrl: record.population.url, localRecord: record, areas, areaProvenance: { ...record.areaProvenance }, areaEstimates: record.areaEstimates || {}, unmodelledAreas: record.unmodelledAreas.slice(), estimatedAreas: Object.keys(record.areaProvenance).filter((key) => ['paper', 'derived', 'estimated'].includes(record.areaProvenance[key])) };
  }

  const PUBLISHED_LAND_LABELS = Object.freeze({ grazing: '牧草地', crop: '耕地', fishing: '水域', forest: '林地', carbon: '化石燃料', built: '建设用地' });
  /** 底表城市年份对应的文献刊载人均足迹（gha/人）；三明 2023 只有土地底表，没有刊载分项 */
  const PUBLISHED_FOOTPRINTS = Object.freeze({
    'sanming-2020': () => ({ name: '三明', citation: '戚晓芳 2022 · 表 4', source: Cases.SANMING.source, byLand: Cases.SANMING.paperTable4.demand, total: Cases.SANMING.paperTable4.demand.total }),
    'fujian-2010': () => tableYear(Cases.FUJIAN, 2010, { name: '福建', citation: '郑淑娟 2012 · 表 1' }),
    'changting-2003': () => tableYear(Cases.CHANGTING, 2003, { name: '长汀', citation: '马璇等 2007 · 表 3' })
  });
  function tableYear(table, year, meta) {
    const i = table.years.indexOf(year);
    return { ...meta, source: table.source, byLand: mapLands((land) => table.ef[land][i]), total: table.ef.total[i] };
  }
  /** 刊载人均足迹六类构成：占比以刊载合计为分母（与原文正文一致），按足迹从大到小排列；无刊载值时返回 null */
  function publishedFootprint(city, year) {
    const selected = cityYear(city, year);
    const read = PUBLISHED_FOOTPRINTS[`${selected.city}-${selected.year}`];
    if (!read) return null;
    const { name, citation, source, byLand, total } = read();
    const items = Land.LANDS
      .map((land) => ({ land, label: PUBLISHED_LAND_LABELS[land], value: byLand[land], share: byLand[land] / total }))
      .sort((a, b) => b.value - a.value);
    const leading = items.slice(0, 2);
    return {
      kind: 'simple-regional-paper', scale: 'city', presentation: { period: 'year' },
      city: selected.city, year: selected.year, name, total, citation, source, items,
      accounting: {
        basis: 'published-paper-table', dataYear: selected.year,
        verification: 'table-arithmetic-audited-not-full-reproduction',
        comparableWithNationalScenario: false
      },
      leading: { labels: leading.map((item) => item.label), share: leading.reduce((sum, item) => sum + item.share, 0) }
    };
  }

  const defaultPersonal = personal();
  const RESULT_LABELS = Object.freeze({
    local: Object.freeze({ ef: '当地消费账户总 EF', kpi: '当地账户总 EF', balance: '当地消费账户生态差额', deficit: '当地账户生态赤字', surplus: '当地账户生态盈余', unknown: '当地账户差额待补土地数据' }),
    'local-adjusted': Object.freeze({ ef: '按当地活动量校正的总 EF（估算，非实测）', kpi: '当地校正估算 EF（非实测）', balance: '当地校正估算差额（非实测）', deficit: '估算赤字', surplus: '估算盈余', unknown: '估算差额待补土地数据' }),
    'national-fill': Object.freeze({ ef: '全国账户补缺估算总 EF（非当地实测）', kpi: '全国补缺估算 EF（非当地实测）', balance: '全国补缺情景差额（非当地实测赤字）', deficit: '全国补缺情景赤字', surplus: '全国补缺情景盈余', unknown: '情景差额待补土地数据' })
  });
  const COMPONENT_LABELS = Object.freeze({
    'local-adjusted': Object.freeze({ base: '当地活动量校正基础与未单独调整部分（估算）', personal: '按当地校正倍数缩放的个人可调份额（估算）' }),
    'national-fill': Object.freeze({ base: '全国账户基础与未单独调整部分（补缺估算）', personal: '全国账户个人可调份额（按人数放大）' })
  });
  const ACCOUNTING_BASIS = Object.freeze({ local: 'local-consumption-account', 'local-adjusted': 'national-account-local-adjusted', 'national-fill': 'national-account-fill-estimate' });
  const FILL_STRATEGY = Object.freeze({ local: 'none', 'local-adjusted': 'local-intensity-scaling', 'national-fill': 'whole-account-fallback' });

  function sameYearAccount({ city, year, areas }) {
    const national = National.nationalAccount({ year });
    if (!national.ef_consumption) throw new Error(`中国 ${year} 年国家消费账户缺少完整分项，不借用其他年份。`);
    const nationalByLand = national.ef_consumption.percapita_by_land;
    const bcFactors = P.ACCOUNTS.china[String(year)].eqf_times_yf;
    if (!bcFactors || Land.LAND5.some((land) => !Land.isNum(bcFactors[land]) || bcFactors[land] <= 0)) throw new Error(`中国 ${year} 年账户综合承载力系数不完整，不借用其他年份。`);
    const intensity = LocalIntensity.forRegion(city, year, { nationalByLand, areas, bcFactors });
    const localRatio = (land) => intensity ? intensity.ratio(land) : 1;
    const referenceAdjustable = mapLands((land) => Math.min(defaultPersonal.adjustable_by_land[land], nationalByLand[land]) * localRatio(land));
    const basePerCapita = mapLands((land) => nationalByLand[land] * localRatio(land) - referenceAdjustable[land]);
    return { national, intensity, referenceAdjustable, basePerCapita, bcFactors };
  }

  const DEFAULT_CITY_POLICY = Object.freeze({ cleanEnergyPct: 0, industrySavePct: 0, landRecyclePct: 0, ecoRestorePct: 0 });
  const CITY_POLICY_DEFS = Object.freeze([
    Object.freeze({ id: 'cleanEnergyPct', label: '电网与能源清洁化', min: 0, max: 75, step: 5, unit: '%', desc: '水电/光伏/风电替代煤电与工业燃煤，削减城市基础碳足迹' }),
    Object.freeze({ id: 'industrySavePct', label: '工业节能与低碳转型', min: 0, max: 50, step: 5, unit: '%', desc: '工业技改、循环经济与三产替代，压缩基础能耗与物耗' }),
    Object.freeze({ id: 'landRecyclePct', label: '林木循环与集约用地', min: 0, max: 40, step: 5, unit: '%', desc: '再生林产与存量建设更新，降低林地与建设用地占用' }),
    Object.freeze({ id: 'ecoRestorePct', label: '生态治理与森林提质', min: 0, max: 25, step: 5, unit: '%', desc: '水土治理与森林质量提升，提高区域生物承载力 BC' })
  ]);
  const CITY_POLICY_PRESETS = Object.freeze([
    Object.freeze({ id: 'baseline', label: '现状基准', personal: null, policy: { cleanEnergyPct: 0, industrySavePct: 0, landRecyclePct: 0, ecoRestorePct: 0 } }),
    Object.freeze({ id: 'personal-only', label: '仅个人极致低碳', personal: { grain: 0.5, vegetables: 1, fruit: 0.5, meat: 0, fish: 0, commute: 'walk', longMode: 'none', monthlyKWh: 125, monthlyWaterM3: 8 }, policy: { cleanEnergyPct: 0, industrySavePct: 0, landRecyclePct: 0, ecoRestorePct: 0 } }),
    Object.freeze({ id: 'city-combo', label: '个人 + 城市综合转型', personal: { grain: 1, vegetables: 1, fruit: 1, meat: 0.5, fish: 0.5, commute: 'rail', longMode: 'hsr', monthlyKWh: 187, monthlyWaterM3: 12 }, policy: { cleanEnergyPct: 65, industrySavePct: 40, landRecyclePct: 30, ecoRestorePct: 20 } })
  ]);
  function normalizeCityPolicy(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const clamp = (v, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0; };
    return {
      cleanEnergyPct: clamp(src.cleanEnergyPct, 0, 75),
      industrySavePct: clamp(src.industrySavePct, 0, 50),
      landRecyclePct: clamp(src.landRecyclePct, 0, 40),
      ecoRestorePct: clamp(src.ecoRestorePct, 0, 25)
    };
  }

  function regional(input = {}) {
    const selected = cityYear(input.city, input.year);
    const { national, intensity, referenceAdjustable, basePerCapita, bcFactors } = sameYearAccount(selected);
    const residents = input.residents === undefined ? selected.population : input.residents;
    if (!Number.isInteger(residents) || residents <= 0 || residents > MAX_RESIDENTS) throw new Error(`核算人数必须是不超过 ${MAX_RESIDENTS} 的正整数。`);
    const localRecord = input.localAccount || selected.localRecord, local = localEvidence(localRecord, residents), localConsumption = completeLocalConsumption(localRecord);
    const efBasis = localConsumption ? 'local' : intensity ? 'local-adjusted' : 'national-fill', labels = RESULT_LABELS[efBasis];
    const rawPersonal = input.personal || {};
    const person = personal(rawPersonal);
    const longMode = person.input.longMode;
    const monthlyWaterM3 = person.input.monthlyWaterM3;

    const policy = normalizeCityPolicy(input.policy);
    const effectiveBasePerCapita = mapLands((land) => {
      let v = basePerCapita[land];
      if (land === 'carbon') v *= (1 - policy.cleanEnergyPct / 100) * (1 - (policy.industrySavePct / 100) * 0.65);
      if (land === 'crop') v *= (1 - (policy.industrySavePct / 100) * 0.35);
      if (land === 'forest' || land === 'built') v *= (1 - policy.landRecyclePct / 100);
      return Math.max(0, v);
    });
    const adjustablePerCapita = mapLands((land) => referenceAdjustable[land] === 0 ? 0 : referenceAdjustable[land] * person.adjustable_by_land[land] / defaultPersonal.adjustable_by_land[land]);
    const percapitaByLand = mapLands((land) => effectiveBasePerCapita[land] + adjustablePerCapita[land]);
    const baseByLand = mapLands((land) => effectiveBasePerCapita[land] * residents);
    const adjustableByLand = mapLands((land) => adjustablePerCapita[land] * residents);
    const efByLand = mapLands((land) => (localConsumption ? localConsumption.percapita_by_land[land] : percapitaByLand[land]) * residents);
    const bcRaw = Biocapacity.biocapacity(selected.areas, {
      ...OPTS, population: residents, eqfSet: `account-published-${selected.year}`,
      yfSet: `account-published-${selected.year}`, bcFactorOverrides: bcFactors
    });
    const bcScale = 1 + policy.ecoRestorePct / 100;
    const bc = {
      ...bcRaw,
      gha_total: scaleNullable(bcRaw.gha_total, bcScale), known_gha: scaleNullable(bcRaw.known_gha, bcScale),
      gha_per_capita: scaleNullable(bcRaw.gha_per_capita, bcScale), known_per_capita: scaleNullable(bcRaw.known_gha === null ? null : bcRaw.known_gha / residents, bcScale),
      gha_per_capita_deducted: scaleNullable(bcRaw.gha_per_capita_deducted, bcScale),
      gha_by_land: Object.fromEntries(Object.entries(bcRaw.gha_by_land).map(([k, v]) => [k, Land.isNum(v) ? round(v * bcScale) : v]))
    };
    const efTotal = sumLands(efByLand), bcDeducted = scaleNullable(bc.gha_total, 0.88), balance = bcDeducted === null ? null : efTotal - bcDeducted;

    // 能源足迹四分项拆分（总和严格等于 efByLand.carbon）
    const carbonScale = defaultPersonal.adjustable_by_land.carbon > 0 ? referenceAdjustable.carbon / defaultPersonal.adjustable_by_land.carbon : 1;
    const elecPart = electricityCarbonGha(person.input.monthlyKWh) * carbonScale * residents;
    const waterPart = waterCarbonGha(monthlyWaterM3) * carbonScale * residents;
    const transportMod = person.modules.find((m) => m.id === 'transport');
    const travelPart = (transportMod ? transportMod.gha : 0) * carbonScale * residents;
    const baseEnergyPart = localConsumption ? 0 : efByLand.carbon - elecPart - travelPart - waterPart;
    if (!localConsumption && baseEnergyPart < -1e-6) throw new Error('能源分项超过碳足迹合计，请检查问卷缩放与账户分项。');

    const longDelta = longTravelCarbonGha(longMode) - defaultLongCarbon;
    const waterDelta = waterCarbonGha(monthlyWaterM3) - defaultWaterCarbon;
    const componentLabels = COMPONENT_LABELS[efBasis] || COMPONENT_LABELS['national-fill'];
    const introEstimate = localConsumption
      ? '当地消费账户覆盖完整，本结果退出全国补缺；全国账户仅作独立参照。'
      : efBasis === 'local-adjusted'
        ? `当地目标消费账户存在缺项，总 EF 以中国 ${selected.year} 年国家消费账户为基准按当地活动量逐地类校正；仅作估算，不与当地生产、居民消费或规上工业小计相加，也不是当地实测。`
        : `当地目标消费账户存在缺项，总 EF 保留中国 ${selected.year} 年全国账户整链补缺估算；不与当地生产、居民消费或规上工业小计相加，也不是当地实测。`;
    const baseEstimate = localConsumption
      ? `当地消费来源：${localConsumption.source || '已登记当地账户'}。`
      : efBasis === 'local-adjusted'
        ? '校正基础采用按当地活动量倍数缩放后的全国账户基础与未单独调整部分；个人可调份额按同一倍数缩放；两部分均按核算人数放大，不是该市当年工业或电力实测清单。'
        : `补缺基础部分采用中国 ${selected.year} 年国家消费账户扣除个人可调份额后的人均估值，并按核算人数放大；不是该市当年工业或电力实测清单。`;
    const personalEstimate = localConsumption
      ? '当地完整消费账户不应用全国个人或政策补缺调整。'
      : efBasis === 'local-adjusted'
        ? '个人与政策调整是当前问卷参数作用于当地活动量校正后基准的假设情景，不是当地历史消费复原。'
        : '个人与政策调整是当前问卷参数作用于同年全国基准的假设情景，不是当地历史消费复原。';
    const landEstimate = efBasis === 'local-adjusted'
      ? `林产品沿用全国人均值，建设用地按当地面积校正后固定计入基础；承载力使用所选城市土地底表和 NEFBA 2026 版中国 ${selected.year} 年账户综合系数，扣除12%生物多样性保护面积后判断赤字或盈余。`
      : `林产品和建设用地固定计入城市基础；承载力使用所选城市土地底表和 NEFBA 2026 版中国 ${selected.year} 年账户综合系数，扣除12%生物多样性保护面积后判断赤字或盈余。`;
    const estimates = [
      introEstimate,
      baseEstimate,
      personalEstimate,
      '日常代步工具按单程 3 km、每日往返、每年 200 天（小汽车 2 人同乘）估算；远程代步工具参考交通运输部 2023 年铁路平均运距 382.1 km，按每年 2 次往返（合计 1,520 人公里）估算并折算碳足迹。',
      `家庭用水按 3 人户城镇均值（中等 16 m³/月 ≈ 178 L/人·天）设五档，按供水与污水处理综合电耗 ${WATER_KWH_PER_M3} kWh/m³ 乘电网排放因子折算碳足迹计入 EF。`,
      '燃气、液化石油气、煤炭等其他杂项不可调节，默认按 2023 年国家统计局人均生活用能估算（天然气 43.4 m³/人·年、LPG 17.3 kg/人·年、煤 31 kg/人·年）。',
      landEstimate
    ];
    if (efBasis === 'local-adjusted') {
      estimates.push(`已按${selected.name} ${selected.year} 年当地活动量逐地类校正全国人均值：${Land.LANDS.map((land) => `${Land.LAND_NAMES[land]} ×${intensity.ratio(land).toFixed(2)}（${intensity.lands[land].method}）`).join('；')}。`);
      estimates.push(...intensity.caveats);
    }
    if (bcRaw.gha_total === null) estimates.push(`土地缺项：${bcRaw.missing.join('、')}；完整承载力和差额暂停，已知土地小计保留。`);
    if (selected.areaEstimates.orchard) {
      const estimate = selected.areaEstimates.orchard, confidence = { high: '高', medium: '中等', low: '低' }[estimate.confidence] || estimate.confidence;
      const method = String(estimate.method).replace(/[。；;]+$/, ''), note = estimate.note ? String(estimate.note).replace(/[。；;]+$/, '') : '';
      estimates.push(`园地面积 ${estimate.value} 公顷为估算值（数据年 ${estimate.dataYear}，${confidence}可信度），按耕地系数计入承载力：${method}${note ? `；${note}` : ''}。`);
    }
    if (selected.year === 2023) estimates.push(`底表人口采用${selected.populationSource}，本次按 ${residents} 人核算。`);
    if (selected.estimatedAreas.includes('fishing')) estimates.push(Cases.SANMING2023.fishingSource);
    return {
      kind: 'simple-regional', scale: 'city', presentation: { period: 'year' }, city: selected.city, name: selected.name, year: selected.year, residents,
      accounting: {
        basis: ACCOUNTING_BASIS[efBasis], accountEdition: 'NEFBA-2026',
        accountYear: selected.year, referenceRegion: 'china', targetYear: selected.year,
        historicalReconstruction: false, comparableWithPublishedPaper: false,
        biocapacityBasis: 'local-areas-same-year-national-account-factors', targetRegion: localRecord.id, localAccountStatus: localConsumption ? 'complete' : 'partial', fillStrategy: FILL_STRATEGY[efBasis],
        biocapacityFactorYear: selected.year, personalAdjustmentBasis: localConsumption ? 'not-applicable-local-account' : 'current-questionnaire-parameters'
      },
      population: residents, population_reference: { value: selected.population, source: selected.populationSource, ...(selected.populationUrl ? { url: selected.populationUrl } : {}) },
      local_account: local,
      labels,
      local_intensity: efBasis !== 'local-adjusted' ? null : { confidence: intensity.confidence, caveats: intensity.caveats.slice(), lands: mapLands((land) => ({ ...intensity.lands[land], national_per_capita: national.ef_consumption.percapita_by_land[land] })), energy: intensity.energy, params: intensity.params },
      base: localConsumption ? null : { label: componentLabels.base, gha_by_land: roundLands(baseByLand), gha: round(sumLands(baseByLand)), percapita_by_land: roundLands(effectiveBasePerCapita, 8), per_capita: round(sumLands(effectiveBasePerCapita)) },
      personal: localConsumption ? null : { label: componentLabels.personal, input: person.input, gha_by_land: roundLands(adjustableByLand), gha: round(sumLands(adjustableByLand)), percapita_by_land: roundLands(adjustablePerCapita, 8), per_capita: round(sumLands(adjustablePerCapita)) },
      ef: { label: labels.ef, basis: efBasis, gha_by_land: roundLands(efByLand), gha: round(efTotal), percapita_by_land: roundLands(localConsumption ? localConsumption.percapita_by_land : percapitaByLand, 8), per_capita: round(efTotal / residents) },
      bc: { gha_by_land: bc.gha_by_land, gha: round(bc.gha_total), known_gha: round(bc.known_gha), gha_deducted: round(bcDeducted), per_capita: round(bc.gha_per_capita), known_per_capita: round(bc.known_per_capita), per_capita_deducted: round(bc.gha_per_capita_deducted), carbon_supply: 'not_applicable', factor_by_land: { ...bcFactors }, base_factor_by_land: { ...bcFactors }, effective_factor_by_land: Object.fromEntries(Object.entries(bcFactors).map(([key, value]) => [key, value * bcScale])), factor_year: selected.year, estimatedAreas: selected.estimatedAreas.slice(), areaProvenance: selected.areaProvenance, areaEstimates: selected.areaEstimates, unmodelledAreas: selected.unmodelledAreas, missing: bcRaw.missing.slice() },
      balance: { label: labels.balance, status: balance === null ? 'unknown' : balance > 0 ? 'deficit' : 'surplus', value_gha: round(balance), value_per_capita: balance === null ? null : round(balance / residents), absolute_gha: balance === null ? null : round(Math.abs(balance)), deducted: true, without_deduction_gha: balance === null ? null : round(efTotal - bc.gha_total) },
      policy,
      extras: { longMode, monthlyWaterM3, long_delta_gha_per_capita: round(longDelta), water_delta_gha_per_capita: round(waterDelta), long_pkm: LONG_TRIP_PKM, water_kwh_per_m3: WATER_KWH_PER_M3 },
      charts: (() => {
        const supplyDemand = ['crop', 'grazing', 'fishing', 'forest', 'built', 'carbon'].map((land) => {
          const efVal = round(efByLand[land]);
          const bcVal = land === 'carbon' ? 0 : bc.gha_by_land[land] === null ? null : round(bc.gha_by_land[land] * 0.88);
          return { land, label: Land.LAND_DISPLAY_NAMES[land], ef: efVal, bc: bcVal, deficit: bcVal === null ? null : round(efVal - bcVal) };
        });
        const overloaded = supplyDemand.filter((item) => Land.isNum(item.deficit) && item.deficit > 0);
        const defSum = overloaded.reduce((s, item) => s + item.deficit, 0);
        const deficitShare = balance === null ? [] : defSum > 0
          ? overloaded.map((item) => ({ land: item.land, label: item.label, value: item.deficit, share: item.deficit / defSum }))
          : supplyDemand.map((item) => ({ land: item.land, label: item.label, value: item.ef, share: efTotal > 0 ? item.ef / efTotal : 0 }));
        return {
          bio: ['crop', 'forest', 'grazing', 'fishing'].map((land) => ({ land, label: Land.LAND_DISPLAY_NAMES[land], value: round(efByLand[land]) })),
          energy: localConsumption ? [] : [
            { land: 'carbon', label: '城市工业与公共能源', value: round(baseEnergyPart) },
            { land: 'carbon', label: '居民家庭用电', value: round(elecPart) },
            { land: 'carbon', label: '居民日常与远程出行', value: round(travelPart) },
            { land: 'carbon', label: '家庭用水能耗', value: round(waterPart) }
          ],
          land: Land.LAND5.map((land) => ({ land, label: Land.LAND_DISPLAY_NAMES[land], value: bc.gha_by_land[land] })),
          supply_demand: supplyDemand,
          deficit_share: deficitShare,
          deficit_mode: balance === null ? 'incomplete' : defSum > 0 ? 'deficit' : 'ef'
        };
      })(),
      national_reference: { year: selected.year, per_capita: national.ef_consumption.per_capita, source: national.account.source, url: national.account.url, role: localConsumption || efBasis === 'local-adjusted' ? 'reference' : 'fill-estimate' },
      estimates, warnings: estimates.slice(), params: [...national.params, ...person.params, ...(efBasis === 'local-adjusted' ? P.snapshot(intensity.params) : [])]
    };
  }

  return {
    MAX_RESIDENTS,
    PERSONAL_FOOD_KEYS: PERSONAL_FOOD_KEYS.slice(),
    PERSONAL_INPUT_KEYS: PERSONAL_INPUT_KEYS.slice(),
    CITY_OPTIONS: CITY_OPTIONS.map((item) => ({ ...item, years: item.years.slice() })),
    LONG_MODE_OPTIONS,
    DEFAULT_LONG_MODE,
    LONG_TRIP_PKM,
    WATER_LEVELS,
    DEFAULT_WATER_M3,
    DEFAULT_CITY_POLICY,
    CITY_POLICY_DEFS,
    CITY_POLICY_PRESETS,
    normalizeCityPolicy,
    WATER_KWH_PER_M3,
    waterLevel,
    normalizeLongMode,
    longTravelCarbonGha,
    waterCarbonGha,
    normalizePersonal,
    personal,
    personalAdvice,
    regional,
    cityYear,
    publishedFootprint
  };
}));
