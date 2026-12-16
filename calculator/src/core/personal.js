/* 个人清单与校准分摊：课堂和个人研究页共享同一活动量计算。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../params.js'), require('./land.js'), require('./factors.js'), require('./carbon.js'), require('./energy.js'), require('./bio.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.personal = factory(root.EF.params, root.EF.core.land, root.EF.core.factors, root.EF.core.carbon, root.EF.core.energy, root.EF.core.bio); }
}(typeof self !== 'undefined' ? self : this, function (P, L, F, Carbon, Energy, Bio) {
  'use strict';
  const QUICK_GOODS_BASE = ['clothing', 'daily', 'transport_communication', 'education_culture', 'health', 'other'].reduce((sum, key) => sum + (P.value('spend.2023.' + key) || 0), 0);
  const QUICK = {
    meat: { label: '畜肉（猪牛羊）食用频率', options: [['不吃畜肉（0 倍）', 0], ['每周 1—2 次（0.4 倍，约 15.2 千克/年）', 0.4], ['每周 3—4 次（0.8 倍，约 30.5 千克/年）', 0.8], ['每周 5—6 次（1 倍，2024 年全国居民人均肉类 38.1 千克/年）', 1], ['每天 2 次以上（1.8 倍，约 68.6 千克/年）', 1.8]] },
    animal: { label: '禽、鱼、蛋、奶食用频率', options: [['基本不吃（0 倍）', 0], ['每周 1—2 次（0.4 倍，约 21.7 千克/年）', 0.4], ['每周 3—4 次（0.8 倍，约 43.4 千克/年）', 0.8], ['每周 5—6 次（1 倍，2024 年全国居民人均禽、鱼、蛋、奶合计 54.3 千克/年）', 1], ['每天 2 次以上（1.8 倍，约 97.7 千克/年）', 1.8]] },
    plant: { label: '主食、蔬果、油糖摄入量', options: [['明显偏少（0.6 倍，约 183.2 千克/年）', 0.6], ['偏少（0.8 倍，约 244.3 千克/年）', 0.8], ['接近全国居民平均（1 倍，2024 年全国居民人均主食、蔬果和油糖合计 305.4 千克/年）', 1], ['偏多（1.2 倍，约 366.5 千克/年）', 1.2], ['明显偏多（1.5 倍，约 458.1 千克/年）', 1.5]] },
    electricity: { label: '家庭用电（相对全国居民人均 997 kWh/年）', options: [['远低于平均（0.5 倍，约 499 kWh/人·年）', 0.5], ['低于平均（0.75 倍，约 748 kWh/人·年）', 0.75], ['接近平均（1 倍，约 997 kWh/人·年）', 1], ['高于平均（1.5 倍，约 1496 kWh/人·年）', 1.5], ['两倍（2 倍，约 1994 kWh/人·年）', 2], ['远高于平均（2.5 倍，约 2493 kWh/人·年）', 2.5]] },
    goods: { label: '商品与私人服务消费水平（相对全国平均）', options: [[`远低于平均（0.5 倍，约 ${Math.round(QUICK_GOODS_BASE * 0.5)} 元/人·年）`, 0.5], [`低于平均（0.8 倍，约 ${Math.round(QUICK_GOODS_BASE * 0.8)} 元/人·年）`, 0.8], [`接近平均（1 倍，约 ${Math.round(QUICK_GOODS_BASE)} 元/人·年）`, 1], [`高于平均（1.5 倍，约 ${Math.round(QUICK_GOODS_BASE * 1.5)} 元/人·年）`, 1.5], [`远高于平均（2.5 倍，约 ${Math.round(QUICK_GOODS_BASE * 2.5)} 元/人·年）`, 2.5]] }
  };
  const QUICK_GROUPS = { meat: ['meat'], animal: ['poultry', 'fish', 'eggs', 'milk'], plant: ['grain', 'oil', 'vegetables', 'fruit', 'sugar'] };
  const FOOD_PRODUCTS = P.PRODUCTS.filter((p) => p.baseline), FOOD_CO2E_MISSING = FOOD_PRODUCTS.filter((p) => p.co2e === null).map((p) => p.id);
  const PROD_GROUP = Object.fromEntries(Object.entries(QUICK_GROUPS).flatMap(([group, products]) => products.map((product) => [product, group])));
  const CHINA23 = P.ACCOUNTS.china['2023'], BUILT_FIXED = CHINA23.efc_components_percapita.built, FOREST_FIXED = CHINA23.efc_components_percapita.forest, NAT_EFC = CHINA23.efc_percapita;
  const WORLD_BC = P.value('acct.world.2025.biocap_percapita'), NAT_ELEC = P.value('base.residential_electricity_percapita');
  const NAT_FUELS = { naturalgas: P.value('base.residential_naturalgas_percapita') / 1000, lpg: P.value('base.residential_lpg_percapita') / 1000, rawcoal: P.value('base.residential_coal_percapita') / 1000 };
  const [GAS_CO2, LPG_CO2, COAL_CO2, GASOLINE_CO2, DIESEL_CO2] = ['naturalgas', 'lpg', 'rawcoal', 'gasoline', 'diesel'].map((id) => Energy.fuelCO2(id, 1).co2_t);
  const natBaseCache = Object.create(null), foodPlanCache = Object.create(null);
  function quickMultipliers(answers = {}) {
    const multipliers = {};
    for (const [product, group] of Object.entries(PROD_GROUP)) {
      const key = L.isNum(answers?.[product]) ? product : group;
      multipliers[product] = L.isNum(answers?.[key]) ? L.reqNN(answers[key], key) : 1;
    }
    return multipliers;
  }
  function foodAmounts(input, area = input?.area) {
    const output = {}, food = input?.food, detailed = food?.mode === 'detailed';
    const multipliers = detailed ? null : quickMultipliers(food?.answers);
    for (const { id, baseline: levels } of FOOD_PRODUCTS) {
      const baseline = levels[area] ?? levels.national;
      if (!detailed) {
        const multiplier = multipliers[id];
        output[id] = { amount: baseline * multiplier, source: 'quick', baseline, multiplier };
      } else if (L.isNum(food.amounts?.[id])) {
        output[id] = { amount: L.reqNN(food.amounts[id], id), source: 'detailed', baseline };
      } else if (food.references?.[id] === true) {
        output[id] = { amount: levels.national, source: 'national', baseline: levels.national };
      } else output[id] = { amount: null, source: 'missing', baseline };
    }
    return output;
  }
  function getFoodPlan(eqfSet, yieldSet, scale) {
    const key = `${eqfSet}|${yieldSet}|${scale}`; if (foodPlanCache[key]) return foodPlanCache[key];
    const rows = [], warnings = [];
    for (const product of FOOD_PRODUCTS) {
      const yieldInfo = P.yieldOf(yieldSet, product.id), eqf = P.eqf(eqfSet, product.land) * scale;
      if (yieldInfo.fallback) warnings.push(`${product.name}：2024 年无公开统一单产，沿用 1990 年代旧值 ${yieldInfo.value} ${product.unit}/hm2。`);
      if (yieldInfo.entry && yieldInfo.entry.id === 'yield.fao-2024.sugar') warnings.push(yieldInfo.entry.note);
      rows.push({ id: product.id, name: product.name, unit: product.unit, land: product.land, group: PROD_GROUP[product.id], baseline: product.baseline, yield: yieldInfo.value, yieldFallback: !!yieldInfo.fallback, eqf, invY: 1 / yieldInfo.value, ghaPerUnit: eqf / yieldInfo.value, co2ePerUnit: product.co2e === null ? 0 : product.co2e / 1000 });
    }
    return (foodPlanCache[key] = Object.freeze({ rows, warnings }));
  }
  function getNatBaseline(eqfSet, yieldSet, opts) {
    const k = Carbon.carbonK(opts), key = `${eqfSet}|${yieldSet}|${k.oceanMode}|${k.S}|${k.eqf_forest}`; if (natBaseCache[key]) return natBaseCache[key];
    const plan = getFoodPlan(eqfSet, yieldSet, F.scaleOf(opts)); let nationalFood = 0;
    for (const row of plan.rows) nationalFood += row.baseline.national * row.ghaPerUnit;
    const nationalHousing = Energy.energyFootprint({ fuels: NAT_FUELS, electricity_kWh: NAT_ELEC, gridFactor: P.ELECTRICITY.national.value, boundary: 'terminal' }, opts).gha;
    return (natBaseCache[key] = Object.freeze({ variableNat: nationalFood + nationalHousing, gap: NAT_EFC - (nationalFood + nationalHousing + BUILT_FIXED + FOREST_FIXED) }));
  }
  const PASSENGER_MODES = [
    ['bus_pkm', '公交', P.CO2E.busDiesel], ['rail_pkm', '轨道交通（按高铁系数）', P.CO2E.hsr],
    ['hsr_pkm', '高铁', P.CO2E.hsr], ['air_pkm', '民航', P.CO2E.air]
  ];
  const TRANSPORT_FIELDS = ['car_km', ...PASSENGER_MODES.map(([key]) => key)];
  const carDensity = (type) => type === 'diesel' ? 0.845 : 0.775;
  const carFuelTonnes = (km, liters, type) => km * liters / 100 * carDensity(type) / 1000;
  const passengerCO2 = (pkm, factor) => pkm * factor / 1e6;
  function calibrate(variableUser, national, scalableShare, goodsLevel, excludedLands = []) {
    const ratio = national.variableNat > 0 ? variableUser / national.variableNat : 1;
    const scaled = national.gap > 0 ? national.gap * scalableShare * ratio * goodsLevel : 0;
    const fixedAllocation = national.gap > 0 ? national.gap * (1 - scalableShare) : 0;
    const components = CHINA23.efc_components_percapita, sum = L.sumLands(components);
    const byLand = Object.fromEntries(L.LANDS.map(land => [land, sum > 0 ? (scaled + fixedAllocation) * components[land] / sum : 0]));
    // 实物量只能证明本人申报的范围。重叠不明的整类估计另列，不向其它地类重新分摊。
    const excluded = {};
    let retained = 1;
    for (const land of excludedLands) {
      excluded[land] = byLand[land];
      byLand[land] = 0;
      if (sum > 0) retained -= components[land] / sum;
    }
    return { ratio, scaled: scaled * retained, fixedAllocation: fixedAllocation * retained, byLand, excluded };
  }
  function sharedAreaGha(area, denominator, conversion) {
    if (area === 0) return 0;
    return L.isNum(area) && L.isNum(denominator) && denominator > 0 ? area / denominator / 10000 * conversion : null;
  }
  function materialInputs(input, opts) {
    const materials = {};
    if (L.isNum(input.timber_m3)) {
      const wood = Bio.bioFootprint([{ product: 'timber', amount: input.timber_m3 }], opts);
      materials.forest = { gha: wood.items[0]?.gha ?? null, note: '原木当量 ÷ 世界单产 × 林地均衡因子', detail: wood.items[0] ?? null };
    }
    if (L.isNum(input.builtUp_m2)) {
      const area = L.reqNN(input.builtUp_m2, 'builtUp_m2'), factor = F.bcFactor(opts.yfSet || 'china-2026-derived', opts, 'built');
      const users = Number.isInteger(input.builtUsers) && input.builtUsers > 0 ? input.builtUsers : null;
      materials.built = { gha: sharedAreaGha(area, users, factor), note: '实际占地 ÷ 共享人数 ÷ 10000 × 每公顷折算值', detail: { area, users, factor } };
    }
    return materials;
  }
  const MISSING_CONVERSIONS = [
    ['paper_kg', 'forest', '纸品', 'kg', 'paper_timber'], ['road_km', 'built', '道路里程', 'km', 'road_land'],
    ['housing.floor_m2', 'built', '住房建筑面积', 'm2', 'floor_land']
  ];
  function unsupportedInputs(input) {
    const records = [];
    for (const [id, land, question, unit, conversion] of MISSING_CONVERSIONS) {
      const value = id === 'housing.floor_m2' ? input.housing?.floor_m2 : input[id];
      if (value === undefined) continue;
      if (L.isNum(value)) L.reqNN(value, id);
      records.push({ id, land, question, unit, value, entry: P.get('conversion.' + conversion), gha: value === 0 ? 0 : null });
    }
    return records;
  }
  function personalInventory(input = {}, opts = {}) {
    input = input || {}; opts = opts || {}; const eqfSet = opts.eqfSet || 'nfa-2026-derived', yieldSet = opts.yieldSet || 'fao-2024', scale = F.scaleOf(opts);
    const area = input.area === 'urban' || input.area === 'rural' ? input.area : 'national';
    const householdSize = L.isNum(input.householdSize) && input.householdSize > 0 ? input.householdSize : P.value('base.household_size');
    const gridFactor = L.isNum(opts.gridFactor) ? L.reqNN(opts.gridFactor, 'gridFactor') : P.ELECTRICITY.national.value;
    const scalableShare = L.isNum(input.scalableShare) ? input.scalableShare : P.SERVICE.scalableShare.value;
    if (scalableShare < 0 || scalableShare > 1) throw new Error('参数 scalableShare 必须在 0—1 之间');
    const goodsLevel = L.reqNN(L.isNum(input.goodsLevel) ? input.goodsLevel : (L.isNum(input.quick && input.quick.goods) ? input.quick.goods : 1), 'goodsLevel');
    const amounts = foodAmounts(input, area), missingFood = [];
    const plan = L.clone(getFoodPlan(eqfSet, yieldSet, scale)), foodGhaLand = L.emptyLands(), foodItems = new Array(plan.rows.length);
    let foodCO2 = 0, foodGha = 0;
    for (let i = 0; i < plan.rows.length; i++) {
      const row = plan.rows[i], { amount, source } = amounts[row.id];
      const hectares = amount === null ? null : amount * row.invY, globalHectares = amount === null ? null : amount * row.ghaPerUnit;
      if (amount === null) missingFood.push('food.' + row.id);
      else { foodGhaLand[row.land] += globalHectares; foodGha += globalHectares; foodCO2 += amount * row.co2ePerUnit; }
      foodItems[i] = { product: row.id, name: row.name, amount, source, unit: row.unit, yield: row.yield, yieldFallback: row.yieldFallback, land: row.land, eqf: row.eqf, ha: hectares, gha: globalHectares };
    }
    const housing = input.housing || {};
    const actualElectricity = input.electricityMode !== 'quick' && L.isNum(housing.electricity_kWh);
    const electricityKWh = actualElectricity ? housing.electricity_kWh :
      (input.electricityMode !== 'actual' && L.isNum(input.quick?.electricity) ? NAT_ELEC * householdSize * input.quick.electricity : null);
    const housingFuels = {}, assumedFuels = [];
    for (const [id, field] of [['naturalgas', 'naturalGas_m3'], ['lpg', 'lpg_kg'], ['rawcoal', 'coal_kg']]) {
      if (housing[field] != null) housingFuels[id] = L.reqNN(housing[field], field) / 1000;
      else { housingFuels[id] = NAT_FUELS[id] * householdSize; assumedFuels.push(P.fuel(id).name); }
    }
    const housingEnergy = Energy.energyFootprint({ fuels: housingFuels, electricity_kWh: electricityKWh, gridFactor, boundary: 'terminal' }, opts);
    const housingPerCapita = housingEnergy.gha / householdSize, housingCO2 = housingEnergy.co2_t / householdSize;
    const transport = input.transport || {}, transportItems = []; let transportCO2 = 0;
    const evConflict = transport.car_type === 'ev' && transport.car_km === 0 && L.isNum(transport.ev_kWh) && transport.ev_kWh > 0;
    if (L.isNum(transport.car_km) && transport.car_km > 0) {
      if (transport.car_type === 'ev') {
        const evKWh = L.isNum(transport.ev_kWh) ? L.reqNN(transport.ev_kWh, 'ev_kWh') : transport.car_km * 0.16, co2 = evKWh * gridFactor / 1000;
        transportCO2 += co2; transportItems.push({ estimated: !L.isNum(transport.ev_kWh), mode: '纯电小汽车', activity: transport.car_km + ' km', co2_t: co2, factor: `按 ${L.round(evKWh / transport.car_km, 3)} kWh/km × ${gridFactor} kgCO2/kWh` });
      } else {
        const liters = L.isNum(transport.car_l_per100km) ? L.reqNN(transport.car_l_per100km, 'car_l_per100km') : 7.5, diesel = transport.car_type === 'diesel', density = carDensity(transport.car_type);
        const co2 = carFuelTonnes(transport.car_km, liters, transport.car_type) * (diesel ? DIESEL_CO2 : GASOLINE_CO2);
        transportCO2 += co2; transportItems.push({ estimated: !L.isNum(transport.car_l_per100km) || !['gasoline', 'diesel'].includes(transport.car_type), mode: diesel ? '柴油小汽车' : '汽油小汽车', activity: transport.car_km + ' km', co2_t: co2, factor: `${liters} L/100km × 密度 ${density} kg/L` });
      }
    }
    const missingTransport = input.food?.mode === 'detailed' ? TRANSPORT_FIELDS
      .filter(key => Object.hasOwn(transport, key) && transport[key] == null)
      .map(key => 'transport.' + key) : [];
    if (evConflict) missingTransport.push('transport.car_km');
    for (const [key, label, { value: factor }] of PASSENGER_MODES) {
      if (L.isNum(transport[key]) && transport[key] > 0) { const co2 = passengerCO2(transport[key], factor); transportCO2 += co2; transportItems.push({ mode: label, activity: transport[key] + ' 人公里', co2_t: co2, factor: factor + ' gCO2/人公里' }); }
    }
    const transportFp = Carbon.carbonFootprint(transportCO2, opts);
    for (const item of foodItems) if (item.gha === null) foodGhaLand[item.land] = null;
    const completeFood = !missingFood.length;
    const missingElectricity = input.electricityMode === 'actual' && electricityKWh === null;
    const completeCarbon = !missingElectricity && !missingTransport.length;
    const variableUser = completeFood && completeCarbon ? foodGha + housingPerCapita + transportFp.gha : null;
    const measuredFood = foodItems.reduce((sum, item) => item.source === 'detailed' ? sum + item.gha : sum, 0);
    const measuredEnergy = input.householdConfirmed === false || !L.isNum(input.householdSize) || input.householdSize <= 0 ? 0 :
      (housingEnergy.byFuel.reduce((sum, item) => assumedFuels.includes(item.name) ? sum : sum + item.co2_t, 0) +
      (actualElectricity ? housingEnergy.electricity.co2_t : 0)) * housingEnergy.K / householdSize;
    const measuredTransport = transportItems.reduce((sum, item) => item.estimated ? sum : sum + item.co2_t, 0) * transportFp.K;
    const measured = measuredFood + measuredEnergy + measuredTransport;
    const warnings = [...plan.warnings, ...housingEnergy.warnings];
    if (evConflict) warnings.push('小汽车里程为 0 但纯电用电量大于 0，请核对。');
    if (!L.isNum(input.builtUp_m2) && P.value('base.housing_floor_area') === null) warnings.push(`人均住房建筑面积基线未核到官方原表，建设用地按国家人均 ${L.round(BUILT_FIXED)} gha 固定，不随住房面积缩放。`);
    if (assumedFuels.length) warnings.push(`${assumedFuels.join('、')}留空，按全国人均用量估算。家中不用的燃料请填 0。`);
    if (NAT_ELEC !== null) warnings.push('生活用电、天然气、液化石油气和煤炭的全国基线来自《中国统计年鉴2025》表 9-13（2023）；全国基线未单列交通，交通及其他未覆盖项仍进入校准分摊。');
    const missing = FOOD_CO2E_MISSING.length ? ['食物碳系数：' + FOOD_CO2E_MISSING.join('、')] : [];
    for (const item of housingEnergy.missing) if (!missing.includes(item)) missing.push(item);
    missing.push(...missingFood, ...missingTransport);
    return { area, householdSize, gridFactor, scalableShare, goodsLevel, foodGhaLand, foodItems, measured, knownFoodGha: missingFood.length === foodItems.length ? null : foodGha, foodGha: completeFood ? foodGha : null, foodCO2: completeFood ? foodCO2 : null, housingEnergy, housingPerCapita, housingCO2, electricityKWh, assumedFuels, missingTransport, missingPassengers: missingTransport.filter(id => id !== 'transport.car_km'), missingElectricity, completeCarbon, transportItems, transportCO2, transportFp, variableUser, plan, warnings, missing, eqfSet, yieldSet, opts };
  }
  function personalFootprint(input = {}, opts = {}) {
    const inventory = personalInventory(input, opts);
    const { area, householdSize, gridFactor, scalableShare, goodsLevel, foodGhaLand, foodItems, foodGha, foodCO2, housingEnergy, housingPerCapita, housingCO2, electricityKWh, assumedFuels, transportItems, transportCO2, transportFp, variableUser, plan, eqfSet, yieldSet, warnings, missing } = inventory;
    const materials = materialInputs(input || {}, inventory.opts), replaced = Object.keys(materials);
    const unsupported = unsupportedInputs(input || {});
    const national = getNatBaseline(eqfSet, yieldSet, inventory.opts);
    const model = variableUser === null ? null : calibrate(variableUser, national, scalableShare, goodsLevel, replaced);
    const { ratio = null, scaled = null, fixedAllocation = null } = model || {};
    const modules = {
      food: { gha: L.round(foodGha), known_gha: L.round(inventory.knownFoodGha), gha_by_land: L.roundLands(foodGhaLand), items: foodItems },
      housing: { assumed_fuels: assumedFuels, known_gha: L.round(housingPerCapita), gha: inventory.missingElectricity ? null : L.round(housingPerCapita),
        co2_t: inventory.missingElectricity ? null : L.round(housingCO2), electricity_kWh: electricityKWh, gridFactor, detail: housingEnergy },
      transport: { known_gha: L.round(transportFp.gha), gha: inventory.missingTransport.length ? null : L.round(transportFp.gha),
        co2_t: inventory.missingTransport.length ? null : L.round(transportCO2), items: transportItems }
    };
    const directLand = { ...foodGhaLand, carbon: inventory.completeCarbon ? housingPerCapita + transportFp.gha : null };
    let fixed = 0, physical = 0;
    for (const [land, baseline] of [['forest', FOREST_FIXED], ['built', BUILT_FIXED]]) {
      const item = materials[land];
      if (!item) {
        fixed += baseline; directLand[land] = baseline;
        modules[land] = { gha: L.round(baseline), method: 'national', note: '中国 2023 年国家账户人均固定值' };
        continue;
      }
      directLand[land] = item.gha;
      if (item.gha === null) missing.push(land === 'built' ? 'builtUsers（实际占地需提供共享人数）' : 'timber_m3（缺单产）');
      else physical += item.gha;
      modules[land] = { ...item, method: item.gha === null ? 'missing' : 'measured', gha: L.round(item.gha, 8),
        excluded: { baseline_gha: baseline, allocation_gha: model?.excluded[land] ?? null } };
    }
    if (replaced.length) warnings.push('本人申报的地类只计所填原木当量或实际占地，未申报的同类需求待核。因重叠范围不明，原同类全国基线和校准分摊仅供对照，均不再计入。');
    for (const row of unsupported) {
      if (row.gha !== null || !L.isNum(row.value)) continue;
      directLand[row.land] = null;
      missing.push(`${row.id}（${row.question}）：${row.entry.note}`);
    }
    const direct = L.LANDS.some(land => directLand[land] === null) ? null : variableUser + fixed + physical;
    const allocationTotal = model ? scaled + fixedAllocation : null;
    const total = direct === null || !model ? null : direct + allocationTotal;
    const planets = total !== null && housingEnergy.missing.length === 0 && L.isNum(WORLD_BC) && WORLD_BC > 0 ? total / WORLD_BC : null;
    if (national.gap < 0) warnings.push(`清单法覆盖的国家人均值高于账户人均消费足迹（${L.round(national.variableNat + BUILT_FIXED + FOREST_FIXED)} > ${NAT_EFC}），校准分摊为 0；请检查单产或基线。`);
    const byLand = {};
    for (const land of L.LANDS) {
      const value = directLand[land], allocation = materials[land] ? 0 : model?.byLand[land] ?? null;
      const sum = value === null || allocation === null ? null : value + allocation;
      byLand[land] = { direct_gha: L.round(value, 8), allocation_gha: L.round(allocation, 8), total_gha: L.round(sum, 8),
        share: total > 0 ? L.round(sum / total, 8) : null, method: value === null ? 'missing' : materials[land] ? modules[land].method : allocation > 0 ? 'inventory+fixed-baseline+modeled-allocation' : 'inventory+fixed-baseline',
        source: materials[land] ? modules[land].note : '中国 2023 年国家消费账户六类构成。分摊为本项目模型，非官方个人分解。' };
    }
    const extraParams = unsupported.map(row => row.entry.id);
    if (materials.forest) extraParams.push(P.yieldOf(yieldSet, 'timber').entry.id);
    if (materials.built) extraParams.push(P.YF_SETS[inventory.opts.yfSet || 'china-2026-derived'].entries.built.id);
    const { oceanMode, S } = Carbon.carbonK(inventory.opts);
    const options = { eqfSet, yieldSet, gridFactor, scalableShare, oceanMode, S, eqfScale: F.scaleOf(inventory.opts), yfSet: inventory.opts.yfSet || 'china-2026-derived' };
    if (L.isNum(inventory.opts.yieldOverrides?.timber)) options.yieldOverrides = { timber: inventory.opts.yieldOverrides.timber };
    const knownDirect = (inventory.knownFoodGha ?? 0) + housingPerCapita + transportFp.gha + fixed + physical;
    return {
      area, householdSize, eqfSet, yieldSet, options,
      direct: { known_gha: L.round(knownDirect), gha_by_land: L.roundLands(directLand), gha: L.round(direct), variable_gha: L.round(variableUser), fixed_gha: L.round(fixed), physical_gha: L.round(physical, 8) },
      by_module: modules,
      co2: { food_tCO2e: L.round(foodCO2), energy_tCO2: modules.housing.co2_t, transport_tCO2: modules.transport.co2_t, mixed_total: variableUser === null ? null : L.round(foodCO2 + housingCO2 + transportCO2), note: '食物为消费端生命周期 CO2e，能源与交通为直接 CO2；口径不同，分列展示，不折算成 gha。' },
      baseline: { national_direct_gha: L.round(national.variableNat + BUILT_FIXED + FOREST_FIXED), national_per_capita_efc: NAT_EFC, variable_national: L.round(national.variableNat), gap: L.round(national.gap) },
      allocation: { scalable_share: scalableShare, goods_level: goodsLevel, ratio: L.round(ratio), scaled_gha: L.round(scaled), fixed_gha: L.round(fixedAllocation), raw_gap_gha: L.round(national.gap), applied_gha: L.round(allocationTotal), excluded_lands: replaced, status: !model ? 'missing-inventory' : national.gap < 0 ? 'negative-gap-clamped-with-warning' : 'ok', method: '按中国 2023 年消费账户六类构成分摊；本项目模型，不是官方个人分解。', note: '社会分摊与未覆盖项：账户人均消费足迹减去清单法覆盖的国家人均值；其中一部分按个人消费比例缩放，其余按国家人均固定。GFN 未公开政府与军队的分摊公式，此处为可调假设。' },
      by_land: byLand,
      total_gha: L.round(total), planets: L.round(planets), overshoot_day_of_year: L.isNum(planets) && planets > 1 ? Math.max(1, Math.floor(365 / planets)) : null, world_biocapacity_per_capita: WORLD_BC,
      coverage: total > 0 ? L.round(direct / total) : null, warnings, missing,
      traceable_coverage: total > 0 ? (inventory.measured + physical) / total : null,
      unsupported: unsupported.map(({ entry, ...item }) => ({ ...item, factor: entry.id, status: item.gha === null ? 'missing' : 'known' })),
      params: P.snapshot([...extraParams,...plan.rows.map((row) => P.yieldOf(yieldSet, row.id).entry.id), `eqf.${eqfSet}.crop`, `eqf.${eqfSet}.forest`, `eqf.${eqfSet}.grazing`, `eqf.${eqfSet}.fishing`, 'carbon.S', 'carbon.ocean.account', 'acct.world.2025.biocap_percapita', 'acct.china.2023.efc_percapita', 'base.residential_electricity_percapita', 'base.residential_naturalgas_percapita', 'base.residential_lpg_percapita', 'base.residential_coal_percapita', 'base.household_size', 'service.scalable_share'])
    };
  }
  return { QUICK, QUICK_GROUPS, PROD_GROUP, PASSENGER_MODES, carDensity, carFuelTonnes, passengerCO2, calibrate, sharedAreaGha, unsupportedInputs, quickMultipliers, foodAmounts, personalInventory, personalFootprint, getNatBaseline, WORLD_BC, NAT_EFC, BUILT_FIXED, FOREST_FIXED };
}));
