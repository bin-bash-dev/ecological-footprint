/* 高中课堂探究：等能量饮食、独立生活用电与同口径综合比较，无 DOM 依赖。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('./land.js'), require('./bio.js'), require('./carbon.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.classroomLab = factory(root.EF.params, root.EF.core.land, root.EF.core.bio, root.EF.core.carbon); }
}(typeof self !== 'undefined' ? self : this, function (P, Land, Bio, Carbon) {
  'use strict';

  const DAYS_PER_YEAR = 365, MU_PER_HA = 15, M2_PER_HA = 10000, FOOTBALL_FIELD_M2 = 105 * 68;
  const OPTS = Object.freeze({ eqfSet: 'nfa-2026-derived', yieldSet: 'personal-mixed-2024-legacy', oceanMode: 'account' });
  const ELECTRICITY_BASE_KWH = P.value('base.residential_electricity_percapita');
  const POWER_SCALES = Object.freeze([0.5, 1, 1.5, 2]);
  const PROFILE_DEFS = [
    { id: 'reference', label: '高中生教学参考（不区分男女）', paramId: 'classroom.diet.reference.energy_kcal' }
  ];
  const PROFILES = Object.freeze(PROFILE_DEFS.map((profile) => Object.freeze({ ...profile, energyKcal: P.value(profile.paramId), dataYear: P.get(profile.paramId)?.dataYear ?? null })));
  const DIETS = Object.freeze([
    { id: 'balanced', label: '均衡搭配', shortLabel: '均衡', hypothetical: false, description: '采用高中参考情景的教学平衡餐盘，各类食物共同提供每日参考能量。' },
    { id: 'rice', label: '米饭供能（假想）', shortLabel: '米饭', hypothetical: true, description: '假设每日参考能量全部来自米饭，只用于等能量土地需求比较。' },
    { id: 'pork', label: '猪肉供能（假想）', shortLabel: '猪肉', hypothetical: true, description: '假设每日参考能量全部来自同一种猪肉可食部，只用于等能量土地需求比较。' }
  ].map(Object.freeze));
  const BALANCED_PRODUCTS = Object.freeze([
    { product: 'grain', label: '谷薯、大豆和坚果（原粮综合代理）' },
    { product: 'vegetables', label: '蔬菜及食用菌' },
    { product: 'fruit', label: '水果' },
    { product: 'meat', label: '畜肉' },
    { product: 'poultry', label: '禽肉' },
    { product: 'eggs', label: '蛋类' },
    { product: 'milk', label: '奶类' },
    { product: 'fish', label: '水产品' },
    { product: 'oil', label: '食用油' }
  ].map(Object.freeze));
  const SUPPORTED_SCHEMAS = Object.freeze([2, 3, 4]);
  const DEFAULT_INPUT = Object.freeze({ schema: 4, profileId: 'reference', customEnergyKcal: null, viewedDiet: null, selectedDiet: 'balanced', electricityScale: 1 });
  const dietIds = new Set(DIETS.map((diet) => diet.id)), profileIds = new Set(PROFILES.map((profile) => profile.id));

  function positiveParam(id) {
    const value = P.value(id);
    if (!Land.isNum(value) || value <= 0) throw new Error(`课堂参数 ${id} 缺失或无效，未按 0 或旧值补入。`);
    return value;
  }
  function boundedNumber(value, fallback, min, max, label) {
    if (value === null || value === undefined || value === '') return fallback;
    const number = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(number) || number < min || number > max) throw new Error(`${label}应在 ${min}—${max} 之间。`);
    return number;
  }
  /** schema 2、3 要先预测再揭晓：只有已揭晓的存档才视为看过结果 */
  function viewedDietOf(raw) {
    if (raw.schema < 4) return raw.revealed === true ? raw.prediction ?? null : null;
    return raw.viewedDiet ?? null;
  }
  function normalizeInput(raw = {}) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !SUPPORTED_SCHEMAS.includes(raw.schema)) return { ...DEFAULT_INPUT };
    const legacyProfile = raw.profileId === null || raw.profileId === undefined || raw.profileId === 'male' || raw.profileId === 'female';
    const profileId = legacyProfile ? 'reference' : raw.profileId;
    if (!profileIds.has(profileId)) throw new Error('未知的高中生参考情景。');
    const viewedDiet = viewedDietOf(raw);
    if (viewedDiet !== null && !dietIds.has(viewedDiet)) throw new Error('未知的饮食选项。');
    const selectedDiet = raw.selectedDiet === undefined ? 'balanced' : raw.selectedDiet;
    if (!dietIds.has(selectedDiet)) throw new Error('未知的综合比较饮食。');
    return {
      schema: DEFAULT_INPUT.schema, profileId,
      customEnergyKcal: boundedNumber(raw.customEnergyKcal, null, 500, 5000, '自定义每日能量'),
      viewedDiet, selectedDiet,
      electricityScale: boundedNumber(raw.electricityScale, 1, 0.1, 4, '人均用电倍数')
    };
  }

  function foodCarbon(foods) {
    let knownKg = 0, complete = true;
    for (const food of foods) {
      const factor = P.product(food.product).co2e;
      if (!Land.isNum(factor)) { complete = false; continue; }
      knownKg += food.inventoryAmount * DAYS_PER_YEAR * factor;
    }
    return { annualCo2eKnownKg: knownKg, annualCo2eKg: complete ? knownKg : null, co2eComplete: complete };
  }
  function dietResult(definition, energyKcal, foods, extraNotes = []) {
    const inventory = Bio.bioFootprint(foods.map((food) => ({ product: food.product, amount: food.inventoryAmount })), OPTS);
    if (!inventory.complete) throw new Error(`${definition.label}缺少单产：${inventory.missing.join('、')}；未按 0 补入。`);
    const bioByProduct = Object.fromEntries(inventory.items.map((item) => [item.product, item]));
    const landAreas = Land.LANDS.filter((land) => inventory.ha_by_land[land] > 0).map((land) => {
      const annualHa = inventory.ha_by_land[land] * DAYS_PER_YEAR;
      const m2 = annualHa * M2_PER_HA;
      return { land, label: Land.LAND_NAMES[land] || Land.LAND_META[land].name, m2, mu: annualHa * MU_PER_HA, footballFields: m2 / FOOTBALL_FIELD_M2 };
    });
    const enrichedFoods = foods.map((food) => {
      const item = bioByProduct[food.product];
      return { ...food, land: item.land, actualLandHaPerYear: item.ha * DAYS_PER_YEAR, annualGha: item.gha * DAYS_PER_YEAR };
    });
    return {
      ...definition, dailyEnergyKcal: energyKcal, foods: enrichedFoods, landAreas,
      dailyGha: inventory.known_gha, annualGha: inventory.known_gha * DAYS_PER_YEAR,
      ...foodCarbon(foods),
      dailyAmountLabel: enrichedFoods.map((food) => `${food.label} ${Math.round(food.dailyGrams)} 克`).join('、'),
      notes: [...extraNotes, '食物 gha 按实物量 ÷ 世界单产 × 对应地类均衡因子计算；消费端生命周期 CO₂e 另列，不折算进此处食物 gha。']
    };
  }
  function balancedDiet(energyKcal) {
    const definition = DIETS.find((diet) => diet.id === 'balanced');
    const energyScale = energyKcal / positiveParam('classroom.diet.reference.energy_kcal');
    const foods = BALANCED_PRODUCTS.map(({ product, label }) => {
      const dailyGrams = positiveParam(`classroom.diet.reference.${product}`) * energyScale;
      return { id: product, product, label, dailyGrams, inventoryAmount: dailyGrams / 1000, energyKcal: null };
    });
    return dietResult(definition, energyKcal, foods, [
      '均衡餐盘取 2022 年 14～17 岁宝塔 2000—2400 kcal/天的中点结构，再按教学参考能量等比例缩放；自定义标尺超出 2000—2400 kcal/天时属于明示教学外推。单项能量不另用第二套成分表反推。',
      '大豆、坚果和畜禽肉拆分使用明示代理参数（畜禽肉按 2024 年全国居民人均畜肉 38.1、禽肉 12.5 kg/年 的比例拆分）；食盐没有对应足迹参数，未按 0 补入。',
      '谷薯类按原粮当量进入土地计算；动物产品现代统一单产缺失，沿用项目明确标注的 1990 年代旧法。'
    ]);
  }
  function riceDiet(energyKcal) {
    const definition = DIETS.find((diet) => diet.id === 'rice');
    const cookedKcalPerKg = positiveParam('classroom.food_energy.rice_cooked'), rawKcalPerKg = positiveParam('classroom.food_energy.rice_raw');
    const dailyGrams = energyKcal / cookedKcalPerKg * 1000, rawKg = energyKcal / rawKcalPerKg;
    return dietResult(definition, energyKcal, [{
      id: 'rice', product: 'grain', label: '熟米饭', dailyGrams, inventoryAmount: rawKg, energyKcal,
      conversionNote: `每日能量 ÷ 熟米饭能量密度得到熟重；另按稻米（生）能量密度折算 ${rawKg.toFixed(3)} kg 原粮，再将原粮量送入土地计算。`
    }], ['这是营养不等价的极端假想情景，不是饮食建议；原粮土地采用项目粮食综合单产，并非稻田实测。']);
  }
  function porkDiet(energyKcal) {
    const definition = DIETS.find((diet) => diet.id === 'pork'), kcalPerKg = positiveParam('classroom.food_energy.pork');
    const dailyGrams = energyKcal / kcalPerKg * 1000;
    return dietResult(definition, energyKcal, [{
      id: 'pork', product: 'meat', label: '猪肉（可食部）', dailyGrams, inventoryAmount: dailyGrams / 1000, energyKcal
    }], ['这是营养不等价的极端假想情景，不是饮食建议；猪肉土地与碳系数以项目畜肉平均参数代理，不是猪肉专属实测账户。']);
  }

  function electricityPoint(kwh) {
    const co2Kg = kwh * positiveParam('elec.co2.national');
    const carbon = Carbon.carbonFootprint(co2Kg / 1000, OPTS);
    return { kwh, co2Kg, gha: carbon.gha, forestM2: carbon.forest_ha * M2_PER_HA, forestMu: carbon.forest_ha * MU_PER_HA };
  }
  function electricityExperiment(scale) {
    const annualKwh = positiveParam('base.residential_electricity_percapita') * scale, year = electricityPoint(annualKwh);
    const carbon = Carbon.carbonFootprint(year.co2Kg / 1000, OPTS), fOcean = carbon.f_ocean;
    year.forestMuLow = year.co2Kg / 1000 * (12 / 44) * (1 - fOcean) / positiveParam('carbon.S.high') * MU_PER_HA;
    year.forestMuHigh = year.co2Kg / 1000 * (12 / 44) * (1 - fOcean) / positiveParam('carbon.S.low') * MU_PER_HA;
    year.ghaLow = carbon.gha_low; year.ghaHigh = carbon.gha_high;
    return { scale, annualKwh, dailyKwh: annualKwh / DAYS_PER_YEAR, oneKwh: electricityPoint(1), day: electricityPoint(annualKwh / DAYS_PER_YEAR), year };
  }

  function sourceFor(id, kind, scope) {
    const entry = P.get(id);
    if (!entry) throw new Error(`缺少课堂来源参数 ${id}。`);
    return { kind, publisher: entry.publisher || entry.source, title: entry.source, table: entry.table || entry.source, dataYear: entry.dataYear, url: entry.url, scope: scope || entry.scope || entry.note };
  }
  function collectSources() {
    const seen = new Set(), sources = [];
    for (const id of parameterIds()) {
      const official = id.startsWith('base.') || id.startsWith('food.') || id.startsWith('elec.');
      const source = sourceFor(id, id.startsWith('classroom.') ? '教学参数' : official ? '官方统计' : '研究参数');
      const key = `${source.title}|${source.table}|${source.dataYear}`;
      if (!seen.has(key)) { seen.add(key); sources.push(source); }
    }
    return sources;
  }
  function parameterIds() {
    return [
      'classroom.diet.reference.energy_kcal', ...BALANCED_PRODUCTS.map((item) => `classroom.diet.reference.${item.product}`),
      'classroom.food_energy.rice_cooked', 'classroom.food_energy.rice_raw', 'classroom.food_energy.pork',
      'base.residential_electricity_percapita', 'elec.co2.national', 'carbon.S', 'carbon.S.low', 'carbon.S.high', 'carbon.ocean.account',
      'food.meat.national', 'food.poultry.national',
      ...BALANCED_PRODUCTS.flatMap((item) => {
        const yieldId = P.yieldOf(OPTS.yieldSet, item.product)?.entry?.id;
        return [...(yieldId ? [yieldId] : []), `co2e.food.${item.product}`];
      }),
      'eqf.nfa-2026-derived.crop', 'eqf.nfa-2026-derived.grazing', 'eqf.nfa-2026-derived.fishing', 'eqf.nfa-2026-derived.forest'
    ];
  }

  function calculate(raw) {
    const input = normalizeInput(raw);
    const baseProfile = PROFILES.find((profile) => profile.id === input.profileId), energyKcalPerDay = input.customEnergyKcal ?? positiveParam(baseProfile.paramId);
    const profile = { ...baseProfile, energyKcal: energyKcalPerDay, custom: input.customEnergyKcal !== null };
    const diets = [balancedDiet(energyKcalPerDay), riceDiet(energyKcalPerDay), porkDiet(energyKcalPerDay)];
    const electricity = electricityExperiment(input.electricityScale), selected = diets.find((diet) => diet.id === input.selectedDiet);
    const annualGha = selected.annualGha + electricity.year.gha;
    const combined = {
      dietId: selected.id, dailyGha: annualGha / DAYS_PER_YEAR, annualGha,
      dietAnnualGha: selected.annualGha, electricityAnnualGha: electricity.year.gha,
      dietShare: annualGha > 0 ? selected.annualGha / annualGha : null, electricityShare: annualGha > 0 ? electricity.year.gha / annualGha : null
    };
    return {
      kind: 'simple-classroom-lab', period: 'year', presentation: { period: 'year' }, input, profile, energyKcalPerDay, diets, electricity, combined,
      total_gha: annualGha,
      sources: collectSources(), params: P.snapshot(parameterIds()),
      warnings: [
        '本实验只比较等能量饮食的生物资源生产土地与水域及独立生活用电碳足迹，不是个人完整生态足迹；不计出行、用水、住房、公共服务和其他消费。',
        '极端米饭或猪肉情景仅作思想实验，等能量不代表营养等价，不构成饮食建议。',
        '生产土地与水域平方米/亩、森林碳吸收服务面积与全球公顷是三类不同指标；不得把 gha×15 称为实际良田亩数，也不得用 gha 换算足球场。',
        '人均生活用电是全国居民统计背景，不是高中生专属均值；电力采用直接 CO₂ 因子，不是完整生命周期电力碳足迹。'
      ]
    };
  }

  return { DAYS_PER_YEAR, FOOTBALL_FIELD_M2, OPTS, ELECTRICITY_BASE_KWH, POWER_SCALES, PROFILES, DIETS, SUPPORTED_SCHEMAS, DEFAULT_INPUT, normalizeInput, electricityExperiment, calculate };
}));
