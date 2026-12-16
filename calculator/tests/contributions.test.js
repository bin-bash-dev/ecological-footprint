'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/params.js');
const L = require('../src/core/land.js');
const Personal = require('../src/core/personal.js');
const Regional = require('../src/core/regional.js');
const { personalContributions, regionalContributions } = require('../src/core/contributions.js');
const row = (summary, id) => summary.records.find(item => item.id === id);
const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-12, `${x} ≠ ${y}`);
const eqf = land => P.eqf('nfa-2026-derived', land);
const K = (12 / 44) * (1 - 3.4 / 10.3) * eqf('forest') / 0.73;
const builtFactor = P.yf('china-2026-derived', 'built') * eqf('crop');
function complete() {
  return { householdSize: 3, goodsLevel: 1, timber_m3: 0.35, builtUp_m2: 120, builtUsers: 6, electricityMode: 'actual',
    food: { mode: 'detailed', answers: { plant: 1, meat: 1, animal: 1 }, amounts: { grain: 90, oil: 6, vegetables: 90, fruit: 50, sugar: 1, eggs: 7, meat: 10, poultry: 8, milk: 20, fish: 9 } },
    housing: { electricity_kWh: 2300, naturalGas_m3: 150, lpg_kg: 8, coal_kg: 10 },
    transport: { car_km: 1200, car_type: 'gasoline', car_l_per100km: 7.5, bus_pkm: 300, rail_pkm: 50, hsr_pkm: 700, air_pkm: 1000 } };
}
function conserved(result) {
  assert.equal(result.status, 'known');
  assert.equal(result.known_gha, result.total_gha);
  assert.equal(result.total_gha, Object.values(result.by_land).reduce((sum, land) => sum + (land.total_gha ?? 0), 0));
  near(result.total_gha, result.records.reduce((sum, item) => sum + (item.gha ?? 0), 0));
}
test('教材名称映射到历史 ID，实际供给仅五类', () => {
  assert.deepEqual(L.LANDS.map(id => L.LAND_META[id].name), ['耕地', '林地', '草地', '渔业用地', '建设用地', '碳足迹']);
  assert.deepEqual(L.LANDS.filter(id => L.LAND_META[id].supply), L.LAND5);
  assert.ok(L.LAND_META.carbon.aliases.includes('森林碳吸收'));
  assert.ok(L.LAND_META.fishing.aliases.includes('渔场'));
});
test('详细交通与实际电量清空后暂停校准和跨尺度比较，确认零后恢复', () => {
  const { forPersonal } = require('../src/core/pressure.js');
  for (const field of ['car_km', 'bus_pkm', 'rail_pkm', 'hsr_pkm', 'air_pkm', 'electricity_kWh']) {
    const input = complete(), electric = field === 'electricity_kWh', group = electric ? 'housing' : 'transport';
    input.quick = { electricity: 1 };
    input[group][field] = null;
    const { activity, research } = personalContributions(input);
    const r = Personal.personalFootprint(input);
    assert.equal(row(activity, group + '.' + field).status, 'missing');
    assert.equal(activity.total_gha, null);
    assert.equal(research.total_gha, null);
    assert.ok(r.missing.includes(electric ? 'electricity' : group + '.' + field));
    assert.equal(r.by_module[group].gha, null);
    assert.equal(r.by_land.carbon.direct_gha, null);
    assert.equal(r.direct.gha, null);
    assert.equal(r.allocation.applied_gha, null);
    assert.equal(r.co2.mixed_total, null);
    assert.equal(r.total_gha, null);
    assert.equal(r.planets, null);
    assert.equal(forPersonal(r).status, 'missing-demand');
    input[group][field] = 0;
    const zero = Personal.personalFootprint(input);
    assert.equal(row(personalContributions(input).activity, group + '.' + field).gha, 0);
    assert.ok(zero.total_gha > 0);
    assert.equal(r.by_module[group].known_gha, zero.by_module[group].gha);
    assert.equal(r.direct.known_gha, zero.direct.gha);
    assert.ok(zero.allocation.applied_gha > 0);
  }
  const quick = { food: { mode: 'quick' }, quick: { electricity: 1 }, transport: { car_km: null, bus_pkm: null } };
  assert.equal(Personal.personalFootprint(quick).total_gha, 3.57);
  assert.equal(Personal.personalFootprint({ ...quick, electricityMode: 'actual', housing: { electricity_kWh: null } }).total_gha, null);
  const omitted = complete(); delete omitted.transport.car_km;
  assert.ok(Personal.personalFootprint(omitted).total_gha > 0);
  // 同一用例随区域模块集成后，再检查实际跨尺度列。
  if (Regional.crossScaleComparison) {
    const country = require('../src/core/national.js').nationalAccount({ country: 'china', year: 2023 });
    const city = { result: Regional.regionalFootprint({ population: 3 }) };
    for (const carKm of [null, 0]) {
      const input = complete(); input.transport.car_km = carKm; input.scalableShare = 0.27;
      const result = Personal.personalFootprint(input); result.pressure = forPersonal(result);
      const person = Regional.crossScaleComparison({ personal: { input, result, options: result.options }, city, country }).columns.person;
      assert.equal(person.status, carKm === null ? 'partial' : 'complete');
      assert.equal(person.per_capita, carKm === null ? null : result.total_gha);
      assert.equal(person.snapshot.options.scalableShare, 0.27);
    }
  }
});

