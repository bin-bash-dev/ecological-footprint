'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Transition = require('../src/core/transition.js');
const Regional = require('../src/core/regional.js');
const Contributions = require('../src/core/contributions.js');
const Personal = require('../src/core/personal.js');
const Classroom = require('../src/classroom.js');
const Store = require('../src/store.js');

function transitionPlan(investment, savings, otherBenefits) {
  return { entity: '甲厂', region: '甲地', industry: '制造业', currency: '元', priceBasis: '2025 年不变价', startYear: 2026, endYear: 2027, investment,
    annual: [2026, 2027].map(year => ({ year, savings, otherBenefits, operatingCostChange: 2, transitionCost: 1 })),
    employment: { low: 10, high: 12, basis: '期末在岗人数', source: '合成名册' },
    income: { low: 30000, high: 30100, basis: '居民年人均可支配收入（元）', source: '合成调查' } };
}

test('转型现金流：浮点累计不把恰好回本误判为未回本', () => {
  const result = Transition.evaluate({ baseline: transitionPlan(80, 0, 5), candidate: transitionPlan(110.4, 12.2, 8) });
  assert.deepEqual(result.cashFlows.map(row => row.cumulative), [-30.400000000000006, -15.200000000000006, 0]);
  assert.equal(result.paybackStatus, 'recovered');
  assert.equal(result.paybackYears, 2);
});

const city = () => ({ name: '测试市', year: 2023, population: 200000, bio: [{ product: 'grain', amount: 1000 }], energy: { boundary: 'terminal', electricity_kWh: 5e8, gridFactor: 0.5306, fuels: { rawcoal: 1e5 } }, builtUp_ha: 3000, areas: { crop: 20000, orchard: 1000, forest: 50000, grazing: 500, fishing: 800, built: 3000 } });
const cityOpts = { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', requireLandClasses: true };

test('区域核算：严格缺地类在人均和地类总量中保持 null，显式零仍为 0', () => {
  const partial = Regional.regionalSensitivity(city(), cityOpts).base;
  for (const land of ['forest', 'grazing', 'fishing']) {
    assert.equal(partial.ef_production.percapita_by_land[land], null);
    assert.equal(partial.ef_production.gha_by_land[land], null);
  }
  const zeros = { ...city(), bio: [...city().bio, { product: 'timber', amount: 0 }, { product: 'milk', amount: 0 }, { product: 'fish', amount: 0 }] };
  assert.equal(Regional.regionalSensitivity(zeros, cityOpts).base.ef_production.percapita_by_land.forest, 0);
});

function fullPersonal() {
  return { householdSize: 3, goodsLevel: 1, timber_m3: 0.35, builtUp_m2: 120, builtUsers: 6, electricityMode: 'actual',
    food: { mode: 'detailed', amounts: { grain: 90, oil: 6, vegetables: 90, fruit: 50, sugar: 1, eggs: 7, meat: 10, poultry: 8, milk: 20, fish: 9 } },
    housing: { electricity_kWh: 2300, naturalGas_m3: 150, lpg_kg: 8, coal_kg: 10 },
    transport: { car_km: 1200, car_type: 'gasoline', car_l_per100km: 7.5, bus_pkm: 300, rail_pkm: 50, hsr_pkm: 700, air_pkm: 1000 } };
}

test('个人研究版：纯电里程 0 与充电量冲突阻断完整结果', () => {
  const input = fullPersonal(); input.transport.car_type = 'ev'; input.transport.car_km = 0; input.transport.ev_kWh = 100;
  const result = Personal.personalFootprint(input), activity = Contributions.personalContributions(input).activity;
  assert.equal(result.total_gha, null); assert.equal(result.planets, null); assert.equal(result.traceable_coverage, null);
  assert.ok(result.missing.includes('transport.car_km'));
  assert.deepEqual(activity.missing, ['transport.car_km']); assert.notEqual(activity.known_gha, null);
});

test('课堂：通勤和长途公交分别归因且合计守恒', () => {
  const result = Classroom.calculate({ commute: 'bus', distanceKm: 3, schoolDays: 200, longMode: 'bus', longTrips: 1, longRoundTripKm: 800 });
  const carbon = result.six.lands.find(land => land.id === 'carbon');
  const commute = carbon.answers.find(answer => answer.field === 'commute'), longTrip = carbon.answers.find(answer => answer.field === 'longTrips');
  assert.equal(commute.gha, 0.0164); assert.equal(longTrip.gha, 0.0109); assert.equal(commute.gha + longTrip.gha, 0.0273);
});

test('课堂：家庭燃料公式包含 kg→t 与 GJ→TJ 两次换算', () => {
  const item = Classroom.calculate({}).six.lands.find(land => land.id === 'carbon').items.find(item => item.id === 'housing.coal_kg');
  assert.ok(item.formula.includes('÷ 1000 × 低位热值 ÷ 1000 × 含碳量'));
});

test('个人清单：未确认人数时明确填零的四项家庭能源仍为 known/0', () => {
  const input = fullPersonal(); input.householdSize = 2.52; input.householdConfirmed = false; input.housing = { electricity_kWh: 0, naturalGas_m3: 0, lpg_kg: 0, coal_kg: 0 };
  const activity = Contributions.personalContributions(input).activity;
  for (const id of ['housing.electricity_kWh', 'housing.naturalGas_m3', 'housing.lpg_kg', 'housing.coal_kg']) {
    const row = activity.records.find(record => record.id === id); assert.equal(row.status, 'known'); assert.equal(row.gha, 0);
  }
});

test('存档恢复：数字默认值允许已保存的显式 null 覆盖', () => {
  assert.equal(Store.mergeKnown({ year: 2024 }, { year: null }).year, null);
});
