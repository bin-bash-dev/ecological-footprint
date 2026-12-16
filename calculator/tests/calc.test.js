'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/params.js');
const C = require('../src/calc.js');
const K = require('../src/cases.js');
const A = require('../src/accounts_2026.js');

function near(actual, expected, tol, msg) {
  assert.ok(Math.abs(actual - expected) <= tol, (msg || '') + ' 期望 ' + expected + ' ± ' + tol + '，实际 ' + actual);
}

test('参数库：结构与来源完整', () => {
  assert.deepStrictEqual(P.validate(), []);
  assert.ok(P.list().length > 200);
  P.list().forEach((e) => {
    assert.ok(e.id && e.unit && e.confidence, '条目字段缺失：' + e.id);
    if (e.value === null) { assert.strictEqual(e.confidence, 'missing', e.id + ' 空值必须标 missing'); }
    else { assert.ok(e.source, e.id + ' 缺来源'); }
  });
  assert.ok(P.listByConfidence('missing').length >= 10);
});

test('参数库：2026 版反推均衡因子与账户一致', () => {
  const w = A.world['2023'].eqf_derived;
  near(P.eqf('nfa-2026-derived', 'crop'), w.crop, 1e-9);
  near(P.eqf('nfa-2026-derived', 'forest'), w.forest, 1e-9);
  near(P.eqf('nfa-2026-derived', 'grazing'), w.grazing, 1e-9);
  near(P.eqf('nfa-2026-derived', 'fishing'), w.fishing, 1e-9);
  near(P.eqf('nfa-2026-derived', 'built'), w.crop, 1e-9);
  near(P.eqf('nfa-2026-derived', 'carbon'), w.forest, 1e-9);
  const c = A.china['2023'].eqf_times_yf;
  near(P.yf('china-2026-derived', 'crop'), c.crop / w.crop, 1e-9);
  near(P.yf('account-gha-per-ha', 'forest'), c.forest, 1e-9);
});

test('碳换算：K 的中心值、区间与两种海洋口径', () => {
  const k = C.carbonK({ eqfSet: 'nfa-2026-derived' });
  near(k.K, 0.32104, 1e-4, '账户口径中心值');
  assert.ok(k.K_low < k.K && k.K < k.K_high);
  near(k.K_low, (12 / 44) * (1 - k.f_ocean) * k.eqf_forest / 1.10, 1e-9);
  near(k.K_high, (12 / 44) * (1 - k.f_ocean) * k.eqf_forest / 0.36, 1e-9);
  const k2 = C.carbonK({ eqfSet: 'nfa-2026-derived', oceanMode: 'anthro' });
  near(k2.K, 0.33877, 1e-4, '人为排放口径中心值');
  assert.ok(k2.K > k.K);
  const cf = C.carbonFootprint(1, { eqfSet: 'nfa-2026-derived' });
  near(cf.gha, k.K, 1e-12);
  near(cf.forest_ha * cf.eqf_forest, cf.gha, 1e-9);
});

test('燃料排放：指南系数', () => {
  near(C.fuelCO2('gasoline', 1).co2_t, 43.124 * 18.9 * 44 / 12 / 1000, 1e-9);
  near(C.fuelCO2('naturalgas', 1).co2_t, 38.978 * 15.3 * 44 / 12 / 1000, 1e-9);
  near(C.fuelCO2('rawcoal', 1).co2_t, 20.934 * 26.7 * 44 / 12 / 1000, 1e-9, '通用原煤采用其他行业缺省氧化率 100%');
  near(C.fuelCO2('coke', 1).co2_t, 28.47 * 29.2 * 44 / 12 / 1000, 1e-9);
  near(C.fuelCO2('washedcoal', 1).co2_t, 20.934 * 25.2 * 44 / 12 / 1000, 1e-9, '表 2.2 洗精煤');
  near(C.fuelCO2('othercoal', 1).co2_t, 20.934 * 25.4 * 44 / 12 / 1000, 1e-9, '表 2.2 其他洗煤');
  assert.strictEqual(P.value('fuel.rawcoal.ox'), 1.0, '通用原煤默认氧化率对应其他行业');
  near(C.fuelCO2('rawcoal', 1, { ox: 0.99 }).co2_t / C.fuelCO2('rawcoal', 1).co2_t, 0.99, 1e-12, '电站锅炉可覆盖为 99%');
  const miss = C.fuelCO2('gangue', 1);
  assert.strictEqual(miss.co2_t, null);
  assert.strictEqual(miss.missing, 'ncv');
  const fixed = C.fuelCO2('gangue', 1, { ncv: 8.374 });
  assert.ok(fixed.co2_t > 0);
});

