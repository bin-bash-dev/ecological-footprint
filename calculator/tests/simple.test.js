'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Simple = require('../src/core/simple.js');
const Classroom = require('../src/classroom.js');
const National = require('../src/core/national.js');
const Lands = require('../src/core/land.js');
const Params = require('../src/params.js');

test('简略个人只接收五类食物、出行方式和家庭用电，其余固定为城镇默认', () => {
  const result = Simple.personal({ area: 'rural', grain: 1.2, poultry: 3, milk: 0, distanceKm: 99, schoolDays: 1, occupants: 9, householdSize: 8, homeNights: 1, monthlyGasM3: 999, commute: 'bus', monthlyKWh: 100 });
  assert.equal(result.input.area, 'urban');
  assert.equal(result.input.grain, 1.2);
  assert.equal(result.input.commute, 'bus');
  assert.equal(result.input.monthlyKWh, 100);
  for (const key of ['poultry', 'eggs', 'milk', 'oilSugar']) assert.equal(result.input[key], Classroom.DEFAULTS[key]);
  for (const key of ['distanceKm', 'schoolDays', 'occupants', 'householdSize', 'homeNights', 'monthlyGasM3']) assert.equal(result.input[key], Classroom.DEFAULTS[key]);
});

test('简略个人每条可执行建议都带直接应用值，汇总建议可一次降低足迹', () => {
  const heavy = Classroom.ELECTRICITY_LEVELS.find((level) => level.id === 'heavy');
  const result = Simple.personal({ meat: 2, fish: 1.5, commute: 'gasoline', longMode: 'air', monthlyKWh: heavy.monthlyKWh, monthlyWaterM3: 30, grain: 2 });
  const tips = Object.fromEntries(Simple.personalAdvice(result).map((tip) => [tip.id, tip]));
  assert.deepEqual(tips.meat.changes, { meat: 1 });
  assert.deepEqual(tips.fish.changes, { fish: 1 });
  assert.deepEqual(tips['commute-gas'].changes, { commute: 'bus' });
  assert.deepEqual(tips['long-air'].changes, { longMode: 'hsr' });
  assert.deepEqual(tips.power.changes, { monthlyKWh: Classroom.ELECTRICITY_LEVELS[2].monthlyKWh });
  assert.deepEqual(tips.water.changes, { monthlyWaterM3: 16 });
  assert.deepEqual(tips['food-waste'].changes, { grain: 1.5 });
  assert.deepEqual(tips.ref.changes, { meat: 1, fish: 1, commute: 'bus', longMode: 'hsr', monthlyKWh: Classroom.ELECTRICITY_LEVELS[2].monthlyKWh, monthlyWaterM3: 16, grain: 1.5 });
  const applied = Simple.personal({ ...result.input, ...tips.ref.changes });
  assert.ok(applied.total_gha < result.total_gha, '应用汇总建议后足迹应下降');
  for (const id of ['meat', 'fish', 'commute-gas', 'long-air', 'power', 'water', 'food-waste']) assert.ok(!Simple.personalAdvice(Simple.personal({ ...result.input, ...tips[id].changes })).some((tip) => tip.id === id), '单条建议应用后应消除对应提醒：' + id);
  assert.deepEqual(Simple.personalAdvice(Simple.personal({ commute: 'ev' })).find((tip) => tip.id === 'commute-ev').changes, { commute: 'walk' });
  const baseline = Simple.personal({});
  const baselineTips = Object.fromEntries(Simple.personalAdvice(baseline).map((tip) => [tip.id, tip]));
  assert.equal(baselineTips.keep.changes, null);
  assert.equal(baselineTips.ref.changes, null, '没有可调整项时汇总建议不显示应用入口');
});

test('简略个人把未询问部分显式计入估算总量，活动分项不重复', () => {
  const result = Simple.personal();
  assert.ok(result.total_gha > result.direct_gha);
  assert.ok(result.other_gha > 0);
  assert.ok(Math.abs(result.modules.reduce((sum, item) => sum + item.gha, 0) - result.total_gha) < 1e-6);
  assert.equal(result.modules.at(-1).id, 'estimated-other');
  assert.ok(result.estimates.every((text) => text.includes('估算') || text.includes('默认')));
  for (const land of Lands.LANDS) assert.ok(Number.isFinite(result.by_land[land].total_gha));
});

test('简略个人保留明确零值并仍给出其他部分估算', () => {
  const result = Simple.personal({ grain: 0, vegetables: 0, fruit: 0, meat: 0, fish: 0, monthlyKWh: 0 });
  assert.equal(result.input.grain, 0);
  assert.equal(result.input.monthlyKWh, 0);
  assert.ok(result.total_gha > 0);
  assert.ok(result.other_gha > 0);
});

