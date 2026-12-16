'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../src/params.js');
const C = require('../src/calc.js');
const K = require('../src/classroom.js');
const National = require('../src/core/national.js');
const Scale = require('../src/core/scale.js');
const Pressure = require('../src/core/pressure.js');
const ResultCenter = require('../src/result_center.js');
const Version = require('../src/version.js');
const Exporter = require('../src/export_service.js');
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}（容差 ${tolerance}）`);
const input = (extra = {}) => ({ householdSize: 3, quick: { electricity: 1, goods: 1 }, ...extra });

test('核心 facade 保持旧接口，课堂不再读取个人私有模型', () => {
  assert.strictEqual(Version.APP_VERSION, require('../package.json').version);
  assert.strictEqual(C._classroomModel, undefined);
  assert.strictEqual(typeof C.personalInventory, 'function');
  assert.strictEqual(typeof C.personalFootprint, 'function');
  assert.strictEqual(typeof C.regionalFootprint, 'function');
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scripts = ['src/accounts_2026.js', 'src/economic_accounts.js', 'src/core/national.js', 'src/core/economic_account.js', 'src/core/footprint_intensity.js', 'src/core/decoupling.js', 'src/core/scenario.js', 'src/core/scale.js', 'src/pages/regional_page.js'];
  const positions = scripts.map((script) => index.indexOf(`src="${script}"`));
  assert.ok(positions.every((position) => position >= 0)); assert.ok(positions.every((position, i) => i === 0 || position > positions[i - 1]));
  for (const file of ['economic_account.js', 'footprint_intensity.js', 'decoupling.js', 'scenario.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', file), 'utf8');
    assert.ok(!source.includes('document.') && !source.includes('localStorage') && !source.includes('fetch('));
  }
  const result = K.calculate(K.DEFAULTS), inventory = C.personalInventory(K.toPersonalInput(K.DEFAULTS), { eqfSet: 'nfa-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' });
  near(result.modules[0].gha, Math.round(inventory.foodGha * 1e4) / 1e4);
  near(result.modules[1].gha, Math.round(inventory.housingPerCapita * 1e4) / 1e4);
  near(result.modules[2].gha, Math.round(inventory.transportFp.gha * 1e4) / 1e4);
});

test('个人公开清单与共享计算缓存隔离', () => {
  const value = { housing: { electricity_kWh: 1 } }, total = C.personalFootprint(value).total_gha, classroomTotal = K.calculate(K.DEFAULTS).total_gha;
  const inventory = C.personalInventory(value);
  inventory.plan.rows[0].ghaPerUnit = 1000; inventory.plan.rows[0].baseline.national = 0; inventory.plan.warnings.push('外部修改');
  assert.strictEqual(C.personalFootprint(value).total_gha, total);
  assert.strictEqual(K.calculate(K.DEFAULTS).total_gha, classroomTotal);
});

test('个人完整六类：直接、估算分摊和总量守恒', () => {
  for (const value of [input(), input({ food: { mode: 'quick', answers: { meat: 0, animal: 0, plant: 0.6 } } }), input({ goodsLevel: 2.5 })]) {
    const result = C.personalFootprint(value), rows = C.LANDS.map((land) => result.by_land[land]);
    assert.deepStrictEqual(Object.keys(result.by_land), C.LANDS);
    near(rows.reduce((sum, row) => sum + row.direct_gha, 0), result.direct.gha, 0.0001);
    near(rows.reduce((sum, row) => sum + row.allocation_gha, 0), result.allocation.applied_gha, 0.0001);
    near(rows.reduce((sum, row) => sum + row.total_gha, 0), result.total_gha, 0.0001);
    near(rows.reduce((sum, row) => sum + row.share, 0), 1, 0.00001);
    assert.ok(rows.every((row) => row.total_gha >= 0 && row.method));
  }
});

test('个人负校准差额显式标记，不静默生成负地类', () => {
  const result = C.personalFootprint(input(), { eqfScale: 100 });
  assert.strictEqual(result.allocation.status, 'negative-gap-clamped-with-warning');
  assert.strictEqual(result.allocation.applied_gha, 0);
  assert.ok(result.warnings.some((warning) => warning.includes('校准分摊为 0')));
  assert.ok(C.LANDS.every((land) => result.by_land[land].allocation_gha === 0));
});

test('国家账户：人口只乘一次，消费六类与五类承载力分列', () => {
  const result = National.nationalAccount(), account = P.ACCOUNTS.china['2023'];
  near(result.ef_consumption.per_capita, C.sumLands(account.efc_components_percapita), 0.0001);
  near(result.ef_consumption.gha_by_land.carbon / result.population, account.efc_components_percapita.carbon, 0.0001);
  near(result.bc.per_capita, C.sumLands(account.biocap_components_percapita), 0.0001);
  assert.strictEqual(result.bc.gha_by_land.carbon, null);
  assert.strictEqual(result.bc.percapita_by_land.carbon, null);
  assert.strictEqual(result.carbon.gha, result.ef_production.gha_by_land.carbon);
  assert.strictEqual(result.pressure_basis, 'consumption');
  const pressure = Pressure.forRegional(result, 'consumption');
  assert.strictEqual(Pressure.forRegional(result).basis, 'consumption');
  assert.strictEqual(Pressure.forRegional(result).pressure_ratio, pressure.pressure_ratio);
  assert.strictEqual(pressure.reference, '中国 2023 账户承载力');
  near(pressure.carbon_share, account.efc_components_percapita.carbon / C.sumLands(account.efc_components_percapita), 0.0001);
  assert.ok(pressure.deficit_gha > 0);
  assert.strictEqual(Pressure.forRegional(National.nationalAccount({ year: 2021 })).reference, '中国 2021 账户承载力');
  assert.strictEqual(Pressure.forRegional(National.nationalAccount({ country: 'world', year: 2022 })).reference, 'world 2022 账户承载力');
});

test('国家估计年份空分项保持缺项，不回退旧年或填零', () => {
  const result = National.nationalAccount({ year: 2024 });
  assert.strictEqual(result.ef_consumption, null);
  assert.strictEqual(result.ef_production.per_capita, null);
  assert.strictEqual(result.boundary, 'production');
  assert.ok(result.bc.missing.length > 0);
  assert.strictEqual(result.bc.gha, null);
  assert.strictEqual(Pressure.forRegional(result).pressure_ratio, null);
  assert.throws(() => National.nationalAccount({ year: NaN }), /未找到/);
});

test('国家账户口径回退、贸易缺项和零分项保持各自语义', () => {
  const zeros = (lands = C.LANDS) => Object.fromEntries(lands.map((land) => [land, 0]));
  const account = {
    pop: 100, flag: 'test', efp_percapita: 0, efc_percapita: null, efi_percapita: 0, efe_percapita: 0, biocap_percapita: 0,
    efp_components_percapita: zeros(), efc_components_percapita: { ...zeros(), crop: null },
    efi_components_percapita: { ...zeros(), forest: null }, efe_components_percapita: zeros(),
    biocap_components_percapita: { ...zeros(C.LANDS.filter((land) => land !== 'carbon')), carbon: 3 }
  };
  P.ACCOUNTS.boundaryFixture = { '2023': account };
  try {
    const fallback = National.nationalAccount({ country: 'boundaryFixture' });
    assert.strictEqual(fallback.boundary, 'production');
    assert.strictEqual(fallback.pressure_basis, 'production');
    assert.strictEqual(fallback.account.componentSums.production_per_capita, 0);
    assert.strictEqual(fallback.account.componentSums.consumption_per_capita, null);
    assert.strictEqual(fallback.deficit_consumption_per_capita, null);
    assert.strictEqual(fallback.bc.gha, 0);
    assert.strictEqual(fallback.bc.percapita_by_land.carbon, null);
    assert.ok(fallback.coverage.missing.includes('efc.components') && fallback.coverage.missing.includes('efi.components'));
    const fallbackPressure = Pressure.forRegional(fallback, 'consumption');
    assert.strictEqual(fallbackPressure.basis, 'production');
    assert.strictEqual(fallbackPressure.pressure_ratio, null);
    assert.strictEqual(fallbackPressure.deficit_per_capita, 0);
    assert.strictEqual(fallbackPressure.status, 'balance');

    account.efc_components_percapita.crop = 0; account.efc_percapita = 0;
    const published = National.nationalAccount({ country: 'boundaryFixture' });
    assert.strictEqual(published.boundary, 'production+consumption');
    assert.strictEqual(published.ef_consumption.per_capita, 0);
    assert.strictEqual(published.account.componentSums.consumption_per_capita, 0);
    assert.strictEqual(published.deficit_consumption_per_capita, 0);
    assert.ok(published.coverage.missing.includes('efi.components') && !published.coverage.missing.includes('efc.components'));
    assert.strictEqual(Pressure.forRegional(published, 'consumption').basis, 'consumption');
  } finally { delete P.ACCOUNTS.boundaryFixture; }
});

test('年平均日只转换展示副本，重复转换幂等且人口不变', () => {
  const annual = C.personalFootprint(input()), day = Scale.present(annual, 'day'), again = Scale.present(annual, 'day');
  near(day.display.total_gha, annual.total_gha / 365);
  assert.deepStrictEqual(day, again);
  assert.strictEqual(annual.total_gha, 3.57);
  assert.strictEqual(day.presentation.period, 'day');
  const national = National.nationalAccount(), nationalDay = Scale.present(national, 'day');
  assert.strictEqual(nationalDay.population, national.population);
  near(nationalDay.display.ef_consumption.per_capita, national.ef_consumption.per_capita / 365);
  assert.strictEqual(nationalDay.display.bc.gha_by_land.carbon, null);
});

test('压力指标区分零值、平衡与缺项，不用已知小计判断供需', () => {
  const zero = Pressure.calculate({ efGha: 2, bcGha: 0, carbonGha: 1, population: 1 });
  assert.strictEqual(zero.pressure_ratio, null); assert.strictEqual(zero.deficit_gha, 2); assert.strictEqual(zero.deficit_per_capita, 2); assert.strictEqual(zero.status, 'deficit');
  const balance = Pressure.calculate({ efGha: 0, bcGha: 0, population: 1 });
  assert.strictEqual(balance.deficit_gha, 0); assert.strictEqual(balance.deficit_per_capita, 0); assert.strictEqual(balance.status, 'balance');
  const missing = Pressure.calculate({ efGha: null, bcGha: 1, carbonGha: null });
  assert.strictEqual(missing.status, 'missing-demand'); assert.strictEqual(missing.carbon_share, null);
  const partial = Pressure.forRegional({ population: 100, ef_production: { gha: 5, missing: ['bio'], gha_by_land: { carbon: 2 } }, ef_consumption: null, bc: { gha: 100 } });
  assert.strictEqual(partial.status, 'missing-demand'); assert.strictEqual(partial.pressure_ratio, null); assert.strictEqual(partial.deficit_gha, null); assert.strictEqual(partial.carbon_share, null);
  const cityInput = { population: 1, areas: C.emptyLands(), bio: [{ product: 'sugar', amount: 1 }], bioImports: [{ product: 'sugar', amount: 1 }], energy: { boundary: 'terminal', electricity_kWh: null }, builtUp_ha: 0 };
  const partialConsumption = Pressure.forRegional(C.regionalFootprint(cityInput), 'consumption');
  assert.strictEqual(partialConsumption.status, 'missing-demand'); assert.strictEqual(partialConsumption.deficit_per_capita, null);
  const completeConsumption = Pressure.forRegional(C.regionalFootprint({ ...cityInput, energy: { boundary: 'terminal', electricity_kWh: 0 } }), 'consumption');
  assert.strictEqual(completeConsumption.status, 'deficit'); near(completeConsumption.deficit_per_capita, 0.0006, 0.0001);
  const personalMissingResult = C.personalFootprint({}), personalMissing = Pressure.forPersonal(personalMissingResult);
  assert.strictEqual(personalMissing.status, 'missing-demand'); assert.strictEqual(personalMissing.pressure_ratio, null); assert.strictEqual(personalMissing.deficit_gha, null);
  assert.strictEqual(personalMissingResult.planets, null); assert.strictEqual(personalMissingResult.overshoot_day_of_year, null);
  const personalMissingDay = Scale.present(personalMissingResult, 'day');
  assert.strictEqual(personalMissingDay.display.planets, null); assert.strictEqual(personalMissingDay.display.overshoot_day_of_year, null);
  const personalValid = C.personalFootprint({ housing: { electricity_kWh: 0, naturalGas_m3: 0, lpg_kg: 0, coal_kg: 0 } });
  assert.ok(personalValid.missing.some((item) => item.includes('sugar'))); assert.strictEqual(personalValid.by_module.housing.detail.missing.length, 0);
  assert.ok(personalValid.planets > 0); assert.ok(Pressure.forPersonal(personalValid).pressure_ratio > 0);
  assert.ok(Number.isInteger(personalValid.overshoot_day_of_year)); assert.strictEqual(Scale.present(personalValid, 'day').display.overshoot_day_of_year, personalValid.overshoot_day_of_year);
  assert.strictEqual(Pressure.calculate({ efGha: 2, bcGha: 1, carbonGha: -1 }).carbon_share, null);
  const valid = Pressure.calculate({ efGha: 4, bcGha: 2, carbonGha: 1, population: 2 });
  assert.strictEqual(valid.pressure_ratio, 2); assert.strictEqual(valid.deficit_gha, 2); assert.strictEqual(valid.deficit_per_capita, 1);
});

test('结果中心快照不可变，序号选择最近一次有效结果', () => {
  const center = ResultCenter.createResultCenter(), first = { value: 1 }, second = { value: 2 };
  center.publish('personal', first, { a: 1 }); center.publish('regional', second, { b: 2 });
  const snapshot = center.get('personal'); snapshot.result.value = 99; snapshot.input.a = 99;
  assert.strictEqual(center.get('personal').result.value, 1); assert.strictEqual(center.get('personal').input.a, 1);
  assert.strictEqual(center.target(null).kind, 'regional'); assert.strictEqual(center.target('personal').fromActive, true);
  const frozenTarget = center.target(null); center.publish('regional', { value: 3 }, {});
  assert.strictEqual(frozenTarget.entry.result.value, 2);
  center.publish('regional', null, null); assert.strictEqual(center.get('regional'), null);
});

test('导出 payload 保持八个顶层键并携带同一结果快照', () => {
  const result = C.personalFootprint(input()), payload = Exporter.buildPayload({ kind: 'personal', entry: { result, input: input() } }, '2026.12.16.15');
  assert.deepStrictEqual(Object.keys(payload), ['kind', 'generatedAt', 'app', 'appVersion', 'paramsVersion', 'accountsSource', 'input', 'result']);
  assert.strictEqual(payload.result.total_gha, result.total_gha); assert.deepStrictEqual(payload.result.by_land, result.by_land);
});