test('跨尺度读取个人快照可按已解析选项 JSON 往返复算', () => {
  for (const [share, overrides] of [[undefined, {}], [0.27, { eqfSet: 'legacy-1999', yieldSet: 'legacy-1990s', oceanMode: 'anthro', gridFactor: 0.42, eqfScale: 1.1, S: 0.9 }]]) {
    const input = complete();
    if (share !== undefined) input.scalableShare = share;
    const result = Personal.personalFootprint(input, overrides);
    const snapshot = JSON.parse(JSON.stringify({ input, result }));
    const options = snapshot.result.options;
    assert.equal(options.eqfSet, overrides.eqfSet ?? 'nfa-2026-derived');
    assert.equal(options.yieldSet, overrides.yieldSet ?? 'fao-2024');
    assert.equal(options.oceanMode, overrides.oceanMode ?? 'account');
    assert.equal(options.gridFactor, overrides.gridFactor ?? P.ELECTRICITY.national.value);
    assert.equal(options.scalableShare, input.scalableShare ?? P.SERVICE.scalableShare.value);
    const replay = Personal.personalFootprint(snapshot.input, options);
    assert.deepEqual(replay.by_land, result.by_land);
    assert.equal(replay.total_gha, result.total_gha);
  }
});

test('完整个人清单按来源独立复算六类，研究估计剔除同类重叠', () => {
  const input = complete(), result = personalContributions(input);
  const { activity, research, traceable_coverage } = result;
  const fuel = (id, amount) => amount * P.value(`fuel.${id}.ncv`) / 1000 * P.value(`fuel.${id}.cc`) * P.value(`fuel.${id}.ox`) * 44 / 12;
  const household = (2300 * 0.5306 / 1000 + fuel('naturalgas', 0.15) + fuel('lpg', 0.008) + fuel('rawcoal', 0.01)) / 3;
  const travel = fuel('gasoline', 1200 * 7.5 / 100 * 0.775 / 1000) + (300 * 42.47 + 750 * 30.48 + 1000 * 95.3) / 1e6;
  const expected = { crop: (90 / 4205.8 + 6 / 747.7 + 90 / 19822.6 + 50 / 13937.1 + 1 / P.value('yield.fao-2024.sugar') + 7 / 400) * eqf('crop'),
    forest: 0.35 / 1.99 * eqf('forest'), grazing: (10 / 107 + 8 / 764 + 20 / 502) * eqf('grazing'),
    fishing: 9 / 29 * eqf('fishing'), built: 120 / 6 / 10000 * builtFactor, carbon: (household + travel) * K };
  for (const land of L.LANDS) near(activity.by_land[land].total_gha, expected[land]);
  conserved(activity); conserved(research);
  assert.equal(L.round(research.total_gha), Personal.personalFootprint(input).total_gha);
  near(traceable_coverage, activity.total_gha / research.total_gha);
  near(Personal.personalFootprint(input).traceable_coverage, traceable_coverage);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  assert.equal(research.records.filter(r => r.kind === 'baseline').length, 0);
  assert.equal(research.records.filter(r => r.kind === 'allocation').length, 4);
  for (const land of ['forest', 'built']) near(research.by_land[land].total_gha, expected[land]);
  for (const item of activity.records) {
    assert.ok(item.unit && item.question && item.period === 'year' && item.formula && item.method === 'measured');
    assert.ok(item.factors.length && item.factors.every(f => f.source && Object.hasOwn(f, 'dataYear')));
  }
  for (const key of ['meat', 'eggs', 'poultry', 'milk']) assert.equal(row(activity, 'food.' + key).feedMethod, 'legacy-unsplit');
  assert.equal(row(activity, 'timber_m3').factors[0].dataYear, 1993);
  assert.equal(row(activity, 'builtUp_m2').denominator, 6);
});
test('逐项删除、填零和声明不适用，留空不使用旧答案，不用小计反推分摊', () => {
  const base = personalContributions(complete()).activity;
  for (const item of base.records) {
    const input = complete();
    const [group, field] = item.id.split('.');
    const parent = group === 'food' ? input.food.amounts : field ? input[group] : input;
    const key = field || group;
    delete parent[key];
    const { activity, research } = personalContributions(input);
    assert.equal(activity.total_gha, null, item.id);
    assert.equal(activity.by_land[item.land].total_gha, null);
    near(activity.known_gha, base.total_gha - item.gha);
    assert.deepEqual(activity.missing, [item.id]);
    assert.equal(row(activity, item.id).gha, null);
    if (field) assert.equal(row(research, 'allocation.crop').gha, null);
    parent[key] = 0;
    const zero = personalContributions(input).activity;
    assert.equal(row(zero, item.id).gha, 0);
    conserved(zero);
    parent[key] = 'not_applicable';
    const na = personalContributions(input).activity;
    assert.equal(row(na, item.id).gha, null);
    assert.equal(row(na, item.id).status, 'not_applicable');
    assert.equal(na.coverage, 1);
  }
  assert.equal(personalContributions().activity.known_gha, null);
});
test('缺系数、共享分母或消费倍率时保留待补；档位、基线与分摊不计作实测覆盖', () => {
  const input = complete();
  const total = personalContributions(input).activity.total_gha;
  for (const id of ['paper_kg', 'housing.floor_m2', 'road_km']) {
    const sample = complete();
    const target = id === 'housing.floor_m2' ? sample.housing : sample;
    const key = id.split('.').at(-1);
    target[key] = 0;
    const { activity: zero, research: zeroResearch } = personalContributions(sample);
    assert.ok(zeroResearch.total_gha > 0);
    assert.equal(row(zero, id).status, 'known');
    assert.equal(row(zero, id).gha, 0);
    assert.deepEqual(zero.missing, []);
    assert.equal(zero.total_gha, total);
    target[key] = 1;
    const { activity: positive, research, traceable_coverage } = personalContributions(sample);
    assert.equal(row(positive, id).status, 'missing');
    assert.equal(row(positive, id).gha, null);
    assert.deepEqual(positive.missing, [id]);
    assert.equal(positive.total_gha, null);
    const land = row(positive, id).land;
    assert.equal(positive.known_gha, total);
    assert.equal(positive.by_land[land].known_gha, zero.by_land[land].known_gha);
    assert.equal(research.by_land[land].total_gha, null);
    assert.equal(research.total_gha, null);
    assert.equal(research.known_gha, zeroResearch.total_gha);
    assert.equal(traceable_coverage, null);
  }
  input.builtUsers = null; input.householdSize = 0;
  const { activity } = personalContributions(input);
  for (const id of ['builtUp_m2', 'housing.electricity_kWh']) {
    assert.ok(activity.missing.includes(id));
    assert.equal(row(activity, id).gha, null);
  }
  const quick = complete();
  quick.food.mode = 'quick'; quick.food.answers.fish = 2; quick.electricityMode = 'quick'; quick.quick = { electricity: 1 };
  const result = personalContributions(quick);
  const fish = row(result.activity, 'food.fish');
  assert.equal(fish.method, 'band'); assert.equal(fish.amount, 2 * P.value('food.fish.national'));
  const variable = result.activity.by_land.carbon.total_gha - row(result.activity, 'housing.electricity_kWh').gha;
  near(result.traceable_coverage, (variable + result.activity.by_land.built.total_gha + result.activity.by_land.forest.total_gha) / result.research.total_gha);
  delete quick.goodsLevel;
  assert.equal(personalContributions(quick).research.total_gha, null);
  input.quick = { electricity: 1 }; input.householdSize = 3; input.housing.electricity_kWh = null;
  input.transport = { ...input.transport, car_type: 'ev', car_km: 0, ev_kWh: 100 };
  const conflict = personalContributions(input).activity;
  assert.equal(row(conflict, 'housing.electricity_kWh').status, 'missing');
  assert.equal(row(conflict, 'transport.car_km').status, 'missing');
  input.transport.car_km = null;
  assert.equal(row(personalContributions(input).activity, 'transport.car_km').status, 'missing');
  input.transport.car_km = 500;
  near(row(personalContributions(input).activity, 'transport.car_km').gha, 100 * 0.5306 / 1000 * K);
});
function city() {
  return { population: 300, year: 2023, builtUp_ha: 300, areas: { crop: 10, forest: 11, grazing: 12, fishing: 13, built: 14 },
    bio: ['grain', 'timber', 'milk', 'fish'].map(product => ({ product, amount: 80 })),
    energy: { boundary: 'terminal', electricity_kWh: 550, fuels: { rawcoal: 0.2 } },
    bioImports: [{ product: 'fish', amount: 20 }], bioExports: [{ product: 'fish', amount: 10 }] };
}
test('区域生产六类、消费调入调出和供给五类可分别反算，覆盖零、缺失和手动参数', () => {
  const input = city(), opts = { yieldOverrides: { grain: 3000 }, eqfScale: 1.02 };
  const result = regionalContributions(input, opts), { production, consumption, supply } = result;
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
  conserved(production); conserved(consumption); conserved(supply);
  near(production.total_gha, Regional.regionalFootprint(input, opts)._raw.efTotal);
  near(consumption.total_gha - production.total_gha, 10 / 29 * eqf('fishing') * 1.02);
  near(supply.total_gha, Regional.regionalFootprint(input, opts)._raw.bcTotal);
  assert.equal(supply.by_land.carbon.status, 'not_applicable');
  assert.equal(supply.by_land.carbon.total_gha, null);
  assert.equal(supply.records.length, 5);
  assert.equal(production.records[0].factors[0].source, '用户输入');
  input.bio.pop(); input.areas.built = null; input.energy.electricity_kWh = null;
  const partial = regionalContributions(input);
  assert.equal(partial.production.by_land.fishing.total_gha, null);
  assert.equal(partial.production.by_land.carbon.total_gha, null);
  assert.ok(partial.production.by_land.carbon.known_gha > 0);
  assert.equal(partial.supply.total_gha, null);
  assert.equal(partial.consumption.total_gha, null);
  input.bio.push({ product: 'fish', amount: 0 }); input.areas.built = 0; input.energy.electricity_kWh = 0;
  conserved(regionalContributions(input).production);
  assert.equal(regionalContributions(input).supply.by_land.built.total_gha, 0);
});

test('详细清单全国参照、家庭人数默认值与本人实测覆盖分列', () => {
  const input = complete();
  input.area = 'urban'; input.food.amounts.fish = null; input.food.references = { fish: true };
  const r = personalContributions(input), fish = row(r.activity, 'food.fish');
  assert.equal(fish.amount, P.value('food.fish.national'));
  assert.equal(fish.method, 'national');
  assert.equal(fish.factors[0].id, 'food.fish.national');
  near(r.traceable_coverage, (r.activity.total_gha - fish.gha) / r.research.total_gha);
  near(Personal.personalFootprint(input).traceable_coverage, r.traceable_coverage);
  input.householdConfirmed = false;
  assert.equal(row(personalContributions(input).activity, 'housing.electricity_kWh').gha, null);
  assert.ok(Personal.personalFootprint(input).traceable_coverage < r.traceable_coverage);
});