test('简略区域默认六类回到国家账户，基础项与个人项均不为负', () => {
  const result = Simple.regional();
  const national = National.nationalAccount({ year: result.year }).ef_consumption;
  for (const land of Lands.LANDS) {
    assert.ok(Math.abs(result.ef.percapita_by_land[land] - national.percapita_by_land[land]) < 1e-6);
    assert.ok(result.base.percapita_by_land[land] >= 0);
    assert.ok(result.personal.percapita_by_land[land] >= 0);
    assert.ok(Math.abs(result.base.gha_by_land[land] + result.personal.gha_by_land[land] - result.ef.gha_by_land[land]) < 2);
  }
  assert.ok(Math.abs(result.ef.per_capita - national.per_capita) < 1e-6);
  for (const land of ['forest', 'built']) {
    assert.equal(result.personal.percapita_by_land[land], 0, '固定全国参照不能归入个人可调部分');
    assert.equal(result.base.percapita_by_land[land], national.percapita_by_land[land]);
  }
  assert.equal(result.presentation.period, 'year');
  assert.equal(result.scale, 'city');
  assert.equal(result.balance.deducted, true);
  assert.ok(['deficit', 'surplus'].includes(result.balance.status));
});

test('简略区域个人与城市基础均按人数放大，土地承载力不随人数虚增', () => {
  const one = Simple.regional();
  const two = Simple.regional({ residents: one.residents * 2 });
  assert.ok(Math.abs(two.ef.gha - one.ef.gha * 2) < 2);
  assert.ok(Math.abs(two.base.gha - one.base.gha * 2) < 2);
  assert.ok(Math.abs(two.personal.gha - one.personal.gha * 2) < 2);
  assert.equal(two.bc.gha, one.bc.gha);
  assert.ok(Math.abs(two.ef.per_capita - one.ef.per_capita) < 1e-6);
});

test('简略区域个人调整改变账户份额而不产生负值', () => {
  const base = Simple.regional();
  const changed = Simple.regional({ personal: { meat: 2, fish: 0, commute: 'gasoline', monthlyKWh: 400 } });
  assert.notEqual(changed.ef.per_capita, base.ef.per_capita);
  assert.deepEqual(changed.base, base.base);
  for (const land of ['forest', 'built']) assert.equal(changed.personal.gha_by_land[land], 0);
  for (const land of Lands.LANDS) {
    assert.ok(changed.ef.percapita_by_land[land] >= 0);
    assert.ok(changed.personal.percapita_by_land[land] >= 0);
  }
});

test('三明2023简略区域使用同年人口和官方水面推导并输出三组图表', () => {
  const result = Simple.regional({ year: 2023 });
  assert.deepEqual(result.bc.estimatedAreas, ['fishing', 'built', 'waterUnallocated']);
  assert.ok(result.estimates.some((text) => text.includes('河流 23353.41 + 水库 13373.72 + 坑塘 3936.58')));
  assert.ok(result.population_reference.source.includes('表3-5'));
  assert.ok(result.local_account.population.note.includes('统计公报同值'));
  assert.equal(result.population_reference.value, 2429000);
  assert.ok(!result.estimates.some((text) => text.includes('2020年底表水域') || text.includes('2025年末常住人口')));
  assert.equal(result.charts.bio.length, 4);
  assert.equal(result.charts.energy.length, 4);
  assert.ok(Math.abs(result.charts.energy.reduce((sum, item) => sum + item.value, 0) - result.ef.gha_by_land.carbon) < 5);
  assert.equal(result.charts.land.length, 5);
  assert.ok(Number.isFinite(result.balance.value_gha));
});

test('简略估算在食物、出行与用电极值组合下保持完整非负分项', () => {
  for (const factor of [0, 3]) for (const commute of ['walk', 'gasoline', 'ev']) for (const monthlyKWh of [0, 1000]) {
    const personal = { grain: factor, vegetables: factor, fruit: factor, meat: factor, fish: factor, commute, monthlyKWh };
    const person = Simple.personal(personal), region = Simple.regional({ personal });
    assert.ok(person.other_gha >= 0);
    assert.ok(Math.abs(person.modules.reduce((sum, item) => sum + item.gha, 0) - person.total_gha) < 1e-6);
    for (const land of Lands.LANDS) assert.ok(region.ef.percapita_by_land[land] >= 0);
  }
});

test('简略区域城市年份先展示刊载人均足迹构成，无刊载分项时返回 null', () => {
  const changting = Simple.publishedFootprint('changting', 2003);
  assert.equal(changting.kind, 'simple-regional-paper');
  assert.equal(changting.total, 1.318);
  assert.deepEqual(changting.items.map((item) => [item.label, item.value]), [['牧草地', 0.559], ['耕地', 0.403], ['水域', 0.17], ['林地', 0.141], ['化石燃料', 0.044], ['建设用地', 0.003]]);
  assert.equal(changting.items[0].share, 0.559 / 1.318, '占比以刊载合计为分母');
  assert.deepEqual(changting.leading.labels, ['牧草地', '耕地']);
  assert.equal(changting.leading.share.toFixed(3), '0.730');
  assert.match(changting.source, /马璇/);
  assert.deepEqual(Simple.publishedFootprint('sanming', 2020).leading.labels, ['化石燃料', '耕地']);
  assert.equal(Simple.publishedFootprint('fujian', 2010).total, 5.0102);
  assert.equal(Simple.publishedFootprint('sanming', 2023), null);
  assert.throws(() => Simple.publishedFootprint('changting', 2005), /暂只提供/);
});

