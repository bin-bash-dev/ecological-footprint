'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/params.js');
const C = require('../src/calc.js');
const Classroom = require('../src/classroom.js');
const Observation = require('../src/core/observation.js');
const Regional = require('../src/core/regional.js');
const Scale = require('../src/core/scale.js');
const Store = require('../src/store.js');
const Center = require('../src/result_center.js');
const Export = require('../src/export_service.js');
const { restorePersonal, personalInput } = require('../src/pages/personal_page.js');
const observed = (values, date = '2024-02-29', extra = {}) => Observation.calculate('personal', { date, source: '电表和餐食记录', values, ...extra });
const close = (a, b) => assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-12, `${a} != ${b}`);

test('实测日只接受真实 ISO 日期和非负有限活动量，缺项和零分开', () => {
  const zero = { 'housing.electricity_kWh': 0 };
  for (const date of [null, '', '2023-02-29', '2024-04-31', '2024-2-9', '0000-01-01', '2024-03-01T00:00Z']) assert.throws(() => observed(zero, date), /日期/);
  assert.throws(() => Observation.calculate('personal', { values: zero }), /日期/);
  assert.throws(() => observed({}), /至少/);
  assert.throws(() => observed(zero, undefined, { source: ' ' }), /来源/);
  assert.throws(() => observed(zero, undefined, { days: 365 }), /期间/);
  assert.throws(() => observed(zero, undefined, { units: { 'housing.electricity_kWh': 'MWh' } }), /单位/);
  assert.equal(observed({ 'transport.car_km': 5 }).result.known_gha, null);
  for (const value of [-1, true, '1', Infinity, NaN]) assert.throws(() => observed({ 'food.meat': value }));
  const { result } = observed(zero);
  assert.equal(result.known_gha, 0); assert.equal(result.energy.total_gha, null);
  assert.equal(result.activity.by_land.crop.known_gha, null); assert.equal(result.activity.by_land.carbon.known_gha, 0);
  assert.ok(result.activity.missing.includes('housing.naturalGas_m3'));
});

test('当日实物直接复用课堂、个人的同量换算，原始单位和来源随项保留', () => {
  const values = { 'food.grain': 0.32, 'housing.electricity_kWh': 3, 'transport.car_km': 18, 'transport.car_l_per100km': 7.5, 'transport.bus_pkm': 4 };
  const { input, result } = observed(values);
  const row = id => result.activity.records.find(r => r.id === id);
  const grain = 0.32 / P.yieldOf('fao-2024', 'grain').value * P.eqf('nfa-2026-derived', 'crop');
  const electricity = row('housing.electricity_kWh');
  const K = 12 / 44 * (1 - P.CARBON.oceanAccount.value) * P.eqf('nfa-2026-derived', 'forest') / P.CARBON.S.value;
  close(row('food.grain').gha, grain); close(electricity.gha, 3 * 0.5306 / 1000 * K);
  const equivalent = Classroom.toPersonalInput({ commute: 'gasoline', distanceKm: 9, occupants: 1, schoolDays: 1, longMode: 'bus', longTrips: 1, longRoundTripKm: 4,
    householdSize: 1, monthlyKWh: 3 / 12, monthlyGasM3: 0, annualCoalKg: 0, annualLpgKg: 0 });
  const inventory = C.personalInventory(equivalent);
  close(result.known_gha, grain + inventory.housingPerCapita + inventory.transportFp.gha);
  assert.equal(input.units['food.grain'], 'kg'); assert.equal(input.units['transport.car_km'], 'km');
  assert.equal(input.units['transport.car_l_per100km'], 'L/100km'); assert.equal(input.days, 1);
  assert.ok(result.activity.records.every(item => item.period === 'observed' && item.date === input.date && item.source === input.source && item.unit === input.units[item.id]));
  assert.equal(result.fixed_gha, null); assert.equal(result.bc, null); assert.equal(result.total_gha, null);
  assert.equal(result.presentation.unit, 'gha/人'); assert.match(result.notes.join(''), /年生产力/);
});

test('两天活动各自计算，原年度问卷和年平均日保持不变，跨周期比较阻断', () => {
  const annual = C.personalFootprint({}), first = observed({ 'transport.bus_pkm': 8 }), second = observed({ 'transport.bus_pkm': 16 }, '2024-03-01');
  close(second.result.known_gha, 2 * first.result.known_gha);
  for (const period of ['year', 'day', 'observed']) assert.deepEqual(Scale.present(first.result, period), first.result);
  assert.throws(() => Scale.present(annual, 'observed'), /独立/);
  close(Scale.present(Scale.present(annual, 'day'), 'day').display.total_gha, annual.total_gha / 365);
  const comparison = Regional.crossScaleComparison({ personal: first });
  assert.equal(comparison.status, 'blocked'); assert.deepEqual(comparison.differences, []);
});

test('城市实测日不从年值补能源、占地、人口或 GDP，人口只除一次', () => {
  const input = { date: '2024-03-01', source: '生产日报', values: { 'bio.grain': 100 }, economic: { gdpValue_亿元: 365 }, builtUp_ha: 100, energy: { electricity_kWh: 365 } };
  const city = options => Observation.calculate('regional', { ...input, ...options }).result;
  const first = city();
  assert.equal(first.known_per_capita, null); assert.equal(first.energy.known_gha, null); assert.equal(first.energy.total_gha, null);
  for (const key of ['economic', 'pressure', 'bc', 'fixed_gha', 'total_gha']) assert.equal(first[key], null);
  assert.ok(first.activity.missing.includes('energy.electricity_kWh')); assert.match(first.notes.join(''), /年度 GDP/);
  assert.throws(() => city({ population: 0 }), /人口/);
  const second = city({ population: 50, values: { ...input.values, 'energy.electricity_kWh': 600 } });
  close(second.known_per_capita, second.known_gha / 50);
  close(second.known_gha - first.known_gha, 600 * observed({ 'housing.electricity_kWh': 1 }).result.known_gha);
});

test('旧 v1 年度存档不移义，重开与导出复用最后有效实测快照', () => {
  const storage = Store.memoryStorage(), personal = { householdSize: 4, answers: { meat: 1.8 } };
  storage.setItem(Store.DEFAULT_KEY, JSON.stringify({ schema: 1, prefs: { period: 'day' }, personal }));
  const store = Store.createStore({ storage, debounceMs: 0 }), old = store.load();
  const annual = C.personalFootprint(personalInput(restorePersonal(old.personal)));
  const valid = observed({ 'food.meat': 0.1 }), center = Center.createResultCenter();
  center.publish('personal', valid.result, valid.input);
  const records = { [valid.input.date]: valid.input };
  store.save('observations', { personal: { selected: valid.input.date, records } });
  assert.throws(() => observed({ 'food.meat': 1 }, '2023-02-29'));
  const reopened = Store.createStore({ storage }).load();
  assert.deepEqual(reopened.personal, old.personal); assert.deepEqual(reopened.prefs, old.prefs);
  assert.equal(C.personalFootprint(personalInput(restorePersonal(reopened.personal))).total_gha, annual.total_gha);
  const history = reopened.observations.personal;
  const restored = Observation.calculate('personal', history.records[history.selected]);
  assert.deepEqual(restored, valid);
  const payload = Export.buildPayload(center.target('personal'), 'test');
  assert.deepEqual(payload.input, valid.input); assert.deepEqual(payload.result, valid.result);
});