test('能源足迹：两种口径互斥与重复计算警告', () => {
  const primary = C.energyFootprint({ fuels: { rawcoal: 1000 }, electricity_kWh: 50000, gridFactor: 0.5306, boundary: 'primary' }, {});
  assert.strictEqual(primary.electricity, null);
  assert.ok(primary.warnings.some((w) => w.indexOf('忽略') >= 0));
  const terminal = C.energyFootprint({ fuels: { rawcoal: 1000 }, electricity_kWh: 50000, gridFactor: 0.5306, boundary: 'terminal' }, {});
  assert.ok(terminal.electricity && terminal.electricity.co2_t > 0);
  assert.ok(terminal.warnings.some((w) => w.indexOf('重复') >= 0));
  const chain = C.energyFootprint({ fuels: { rawcoal: 1, washedcoal: 1, coke: 1 }, boundary: 'terminal', electricity_kWh: 1 }, {});
  assert.ok(chain.warnings.some((w) => w.indexOf('洗精煤') >= 0));
  const noElec = C.energyFootprint({ fuels: {}, boundary: 'terminal' }, {});
  assert.ok(noElec.missing.indexOf('electricity') >= 0);
});

test('生物资源足迹：旧单产复现与新单产回退标注', () => {
  const b = C.bioFootprint([{ product: 'grain', amount: 477934000 }], { eqfSet: 'legacy-1999', yieldSet: 'legacy-1990s' });
  near(b.items[0].ha, 477934000 / 2744, 1e-6, '三明粮食面积（原文表 2 记为 174,174.183，差 0.015 hm2）');
  near(b.gha_by_land.crop, 174174.183 * 2.8, 1);
  const m = C.bioFootprint([{ product: 'meat', amount: 1000 }], { eqfSet: 'nfa-2026-derived', yieldSet: 'fao-2024' });
  assert.strictEqual(m.items[0].yieldFallback, true);
  assert.ok(m.warnings.length > 0);
  const miss = C.bioFootprint([{ product: 'grain', amount: null }], {});
  assert.ok(miss.missing.indexOf('grain') >= 0);
  assert.strictEqual(miss.gha, 0);
});