test('简略区域隔离全国账户教学情景与论文原表，输入变化不改文献数据', () => {
  for (const option of Simple.CITY_OPTIONS) for (const year of option.years) {
    const scenario = Simple.regional({ city: option.id, year });
    const adjusted = option.id === 'changting';
    assert.equal(scenario.accounting.basis, adjusted ? 'national-account-local-adjusted' : 'national-account-fill-estimate');
    assert.equal(scenario.accounting.accountEdition, 'NEFBA-2026');
    assert.equal(scenario.accounting.accountYear, year);
    assert.equal(scenario.accounting.targetYear, year);
    assert.equal(scenario.accounting.historicalReconstruction, false);
    assert.equal(scenario.accounting.comparableWithPublishedPaper, false);
    assert.equal(scenario.accounting.biocapacityBasis, 'local-areas-same-year-national-account-factors');
    assert.equal(scenario.accounting.biocapacityFactorYear, year);
    assert.equal(scenario.bc.factor_year, year);
    assert.equal(scenario.national_reference.year, year);
    const national = National.nationalAccount({ year }).ef_consumption;
    for (const land of Lands.LANDS) assert.ok(Math.abs(scenario.ef.percapita_by_land[land] - national.percapita_by_land[land] * (adjusted ? scenario.local_intensity.lands[land].ratio : 1)) < 1e-6);
    assert.equal(scenario.national_reference.per_capita, national.per_capita);
    const paper = Simple.publishedFootprint(option.id, year);
    if (paper) {
      assert.equal(paper.accounting.basis, 'published-paper-table');
      assert.equal(paper.accounting.dataYear, year);
      assert.equal(paper.accounting.verification, 'table-arithmetic-audited-not-full-reproduction');
      assert.equal(paper.accounting.comparableWithNationalScenario, false);
    }
  }
  const before = Simple.publishedFootprint('changting', 2003);
  const baseline = Simple.regional({ city: 'changting', year: 2003 });
  const changed = Simple.regional({ city: 'changting', year: 2003, personal: { meat: 0, commute: 'walk', monthlyKWh: 0 }, policy: { cleanEnergyPct: 75, industrySavePct: 50 } });
  assert.notEqual(changed.ef.per_capita, baseline.ef.per_capita);
  assert.deepEqual(Simple.publishedFootprint('changting', 2003), before);
});

test('简略区域拒绝无底表城市、年份和越界人数', () => {
  for (const city of ['unknown', '', null]) assert.throws(() => Simple.regional({ city }), /暂只提供/);
  for (const year of [2024, [2023], null]) assert.throws(() => Simple.regional({ year }), /暂只提供/);
  for (const [city, year] of [['sanming', 2021], ['fujian', 2023], ['changting', 2004]]) assert.throws(() => Simple.regional({ city, year }), /暂只提供/);
  assert.equal(Simple.regional({ year: '2023', residents: 1e9 }).residents, 1e9);
  for (const residents of [0, -1, 1.5, null, 1e9 + 1, Number.MAX_VALUE]) assert.throws(() => Simple.regional({ residents }), /正整数/);
});

test('简略区域同年承载力只读同年综合系数和消费分项，缺项不回退邻年', () => {
  const account = Params.ACCOUNTS.china['2010'];
  const factor = { ...account.eqf_times_yf }, consumption = { ...account.efc_components_percapita };
  const base = Simple.regional({ city: 'fujian', year: 2010 });
  try {
    account.eqf_times_yf.forest = factor.forest * 1.5;
    const changedBc = Simple.regional({ city: 'fujian', year: 2010 });
    assert.equal(changedBc.ef.gha, base.ef.gha);
    assert.ok(Math.abs(changedBc.bc.known_gha - base.bc.known_gha - base.bc.gha_by_land.forest * 0.5) < 0.01);
    account.eqf_times_yf.forest = null;
    assert.throws(() => Simple.regional({ city: 'fujian', year: 2010 }), /综合承载力系数不完整/);

    Object.assign(account.eqf_times_yf, factor);
    account.efc_components_percapita.forest = consumption.forest * 0.5;
    const changedEf = Simple.regional({ city: 'fujian', year: 2010 });
    assert.equal(changedEf.bc.gha, base.bc.gha);
    assert.ok(changedEf.ef.gha < base.ef.gha);
    account.efc_components_percapita.forest = null;
    assert.throws(() => Simple.regional({ city: 'fujian', year: 2010 }), /消费账户缺少完整分项/);
  } finally {
    Object.assign(account.eqf_times_yf, factor);
    Object.assign(account.efc_components_percapita, consumption);
  }
});