test('生物承载力：账户系数不再乘均衡因子', () => {
  const a = C.biocapacity({ crop: 100, forest: 100, built: 0, fishing: 0, grazing: 0 }, { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', population: 100 });
  const b = C.biocapacity({ crop: 100, forest: 100, built: 0, fishing: 0, grazing: 0 }, { eqfSet: 'nfa-2026-derived', yfSet: 'account-gha-per-ha', population: 100 });
  near(a.gha_by_land.crop, 100 * P.yf('china-2026-derived', 'crop') * P.eqf('nfa-2026-derived', 'crop'), 1e-9);
  near(b.gha_by_land.crop, 100 * P.yf('account-gha-per-ha', 'crop'), 1e-9);
  near(a.gha_per_capita_deducted, a.gha_per_capita * 0.88, 1e-12);
});

test('缺失参数：保留 missing，不静默归零', () => {
  const ids = ['yield.fao-2024.meat', 'fuel.gangue.ncv', 'base.housing_floor_area'];
  const snap = P.snapshot(ids);
  assert.deepStrictEqual(snap.map((x) => x.id), ids);
  snap.forEach((x) => {
    assert.strictEqual(x.value, null);
    assert.strictEqual(x.confidence, 'missing');
  });
  assert.strictEqual(C.fuelCO2('gangue', 1).co2_t, null);
  const personal = C.personalFootprint({ area: 'national', householdSize: 2.52, food: { mode: 'detailed', amounts: { grain: 100, meat: 20 } }, housing: { electricity_kWh: 2780 } }, {});
  assert.ok(personal.missing.includes('食物碳系数：sugar'));
  assert.ok(personal.warnings.some((w) => w.includes('人均住房建筑面积基线未核到')));
});

test('邱寿丰式本地产量因子', () => {
  const yf = C.localYieldFactor([{ p_t: 100, y_world: 4, y_local: 5 }, { p_t: 50, y_world: 2, y_local: 2 }]);
  near(yf.yf, (100 / 4 + 50 / 2) / (100 / 5 + 50 / 2), 1e-12);
  assert.strictEqual(C.localYieldFactor([]).yf, null);
});

test('区域足迹：合成算例与缺项处理', () => {
  const res = C.regionalFootprint({
    name: '测试区', year: 2024, population: 100000,
    bio: [{ product: 'grain', amount: 10000000 }],
    energy: { fuels: { rawcoal: 10000 }, boundary: 'terminal', electricity_kWh: 5000000, gridFactor: 0.5306 },
    builtUp_ha: 1000,
    areas: { crop: 5000, forest: 20000, built: 1000, grazing: 0, fishing: 0 }
  }, { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024' });
  assert.ok(res.ef_production.gha > 0 && res.bc.gha > 0);
  assert.ok(res.coverage.missing.indexOf('builtUp_ha') < 0);
  assert.strictEqual(res.ef_consumption, null);
  const emptyTrade = C.regionalFootprint({ population: 1000, bio: [], bioImports: [], bioExports: [], energy: {}, areas: {}, builtUp_ha: 10 }, {});
  assert.strictEqual(emptyTrade.ef_consumption, null, '空调入调出数组不能触发消费口径');
  const zeroTrade = C.regionalFootprint({ population: 1000, bio: [], bioImports: [{ product: 'grain', amount: 0 }], bioExports: [], energy: {}, areas: {}, builtUp_ha: 10 }, {});
  assert.ok(zeroTrade.ef_consumption, '显式零贸易应生成消费口径');
  assert.strictEqual(zeroTrade.ef_consumption.per_capita, zeroTrade.ef_production.per_capita, '显式零贸易不改变总量');
  assert.ok(res.carbon_share > 0 && res.carbon_share < 1);
  assert.throws(() => C.regionalFootprint({ population: 0 }, {}), /必须大于 0/);
  const noBuilt = C.regionalFootprint({ population: 1000, bio: [], energy: {}, areas: {} }, {});
  assert.ok(noBuilt.coverage.missing.indexOf('builtUp_ha') >= 0);
});

test('区域敏感性：均衡因子与固碳率区间', () => {
  const s = C.regionalSensitivity({ population: 100000, bio: [{ product: 'grain', amount: 10000000 }], energy: { fuels: { rawcoal: 10000 }, boundary: 'primary' }, builtUp_ha: 1000, areas: { crop: 5000, forest: 20000, built: 1000 } }, {});
  assert.strictEqual(s.rows.length, 10);
  assert.ok(s.rows[1].ef_per_capita < s.rows[0].ef_per_capita, '均衡因子 −10% 应降低足迹');
  assert.ok(s.rows[2].ef_per_capita > s.rows[0].ef_per_capita, '均衡因子 +10% 应提高足迹');
  assert.ok(s.rows[3].ef_per_capita < s.rows[0].ef_per_capita, '固碳率上界应降低碳足迹');
  assert.ok(s.rows[4].ef_per_capita > s.rows[0].ef_per_capita, '固碳率下界应提高碳足迹');
});

test('个人足迹：全国平均输入还原国家人均消费足迹', () => {
  const hh = P.value('base.household_size');
  const housing = {
    electricity_kWh: P.value('base.residential_electricity_percapita') * hh,
    naturalGas_m3: P.value('base.residential_naturalgas_percapita') * hh,
    lpg_kg: P.value('base.residential_lpg_percapita') * hh,
    coal_kg: P.value('base.residential_coal_percapita') * hh
  };
  const p = C.personalFootprint({ area: 'national', householdSize: hh, housing }, {});
  near(p.total_gha, P.value('acct.china.2023.efc_percapita'), 0.01, '全国平均应还原账户人均');
  assert.ok(p.planets > 1);
  assert.ok(p.overshoot_day_of_year > 0 && p.overshoot_day_of_year <= 365);
  assert.ok(p.coverage > 0 && p.coverage < 1);
  assert.ok(C.QUICK.meat.options.find((o) => o[1] === 1)[0].includes('2024 年全国居民人均肉类 38.1 千克/年'));
  assert.ok(C.QUICK.animal.options.find((o) => o[1] === 1)[0].includes('54.3 千克/年'));
  assert.ok(C.QUICK.plant.options.find((o) => o[1] === 1)[0].includes('305.4 千克/年'));
  assert.ok(C.QUICK.meat.options.find((o) => o[1] === 0.4)[0].includes('0.4 倍，约 15.2 千克/年'));
  assert.ok(C.QUICK.electricity.options.find((o) => o[1] === 1)[0].includes('997 kWh/人·年'));
  assert.strictEqual(C.QUICK.goods.options.find((o) => o[1] === 1)[0], '接近平均（1 倍，约 12718 元/人·年）');
  assert.ok(C.QUICK.goods.options.find((o) => o[1] === 0.5)[0].includes('6359 元/人·年'));
  assert.ok(C.QUICK.goods.options.find((o) => o[1] === 2.5)[0].includes('31795 元/人·年'));
});

test('个人足迹：高消费与低碳情形', () => {
  const high = C.personalFootprint({ area: 'urban', householdSize: 2, food: { mode: 'quick', answers: { meat: 1.8, animal: 1.8, plant: 1.2 } }, housing: { electricity_kWh: 6000 }, transport: { car_km: 20000, car_type: 'gasoline', car_l_per100km: 10, air_pkm: 10000 } }, {});
  const low = C.personalFootprint({ area: 'urban', householdSize: 2, food: { mode: 'quick', answers: { meat: 0, animal: 0.4, plant: 0.8 } }, housing: { electricity_kWh: 1500 }, transport: { bus_pkm: 3000 } }, {});
  assert.ok(high.total_gha > low.total_gha);
  assert.ok(high.co2.transport_tCO2 > low.co2.transport_tCO2);
  assert.ok(high.by_module.food.gha > low.by_module.food.gha);
  const detailed = C.personalFootprint({ area: 'urban', householdSize: 2, food: { mode: 'detailed', amounts: { grain: 100, meat: 20 } } }, {});
  assert.ok(detailed.by_module.food.items.length > 0);
  assert.ok(detailed.missing.length >= 0);
});

test('算例：三明 2020 原文复现与逐步修正', () => {
  const s = K.reproduce('sanming2020').steps;
  assert.strictEqual(s[0].ef_per_capita, 2.534);
  assert.strictEqual(K.SANMING.paperNcv.fueloil, 50.2);
  assert.strictEqual(K.SANMING.bio.find(item => item.product === 'poultry').amount, 34514410);
  assert.strictEqual(s[0].deficit, 1.2905);
  assert.ok(s[5].why.includes('若将'));
  assert.strictEqual(s[0].bc_deducted, 1.0943);
  assert.strictEqual(s[1].ef_per_capita, 2.5325, '采用表 3 所列燃料油 50.2 复算');
  assert.strictEqual(s[2].ef_per_capita, 2.9319, '统一人口');
  near(s[3].bc_deducted, 1.5557, 0.001, '补乘均衡因子');
  assert.ok(s[4].bc_deducted > s[3].bc_deducted, '园地计入应提高承载力');
  near(s[5].ef_per_capita - s[4].ef_per_capita, 0.1105, 0.001, '电力单位对照');
  assert.ok(s[6].ef_per_capita > s[5].ef_per_capita, '原煤改现行口径应提高足迹');
  assert.ok(s[7].notes.join('').indexOf('重复') >= 0, '上限情景必须提示重复计算');
});

test('算例：福建 2006—2010 表 1/2/3 复现与修正', () => {
  const fj = K.reproduce('fujian2006_2010', { year: 2010 });
  const row = fj.series[4];
  assert.deepStrictEqual([row.ef_paper_table, row.ef_paper], [5.0102, 5.0103]);
  assert.deepStrictEqual([row.bc_paper_table, row.bc_paper], [0.47695, 0.47696]);
  assert.strictEqual(row.deficit_from_unadjusted, 4.53325);
  assert.strictEqual(row.deficit_from_available, 4.59049);
  near(row.ef_fossil_fix, 3.4583, 0.0002, '单项修正');
  assert.ok(row.ef_full_fix > row.ef_fossil_fix, '完整对调修正应高于单项修正');
  const y2006 = fj.series[0];
  near(y2006.ef_fossil_fix, 3.1790, 0.0002, '2006 年单项修正');
  near(y2006.water_consumption_15_1kg, 0.1146, 0.0002);
  const steps = fj.steps;
  assert.ok(steps[5].notes.join('').indexOf('4.18') >= 0, '复合增长率');
});

test('算例：长汀 2000—2005 复现与内部矛盾', () => {
  const ct = K.reproduce('changting2000_2005', { year: 2003 });
  near(ct.steps[0].ef_per_capita, 1.320, 0.001, '2003 分项和');
  assert.strictEqual(ct.steps[0].bc_deducted, 0.688);
  const notes = ct.steps[1].notes.join(' ');
  assert.ok(notes.indexOf('1.502') >= 0 && notes.indexOf('1.467') >= 0, '2005 年分项和与合计');
  assert.ok(ct.steps[3].notes.join('').includes('正文 30.5%'));
  const late = K.reproduce('changting2000_2005', { year: 2005 });
  assert.strictEqual(late.steps[0].published_ef, 1.467);
  assert.strictEqual(late.steps[0].ef_per_capita, 1.502);
  assert.strictEqual(late.steps[0].bc_per_capita, null);
  assert.deepStrictEqual(late.steps[2], ct.steps[2]);
  assert.ok(ct.steps[2].bc_per_capita < ct.steps[0].bc_per_capita, '牧草地均衡因子改正应降低承载力');
  assert.ok(ct.steps[4].notes.join('').indexOf('49.3') >= 0 || ct.steps[4].notes.join('').indexOf('49.2') >= 0, '反推人口');
});

test('算例：三明 2023 土地底表只算承载力', () => {
  const s = K.reproduce('sanming2023_landbase');
  assert.strictEqual(s.biocapacity.per_capita, null);
  assert.ok(s.biocapacity.known_gha > 0);
  assert.ok(s.biocapacity.missing.includes("areas.fishing"));
  assert.strictEqual(s.steps.length, 0);
});

test('成品糖用甘蔗、甜菜产量与精炼系数折算，手动和旧单产不重复折算', () => {
  const kg = (1939782021.25 * 0.12 + 293624598.05 * 0.11) * 0.92 * 1000 / (26743910 + 4654093);
  const sugar = [{ product: 'sugar', amount: 1 }];
  const param = P.get('yield.fao-2024.sugar');
  near(param.value, kg, 1e-8); assert.strictEqual(param.confidence, 'medium');
  assert.ok(param.url.includes('faostat.fao.org') && param.note.includes('92%'));
  near(C.bioFootprint(sugar).gha, 2.504584 / kg, 1e-10);
  near(C.bioFootprint(sugar, { yieldSet: 'legacy-1990s' }).gha, 2.504584 / 4997, 1e-10);
  near(C.bioFootprint(sugar, { yieldOverrides: { sugar: 1000 } }).gha, 2.504584 / 1000, 1e-10);
  const p = C.personalFootprint({ food: { mode: 'detailed', amounts: { sugar: 1 } } });
  near(p.by_module.food.items.find(x => x.product === 'sugar').gha, 2.504584 / kg, 1e-10);
  assert.ok(p.params.some(x => x.id === 'yield.fao-2024.sugar'));
  for (const yieldSet of ['legacy-1990s', 'fao-2024', 'legacy-1990s']) {
    const region = C.regionalFootprint({ population: 100, bio: sugar }, { yieldSet });
    const snapshot = region.params.find(item => item.id === `yield.${yieldSet}.sugar`);
    assert.strictEqual(snapshot.value, region.bio_items[0].yield);
  }
});

test('三人家庭 1→2 倍用电仍保留历史固定基线、校准总量与直接碳项', () => {
  for (const [electricity, carbon, builtShare, total] of [[1, 0.238279, 0.09874935, 3.57], [2, 0.40811104, 0.10897723, 3.9848]]) {
    const r = C.personalFootprint({ householdSize: 3, quick: { electricity, goods: 1 } });
    assert.strictEqual(r.by_land.carbon.direct_gha, carbon);
    assert.strictEqual(r.by_land.forest.direct_gha, 0.236211);
    assert.strictEqual(r.by_land.built.direct_gha, 0.148975);
    assert.strictEqual(r.by_land.built.allocation_gha, builtShare);
    assert.strictEqual(r.total_gha, total);
    assert.strictEqual(r.traceable_coverage, 0);
  }
});

test('快速禽鱼蛋奶分别覆盖旧倍率，详细清单空值不沿用快速答案或地区参照', () => {
  const input = { area: 'rural', food: { mode: 'quick', answers: { animal: 0.4, fish: 0, eggs: 1.8 } } };
  const amounts = C.foodAmounts(input);
  for (const [id, multiplier] of Object.entries({ poultry: 0.4, fish: 0, eggs: 1.8, milk: 0.4 })) {
    assert.strictEqual(amounts[id].amount, P.value(`food.${id}.rural`) * multiplier);
    assert.strictEqual(C.personalInventory(input).foodItems.find(item => item.product === id).amount, amounts[id].amount);
  }
  input.food.mode = 'detailed';
  input.food.amounts = { fish: null, eggs: 0 };
  input.food.references = { milk: true, eggs: true };
  const detail = C.foodAmounts(input), r = C.personalFootprint(input);
  assert.strictEqual(detail.milk.amount, P.value('food.milk.national'));
  assert.strictEqual(detail.milk.source, 'national');
  assert.strictEqual(detail.eggs.amount, 0);
  assert.strictEqual(detail.fish.amount, null);
  assert.strictEqual(r.by_land.fishing.direct_gha, null);
  assert.strictEqual(r.by_module.food.gha_by_land.fishing, null);
  assert.strictEqual(r.by_module.food.gha, null);
  assert.strictEqual(C.personalFootprint({ food: { mode: 'detailed' } }).by_module.food.known_gha, null);
  assert.strictEqual(r.total_gha, null);
  assert.strictEqual(r.planets, null);
  assert.strictEqual(r.allocation.applied_gha, null);
  assert.ok(r.missing.includes('food.fish'));
});

test('食物缺项不抹去独立申报的原木与实际占地合计', () => {
  const sample = { food: { mode: 'detailed' }, timber_m3: 0.35, builtUp_m2: 120, builtUsers: 6 };
  const result = C.personalFootprint(sample);
  for (const land of ['forest', 'built']) {
    const row = result.by_land[land];
    assert.strictEqual(row.allocation_gha, 0);
    assert.strictEqual(row.total_gha, row.direct_gha);
    assert.ok(row.total_gha > 0);
  }
  assert.strictEqual(result.by_land.crop.allocation_gha, null);
  assert.strictEqual(result.total_gha, null);
  assert.strictEqual(result.planets, null);
  assert.strictEqual(result.traceable_coverage, null);
  const missingUsers = C.personalFootprint({ ...sample, timber_m3: 0, builtUsers: null });
  assert.strictEqual(missingUsers.by_land.forest.total_gha, 0);
  assert.strictEqual(missingUsers.by_land.built.total_gha, null);
});

test('纸品、道路和楼面正数缺转换系数时，保留实物小计并暂停完整指标', () => {
  const { forPersonal } = require('../src/core/pressure.js');
  for (const [id, land] of [['paper_kg', 'forest'], ['road_km', 'built'], ['housing.floor_m2', 'built']]) {
    const inputs = { householdSize: 3, quick: { electricity: 1 }, housing: { floor_m2: 0 }, road_km: 0, paper_kg: 0 };
    const target = id === 'housing.floor_m2' ? inputs.housing : inputs, key = id.split('.').at(-1);
    for (const materials of [{}, { timber_m3: 0.35, builtUp_m2: 120, builtUsers: 6 }]) {
      target[key] = 0;
      const zero = C.personalFootprint({ ...inputs, ...materials });
      assert.ok(zero.total_gha > 0);
      assert.strictEqual(zero.unsupported.find(item => item.id === id).gha, 0);
      target[key] = 1;
      const r = C.personalFootprint({ ...inputs, ...materials });
      assert.ok(r.missing.some(note => note.includes(id)));
      assert.strictEqual(r.direct.gha_by_land[land], null, id);
      assert.strictEqual(r.by_land[land].direct_gha, null);
      assert.strictEqual(r.by_land[land].total_gha, null);
      assert.strictEqual(r.direct.gha, null);
      assert.strictEqual(r.total_gha, null);
      assert.strictEqual(r.planets, null);
      assert.strictEqual(r.overshoot_day_of_year, null);
      assert.strictEqual(forPersonal(r).pressure_ratio, null);
      assert.strictEqual(r.traceable_coverage, null);
      assert.deepStrictEqual(r.by_module[land], zero.by_module[land]);
      assert.strictEqual(r.direct.physical_gha, zero.direct.physical_gha);
    }
  }
});

test('申报地类单列旧估计，原木和实际占地分别改变直接项，不转移分摊', () => {
  const run = patch => C.personalFootprint({ householdSize: 3, quick: { electricity: 1 }, ...patch });
  const old = run({}), wood = run({ timber_m3: 0.35 }), built = run({ builtUp_m2: 120, builtUsers: 6 });
  for (const [r, land, expected] of [[wood, 'forest', 0.22560807], [built, 'built', 0.00661805]]) {
    assert.strictEqual(r.by_land[land].direct_gha, expected);
    assert.strictEqual(r.by_land[land].allocation_gha, 0);
    assert.strictEqual(r.by_module[land].excluded.baseline_gha, old.by_land[land].direct_gha);
    near(r.by_module[land].excluded.allocation_gha, old.by_land[land].allocation_gha, 1e-8);
    for (const key of C.LANDS.filter(key => key !== land)) assert.strictEqual(r.by_land[key].total_gha, old.by_land[key].total_gha);
    near(r.total_gha, old.total_gha - old.by_land[land].total_gha + expected, 0.0001);
    near(r.traceable_coverage, expected / r.total_gha, 0.0001);
  }
  assert.strictEqual(run({ timber_m3: 0 }).by_land.forest.total_gha, 0);
  assert.strictEqual(run({ builtUp_m2: 0 }).by_land.built.total_gha, 0);
  for (const builtUsers of [null, 0, 1.5]) {
    const result = run({ builtUp_m2: 2, builtUsers });
    assert.strictEqual(result.by_land.built.direct_gha, null);
    assert.strictEqual(result.total_gha, null);
  }
  assert.ok(run({ paper_kg: 1 }).missing.some(id => id.includes('paper_kg')));
  assert.strictEqual(run({ paper_kg: 1 }).unsupported[0].gha, null);
  assert.strictEqual(run({ paper_kg: 0 }).unsupported[0].gha, 0);
  assert.ok(!run({ paper_kg: 0 }).missing.some(id => id.includes('paper_kg')));
});

test('个人快速输入按人数补齐留空燃料，显式零和实际用量优先', () => {
  for (const householdSize of [1, 2.52, 5]) {
    const x = { householdSize, quick: { electricity: 1, goods: 1 }, housing: { naturalGas_m3: null, lpg_kg: null, coal_kg: null } };
    const a = C.personalFootprint(x);
    assert.strictEqual(a.total_gha, 3.57);
    assert.strictEqual(a.by_module.housing.assumed_fuels.length, 3);
    const z = C.personalFootprint({ ...x, housing: { naturalGas_m3: 0, lpg_kg: 0, coal_kg: 0 } });
    assert.deepStrictEqual(z.by_module.housing.assumed_fuels, []);
    near(z.by_module.housing.co2_t, 997 * 0.5306 / 1000, 0.00005);
    assert.ok(z.total_gha < a.total_gha);
  }
});

test('区域留空与明确零分开处理，面积缺项时所有情景不报总承载力和赤字', () => {
  const zero = { crop: 0, grazing: 0, forest: 0, built: 0, fishing: 0 };
  const calc = areas => C.regionalSensitivity({ population: 100, builtUp_ha: 0, energy: { electricity_kWh: 0, boundary: "terminal" }, areas });
  for (const areas of [{}, { crop: 10 }, { ...zero, fishing: null }, { ...zero, orchard: null }, { ...zero, crop: null, orchard: 10 }]) {
    const { base, rows } = calc(areas);
    assert.strictEqual(base.bc.gha, null);
    assert.strictEqual(base.deficit_per_capita, null);
    assert.ok(base.coverage.missing.some(k => k.startsWith("areas.")));
    assert.ok(rows.every(r => r.bc_per_capita === null && r.bc_deducted === null && r.deficit === null));
  }
  assert.strictEqual(calc({}).base.bc.known_gha, null);
  assert.strictEqual(calc({ crop: 10 }).base.bc.gha_by_land.forest, null);
  assert.strictEqual(calc(zero).base.bc.gha, 0);
  assert.strictEqual(calc({ crop: 10 }).base.bc.known_gha, calc({ ...zero, orchard: 10 }).base.bc.gha);
});

test('三明统计年鉴禽蛋对照保留项目转录，规上工业能源单列', () => {
  const comparison = K.reproduce("sanming2020").comparison;
  near(comparison.original_bio, 0.79221982, 1e-7);
  near(comparison.adjusted_bio, 0.71378883, 1e-7);
  assert.strictEqual(K.SANMING.bio.find(x => x.product === "eggs").amount, 70093910);
  assert.strictEqual(comparison.industrial_kWh, 10445390000);
});

test('个人实际用电与快速问卷的燃料估算一致，混合用量逐项处理', () => {
  const housing = { electricity_kWh: 1994, naturalGas_m3: 0, lpg_kg: 50, coal_kg: null };
  const actual = C.personalFootprint({ householdSize: 2, housing });
  const quick = C.personalFootprint({ householdSize: 2, housing, quick: { goods: 1 } });
  assert.deepStrictEqual(actual.by_module.housing, quick.by_module.housing);
  assert.deepStrictEqual(actual.by_module.housing.assumed_fuels, [P.fuel('rawcoal').name]);
  const fuels = actual.by_module.housing.detail.byFuel;
  assert.deepStrictEqual(fuels.map(f => [f.fuelId, f.amount]), [['lpg', 0.05], ['rawcoal', 0.062]]);
  for (const coal_kg of [-1, NaN, Infinity, '0']) {
    assert.throws(() => C.personalFootprint({ housing: { ...housing, coal_kg }, quick: {} }), /coal_kg/);
  }
});

test('区域食糖调入调出保留估算依据，手动单产快照不污染默认参数', () => {
  const sugar = [{ product: 'sugar', amount: 10 }];
  const input = { population: 100, bioImports: sugar, bioExports: sugar };
  const regional = opts => C.regionalFootprint(input, opts);
  const estimate = P.get('yield.fao-2024.sugar');
  assert.strictEqual(regional().warnings.filter(w => w === estimate.note).length, 1);
  const manual = regional({ yieldOverrides: { sugar: 1000 } });
  const snapshot = manual.params.filter(p => p.id.endsWith('.sugar'));
  assert.deepStrictEqual(snapshot.map(p => p.value), [1000]);
  assert.match(snapshot[0].source, /手动|用户/);
  assert.ok(!manual.warnings.includes(estimate.note));
  assert.ok(regional().params.some(p => p.id === estimate.id && p.value === estimate.value));
  const legacy = regional({ yieldSet: 'legacy-1990s' });
  assert.ok(legacy.params.some(p => p.id === 'yield.legacy-1990s.sugar' && p.value === 4997));
  const incomplete = C.regionalFootprint({ ...input, bioImports: [{ product: 'sugar', amount: null }] });
  assert.strictEqual(incomplete.ef_consumption, null);
  assert.ok(incomplete.coverage.missing.some(m => m.includes('bioImports') && m.includes('sugar')));
});

test('土地齐全时可单列承载力，需求缺项时所有情景暂停赤字，补零后恢复', () => {
  const input = { population: 100, areas: { ...K.SANMING2023.areas, fishing: 0 }, builtUp_ha: 0,
    bio: [{ product: 'grain', amount: 0 }], energy: { boundary: 'terminal', electricity_kWh: 0 } };
  for (const partial of [{ energy: { boundary: 'terminal' } }, { energy: { boundary: 'primary' } },
    { bio: [] }, { bio: [{ product: 'grain', amount: null }] }, { builtUp_ha: null }]) {
    const { base, rows } = C.regionalSensitivity({ ...input, ...partial });
    assert.ok(base.bc.gha > 0 && base.coverage.missing.length > 0);
    assert.strictEqual(base.deficit_per_capita, null);
    assert.strictEqual(base.deficit_per_capita_deducted, null);
    assert.ok(rows.every(r => r.bc_deducted > 0 && r.deficit === null));
  }
  const full = C.regionalSensitivity(input);
  assert.deepStrictEqual(full.base.coverage.missing, []);
  assert.ok(full.rows.every(r => r.deficit === -r.bc_deducted));
});

test('长汀的年份输入和缓存保持一致，分项说明随年份更新', () => {
  const id = 'changting2000_2005';
  for (const [i, year] of K.CHANGTING.years.entries()) {
    const { steps } = K.reproduce(id, { year: String(year) });
    assert.deepStrictEqual(steps, K.reproduce(id, { year }).steps);
    assert.strictEqual(steps[0].published_ef, K.CHANGTING.ef.total[i]);
    assert.strictEqual(steps[0].bc_deducted, K.CHANGTING.bc[i]);
    assert.ok(steps[0].notes.join('').includes(String(K.CHANGTING.bc[i])));
    assert.strictEqual(steps[0].bc_by_land === null, year !== 2003);
  }
});
