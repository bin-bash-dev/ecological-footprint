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
const Regional = require('../src/core/regional.js');
const Contributions = require('../src/core/contributions.js');
const Extensions = require('../src/pages/regional_extensions.js');
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}（容差 ${tolerance}）`);
const input = (extra = {}) => ({ householdSize: 3, quick: { electricity: 1, goods: 1 }, ...extra });

test('核心 facade 保持旧接口，课堂不再读取个人私有模型', () => {
  assert.strictEqual(Version.APP_VERSION, require('../package.json').version);
  assert.strictEqual(Version.VERSION, '1.1.0'); assert.strictEqual(P.VERSION, Version.VERSION);
  assert.strictEqual(C._classroomModel, undefined);
  assert.strictEqual(typeof C.personalInventory, 'function');
  assert.strictEqual(typeof C.personalFootprint, 'function');
  assert.strictEqual(typeof C.regionalFootprint, 'function');
  const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const scripts = ['src/accounts_2026.js', 'src/economic_accounts.js', 'src/version.js', 'src/params_registry.js', 'src/params.js', 'src/core/personal.js', 'src/core/regional.js', 'src/core/contributions.js', 'src/core/national.js', 'src/core/economic_account.js', 'src/core/observation.js', 'src/core/footprint_intensity.js', 'src/core/decoupling.js', 'src/core/scenario.js', 'src/core/scale.js', 'src/core/pressure.js', 'src/core/environmental.js', 'src/core/sector.js', 'src/core/transition.js', 'src/local_accounts.js', 'src/core/simple.js', 'src/core/classroom_lab.js', 'src/pages/regional_extensions.js', 'src/pages/regional_page.js', 'src/print_service.js', 'src/classroom_lab_ui.js', 'src/simple_personal_ui.js', 'src/simple_regional_ui.js', 'src/app.js'];
  const positions = scripts.map((script) => index.indexOf(`src="${script}"`));
  assert.ok(positions.every((position) => position >= 0)); assert.ok(positions.every((position, i) => i === 0 || position > positions[i - 1]));
  for (const file of ['economic_account.js', 'observation.js', 'footprint_intensity.js', 'decoupling.js', 'scenario.js', 'contributions.js', 'environmental.js', 'sector.js', 'transition.js', 'simple.js', 'classroom_lab.js']) {
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'core', file), 'utf8');
    assert.ok(!source.includes('document.') && !source.includes('localStorage') && !source.includes('fetch('));
  }
  const result = K.calculate(K.DEFAULTS), inventory = C.personalInventory(K.toPersonalInput(K.DEFAULTS), { eqfSet: 'nfa-2026-derived', yieldSet: 'personal-mixed-2024-legacy', oceanMode: 'account' });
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
  const completeConsumption = Pressure.forRegional(C.regionalFootprint(withCompleteTrade({ ...cityInput, bio: [...cityInput.bio, { product: 'timber', amount: 0 }, { product: 'milk', amount: 0 }, { product: 'fish', amount: 0 }] })), 'consumption');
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

const cityInput = () => ({ name: '测试市', year: 2023, population: 200000, popType: '年末常住人口',
  bio: [{ product: 'grain', amount: 4e7 }, { product: 'timber', amount: 2e4 }, { product: 'milk', amount: 3e6 }, { product: 'fish', amount: 1e6 }],
  energy: { boundary: 'terminal', electricity_kWh: 5e8, gridFactor: 0.5306, fuels: { rawcoal: 1e5 } },
  builtUp_ha: 3000, areas: { crop: 20000, orchard: 1000, forest: 50000, grazing: 500, fishing: 800, built: 3000 } });
const cityOpts = { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', yieldOverrides: { timber: 1.99, milk: 502, fish: 29 }, requireLandClasses: true };
const withCompleteTrade = (input) => ({ ...input, energy: { ...input.energy, boundary: 'primary', fuels: { ...(input.energy.fuels || {}), rawcoal: input.energy.fuels?.rawcoal ?? 0 } }, tradeCoverage: { bioImports: true, bioExports: true, electricityImports: true, electricityExports: true, fuelUpstreamCarbonImports: true, fuelUpstreamCarbonExports: true, embodiedCarbonImports: true, embodiedCarbonExports: true },
  electricityImports: { kWh: 0 }, electricityExports: { kWh: 0 }, fuelUpstreamCarbonImports: { co2_t: 0 }, fuelUpstreamCarbonExports: { co2_t: 0 }, embodiedCarbonImports: { co2_t: 0 }, embodiedCarbonExports: { co2_t: 0 } });
const personalAnswers = (kWh) => input({ householdConfirmed: true, electricityMode: 'actual', housing: { electricity_kWh: kWh, naturalGas_m3: 0, lpg_kg: 0, coal_kg: 0 } });
function personalSnapshot(answers, sequence, options = {}) {
  const result = C.personalFootprint(answers, options); result.pressure = Pressure.forPersonal(result);
  return { result, input: answers, options, source: 'personal-page', sequence, publishedAt: '2026-12-16T00:00:00.000Z' };
}
function cityResult(value = cityInput()) {
  const result = Regional.regionalSensitivity(value, cityOpts).base; result.scale = 'city';
  result.pressure = Pressure.forRegional(result, 'production');
  return result;
}

test('区域核心：人口只换算一次，全市总量、人均分项与 12% 扣除分列', () => {
  const r = Regional.regionalFootprint(cityInput(), cityOpts);
  assert.deepStrictEqual(r.ef_production.missing, []);
  for (const land of C.LANDS) near(r.ef_production.percapita_by_land[land] * r.population, r.ef_production.gha_by_land[land], 0.01);
  near(C.sumLands(r.ef_production.percapita_by_land), r.ef_production.per_capita, 0.0001);
  assert.strictEqual(r.bc.percapita_by_land.carbon, null);
  near(r.bc.gha_deducted, r.bc.gha * 0.88, 0.001);
  near(r.deficit_gha, r.ef_production.gha - r.bc.gha, 0.001);
  near(r.deficit_gha_deducted / r.population, r.deficit_per_capita_deducted, 0.0001);
  const day = Scale.present(r, 'day');
  near(day.display.ef_production.percapita_by_land.crop, r.ef_production.percapita_by_land.crop / 365, 1e-12);
  assert.strictEqual(day.population, r.population);
});

test('区域六类：页面口径下缺地类不用已知小计判断压力，默认调用保持旧契约；显式 0 与缺系数区分', () => {
  const partial = { ...cityInput(), bio: [{ product: 'grain', amount: 1000 }] };
  const loose = Regional.regionalFootprint(partial, { ...cityOpts, requireLandClasses: false });
  assert.deepStrictEqual(loose.ef_production.missing, []); assert.notStrictEqual(loose.deficit_per_capita, null);
  const strict = Regional.regionalSensitivity(partial, cityOpts);
  assert.deepStrictEqual(strict.base.ef_production.missing, ['bio.forest', 'bio.grazing', 'bio.fishing']);
  assert.strictEqual(strict.base.deficit_per_capita_deducted, null); assert.strictEqual(strict.base.deficit_gha, null);
  assert.ok(strict.rows.every((row) => row.deficit === null));
  assert.strictEqual(Pressure.forRegional(strict.base, 'production').pressure_ratio, null);
  const gdpAccount = require('../src/economic_accounts.js').accounts.find((account) => account.year === 2023), intensity = require('../src/core/footprint_intensity.js');
  const sameYear = (result) => ({ ...result, year: gdpAccount.year, name: '' });
  assert.notStrictEqual(intensity.forRegional(sameYear(Regional.regionalFootprint(cityInput(), cityOpts)), gdpAccount, { efBasis: 'production' }).metrics.footprintIntensity.value, null);
  const noEnergy = Regional.regionalFootprint({ ...cityInput(), energy: { boundary: 'terminal' } }, cityOpts);
  for (const result of [strict.base, noEnergy]) {
    const metrics = intensity.forRegional(sameYear(result), gdpAccount, { efBasis: 'production' }).metrics;
    assert.deepStrictEqual([metrics.footprintIntensity.value, metrics.deficitIntensity.value, metrics.economicOutputPerGha.value], [null, null, null], '缺能源或缺整类生物资源时不算经济强度');
    assert.strictEqual(Pressure.forRegional(result, 'production').pressure_ratio, null);
  }
  const zeros = { ...partial, bio: [...partial.bio, ...['timber', 'milk', 'fish'].map((product) => ({ product, amount: 0 }))] };
  assert.deepStrictEqual(Regional.regionalFootprint(zeros, cityOpts).ef_production.missing, []);
  const six = Contributions.regionalSixClasses(partial, cityOpts);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(six)), six);
  assert.deepStrictEqual(six.rows.map((row) => row.land), C.LANDS);
  assert.deepStrictEqual(six.rows.filter((row) => row.production.status === 'missing').map((row) => row.land), ['forest', 'grazing', 'fishing']);
  assert.deepStrictEqual(six.rows.find((row) => row.land === 'forest').missing, [{ id: 'bio.forest', side: 'production', question: '林地' }]);
  const carbon = six.rows.find((row) => row.land === 'carbon');
  assert.strictEqual(carbon.supply.status, 'not_applicable'); assert.strictEqual(carbon.supply_applicable, false); assert.strictEqual(six.totals.supply.carbon_supply, 'not_applicable');
  assert.ok(six.rows.find((row) => row.land === 'crop').sources.some((item) => item.label === '世界单产' && item.years.length));
  assert.ok(carbon.sources.some((item) => item.label === '电力排放因子'));
  near(six.totals.supply.total_gha, Regional.regionalFootprint(partial, cityOpts).bc.gha, 0.001);
  assert.strictEqual(six.totals.consumption, null);
  const traded = Contributions.regionalSixClasses({ ...cityInput(), bioImports: [{ product: 'fish', amount: 10 }], bioExports: [{ product: 'grain', amount: null }] }, cityOpts);
  assert.ok(traded.records.some((row) => row.side === 'bioImports') && traded.rows.find((row) => row.land === 'crop').missing.some((item) => item.side === 'bioExports'));
  const fuel = (amount) => ({ ...cityInput(), energy: { boundary: 'primary', fuels: { otheroil: amount, rawcoal: 100 } } });
  assert.strictEqual(Contributions.regionalSixClasses(fuel(0), cityOpts).rows.find((row) => row.land === 'carbon').production.status, 'known');
  assert.deepStrictEqual(Regional.regionalFootprint(fuel(0), cityOpts).ef_production.missing, []);
  assert.strictEqual(Contributions.regionalSixClasses(fuel(5), cityOpts).rows.find((row) => row.land === 'carbon').production.status, 'missing');
  assert.ok(Regional.regionalFootprint(fuel(5), cityOpts).ef_production.missing.some((key) => key.startsWith('otheroil')));
  const orchardInput = { ...cityInput(), areas: { ...cityInput().areas, orchard: null } }, orchardResult = Regional.regionalFootprint(orchardInput, cityOpts);
  const orchardSix = Contributions.regionalSixClasses(orchardInput, cityOpts);
  assert.strictEqual(orchardResult.bc.gha, null); assert.strictEqual(orchardSix.totals.supply.total_gha, null);
  near(orchardResult.bc.known_gha, orchardSix.totals.supply.known_gha, 1e-12);
  assert.ok(orchardResult.bc.known_gha > 0 && orchardSix.rows.find(row => row.land === 'crop').supply.known_gha > 0);
});

test('区域缺项：数量留空的生产/调入/调出行与显式 null 燃料进入缺项，阻断压力与强度，并与六类明细一致', () => {
  const gdpAccount = require('../src/economic_accounts.js').accounts.find((account) => account.year === 2023), intensity = require('../src/core/footprint_intensity.js');
  const blocked = (result, basis = 'production') => {
    const metrics = intensity.forRegional({ ...result, year: gdpAccount.year, name: '' }, gdpAccount, { efBasis: basis }).metrics;
    return [metrics.footprintIntensity.value, metrics.deficitIntensity.value, metrics.economicOutputPerGha.value].every((value) => value === null);
  };
  const blankBio = { ...cityInput(), bio: [...cityInput().bio, { product: 'vegetables', amount: null }] };
  const bio = Regional.regionalSensitivity(blankBio, cityOpts);
  assert.deepStrictEqual(bio.base.ef_production.missing, ['vegetables']);
  assert.strictEqual(bio.base.deficit_per_capita_deducted, null); assert.strictEqual(bio.base.deficit_gha, null); assert.ok(bio.rows.every((row) => row.deficit === null));
  assert.strictEqual(Pressure.forRegional(bio.base, 'production').pressure_ratio, null); assert.ok(blocked(bio.base), '留空的生产行阻断经济强度');
  assert.ok(Contributions.regionalSixClasses(blankBio, cityOpts).rows.find((row) => row.land === 'crop').missing.some((item) => item.side === 'production' && item.question === P.product('vegetables').name));
  const complete = Regional.regionalFootprint(withCompleteTrade({ ...cityInput(), bioImports: [{ product: 'fish', amount: 10 }] }), cityOpts);
  assert.notStrictEqual(complete.ef_consumption, null); assert.ok(!blocked(complete, 'consumption'));
  for (const [flow, product] of [['bioImports', 'fish'], ['bioExports', 'grain']]) {
    const value = { ...cityInput(), bioImports: [{ product: 'fish', amount: 10 }], [flow]: [...(flow === 'bioImports' ? [{ product: 'fish', amount: 10 }] : []), { product, amount: null }] };
    const result = Regional.regionalFootprint(value, cityOpts);
    assert.strictEqual(result.ef_consumption, null, flow + ' 留空行不给消费口径'); assert.ok(result.coverage.missing.includes(`${flow}.${product}`));
    assert.ok(blocked(result, 'consumption'), flow + ' 留空行阻断消费口径强度');
    assert.ok(Contributions.regionalSixClasses(value, cityOpts).records.some((row) => row.side === flow && row.status === 'missing'));
  }
  for (const boundary of ['primary', 'terminal']) {
    const value = { ...cityInput(), energy: { ...cityInput().energy, boundary, fuels: { rawcoal: 1e5, naturalgas: null } } };
    const result = Regional.regionalFootprint(value, cityOpts), six = Contributions.regionalSixClasses(value, cityOpts);
    assert.ok(result.ef_production.missing.includes('fuels.naturalgas'), boundary + ' 显式 null 燃料进入缺项');
    assert.strictEqual(result.deficit_per_capita, null); assert.strictEqual(result.deficit_gha_deducted, null);
    assert.strictEqual(Pressure.forRegional(result, 'production').pressure_ratio, null); assert.ok(blocked(result));
    assert.deepStrictEqual(six.rows.find((row) => row.land === 'carbon').missing.map((item) => item.id), ['energy.fuels.naturalgas'], '核心缺项与六类明细一致');
  }
  const onlyBlank = Regional.regionalFootprint({ ...cityInput(), energy: { boundary: 'primary', fuels: { naturalgas: null } } }, cityOpts);
  assert.deepStrictEqual(onlyBlank.ef_production.missing, ['fuels.naturalgas']);
  assert.deepStrictEqual(Regional.regionalFootprint({ ...cityInput(), energy: { boundary: 'primary', fuels: {} } }, cityOpts).ef_production.missing, ['fuels']);
  assert.deepStrictEqual(Regional.regionalFootprint({ ...cityInput(), energy: { boundary: 'primary', fuels: { rawcoal: 1e5, naturalgas: 0 } } }, cityOpts).ef_production.missing, [], '显式 0 不是缺项');
});

test('跨尺度对照：同城两份不同个人答案只改变本人列，城市总量、人均与国家列不变', () => {
  const input = { ...cityInput(), energy: { ...cityInput().energy, boundary: 'primary' } };
  const city = cityResult(input), country = National.nationalAccount(), a = personalSnapshot(personalAnswers(1200), 1), b = personalSnapshot(personalAnswers(6000), 2);
  const compare = (personal) => Regional.crossScaleComparison({ personal, city: { result: city, input }, country });
  const first = compare(a), second = compare(b);
  assert.strictEqual(first.columns.person.status, 'complete');
  assert.ok(second.columns.person.per_capita > first.columns.person.per_capita);
  assert.deepStrictEqual(first.columns.city, second.columns.city); assert.deepStrictEqual(first.columns.country, second.columns.country);
  assert.deepStrictEqual(first.differences[0], second.differences[0]);
  assert.notStrictEqual(first.differences[1].value, second.differences[1].value);
  assert.strictEqual(first.columns.city.total_gha, city.ef_production.gha); assert.strictEqual(first.columns.city.per_capita, city.ef_production.per_capita);
  assert.deepStrictEqual(first.columns.city.percapita_by_land, city.ef_production.percapita_by_land);
  assert.strictEqual(first.columns.city.population, 200000); assert.ok(first.columns.city.denominator.includes('200,000') && first.columns.city.denominator.includes('只换算一次'));
  near(first.columns.country.per_capita, C.sumLands(P.ACCOUNTS.china['2023'].efc_components_percapita), 0.0001);
  assert.strictEqual(first.columns.person.per_capita, a.result.total_gha);
  assert.deepStrictEqual(Object.keys(first.columns.person.percapita_by_land), C.LANDS);
  near(first.differences[0].value, city.ef_production.per_capita - country.ef_production.per_capita, 1e-6);
  near(first.differences[1].value, a.result.total_gha - country.ef_consumption.per_capita, 1e-6);
  assert.deepStrictEqual(first.differences.map((diff) => [diff.key, diff.basis, diff.status]), [['city-country', 'production', 'reference'], ['person-country', 'consumption', 'reference'], ['person-city', 'cross', 'explain-only']]);
  assert.strictEqual(first.differences[2].value, null); assert.ok(first.differences.every((diff) => !('rank' in diff)));
  near(first.columns.city.pressure_ratio, city.pressure.pressure_ratio, 1e-5); near(first.columns.city.pressure_ratio_deducted, first.columns.city.pressure_ratio / 0.88, 1e-5);
  assert.ok(first.columns.city.deduction.includes('12%') && first.columns.country.deduction.includes('不扣') && first.columns.person.deduction.includes('不扣'));
  a.input.householdSize = 99; assert.strictEqual(first.columns.person.snapshot.input.householdSize, 3);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(first)), first);
  const none = compare(null);
  assert.strictEqual(none.columns.person.status, 'missing'); assert.strictEqual(none.differences[1].status, 'blocked');
  assert.deepStrictEqual(none.columns.city, first.columns.city);
  const partialCity = cityResult({ ...cityInput(), bio: [{ product: 'grain', amount: 1000 }] });
  const blocked = Regional.crossScaleComparison({ personal: a, city: { result: partialCity, input: cityInput() }, country });
  assert.strictEqual(blocked.columns.city.status, 'partial'); assert.strictEqual(blocked.columns.city.pressure_ratio, null);
  assert.strictEqual(blocked.differences[0].status, 'blocked'); assert.strictEqual(blocked.differences[0].value, null);
  const payload = Exporter.buildPayload({ kind: 'regional', entry: { result: { ...city, comparison: first }, input: cityInput() } }, 'test');
  assert.deepStrictEqual(payload.result.comparison, first);
  const personalOptions = { eqfSet: 'nfa-2026-derived', yieldSet: 'personal-mixed-2024-legacy', oceanMode: 'anthro', gridFactor: 0.5306, scalableShare: 0.5 };
  const anthro = personalSnapshot(personalAnswers(1200), 3, { ...personalOptions }), cityOptions = { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' };
  const chosen = Regional.crossScaleComparison({ personal: anthro, city: { result: { ...city, options: cityOptions }, input: cityInput() }, country });
  assert.notStrictEqual(chosen.columns.person.per_capita, first.columns.person.per_capita, '海洋吸收口径改变本人结果');
  assert.deepStrictEqual(chosen.columns.person.snapshot.options, personalOptions); anthro.options.oceanMode = 'account';
  assert.strictEqual(chosen.columns.person.snapshot.options.oceanMode, 'anthro', '本人参数为快照副本');
  assert.ok(chosen.columns.person.parameters.includes('人为排放口径') && chosen.columns.person.parameters.includes('电网因子 0.5306') && chosen.columns.person.parameters.includes('社会分摊可调比例 0.5'));
  assert.deepStrictEqual(chosen.columns.city.options, cityOptions); assert.ok(chosen.columns.city.parameters.includes('账户口径') && chosen.columns.city.parameters.includes('产量因子'));
  assert.deepStrictEqual(first.columns.city.options, { eqfSet: 'nfa-2026-derived', yfSet: 'china-2026-derived', yieldSet: 'fao-2024' }); assert.ok(!first.columns.city.parameters.includes('海洋吸收'));
  assert.strictEqual(none.columns.person.parameters, '未填写'); assert.ok(chosen.columns.country.parameters.includes('NEFBA'));
  const chosenPayload = Exporter.buildPayload({ kind: 'regional', entry: { result: { ...city, options: cityOptions, comparison: chosen }, input: cityInput() } }, 'test');
  assert.deepStrictEqual(chosenPayload.result.comparison.columns.person.snapshot.options, personalOptions, '区域导出携带本人参数选择');
  assert.strictEqual(chosenPayload.result.options.oceanMode, 'account');
  const center = ResultCenter.createResultCenter(); center.publish('personal', a.result, a.input);
  assert.ok(Number.isFinite(Date.parse(center.get('personal').publishedAt)));
});

test('区域扩展快照：深圳独立示例不并入 gha，国家只有产出占比，城市缺分产业件，实测日不附加', () => {
  const country = National.nationalAccount({ country: 'china', year: 2023 }); country.scale = 'country';
  const before = JSON.parse(JSON.stringify(country));
  const ext = Extensions.build(country, { scale: 'country', country: 'china', year: 2023 }, null);
  assert.deepStrictEqual(country, before, '组装扩展不改动足迹结果');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ext)), ext);
  const { water, air } = ext.environmental;
  assert.strictEqual(water.ratio, 219396.14 / 209955.02); assert.strictEqual(air.ratio, 357 / 365);
  assert.deepStrictEqual([water.numerator, water.denominator, water.unit, water.year, water.region], [219396.14, 209955.02, '万立方米', 2023, '深圳市（未含深汕）']);
  assert.deepStrictEqual([air.numerator, air.denominator, air.unit, air.year], [357, 365, '天', 2023]);
  assert.ok(water.source.startsWith('https://swj.sz.gov.cn/') && air.source.startsWith('https://www.sz.gov.cn/'));
  assert.strictEqual(ext.environmental.addableToGha, false); assert.ok(water.limits.length && air.limits.length);
  const gdp = require('../src/economic_accounts.js').accounts.find((account) => account.year === 2023);
  assert.deepStrictEqual([ext.sector.status, ext.sector.accountSource, ext.sector.ranked, ext.sector.method, ext.sector.coverage], ['output-share-only', 'country-canonical', false, null, null]);
  assert.deepStrictEqual(ext.sector.sectors.map((row) => row.sectorId), gdp.sectors.map((row) => row.sectorId));
  ext.sector.sectors.forEach((row, i) => {
    near(row.valueAddedShare, gdp.sectors[i].valueAdded_亿元 / gdp.gdp.value, 1e-12);
    assert.deepStrictEqual([row.footprint_gha, row.intensity_ghaPer10kCny, row.productivity_10kCnyPerGha, row.capacityUtilization], [null, null, null, null], '缺证据时不从占比反推');
    assert.ok(row.missing.includes('footprint') && row.missing.includes('capacity') && !('rank' in row));
  });
  const city = cityResult(), cityExt = Extensions.build(city, cityInput(), null);
  assert.deepStrictEqual([cityExt.sector.status, cityExt.sector.accountSource, cityExt.sector.sectors], ['missing-sectors', 'city-input', []]);
  assert.ok(cityExt.sector.missing.includes('sectors')); assert.deepStrictEqual(cityExt.environmental, ext.environmental, '示例不随当前城市变化');
  assert.deepStrictEqual([ext.transition.status, ext.transition.evaluation], ['not-applied', null]);
  assert.strictEqual(Extensions.build({ period: 'observed', kind: 'regional' }, {}, null), null);
});

test('区域扩展现金流：合成示例回本、折现未回本、缺民生与超上限显式，无效输入不覆盖已应用结果', () => {
  const draft = { ...Extensions.DEFAULT_DRAFT }, parsed = Extensions.parseTransitionDraft(draft);
  assert.ok(parsed.ok);
  for (const key of ['entity', 'region', 'industry', 'currency', 'priceBasis', 'startYear', 'endYear']) assert.strictEqual(parsed.input.baseline[key], parsed.input.candidate[key], '两方案共用 ' + key);
  const recovered = Extensions.evaluateTransition(parsed.input).evaluation;
  assert.deepStrictEqual([recovered.status, recovered.paybackStatus, recovered.paybackYears, recovered.netBenefit], ['calculated', 'recovered', 2, 0]);
  assert.deepStrictEqual([recovered.employment.change, recovered.income.change], [{ low: -6, high: -2 }, { low: -600, high: -400 }]);
  const stressed = Extensions.evaluateTransition(Extensions.parseTransitionDraft({ ...draft, discountRatePct: '10', investmentLimit: '100', 'income.source': '' }).input).evaluation;
  assert.deepStrictEqual([stressed.status, stressed.paybackStatus, stressed.paybackYears, stressed.investmentExceeded], ['partial', 'notRecovered', null, true]);
  assert.ok(stressed.netBenefit < 0); assert.deepStrictEqual(stressed.income, { status: 'unverified', change: null }, '缺民生来源不按 0 计');
  for (const [patch, key] of [[{ endYear: '2025' }, 'endYear'], [{ endYear: '2060' }, 'endYear'], [{ 'candidate.investment': 'abc' }, 'candidate.investment'], [{ entity: ' ' }, 'entity'], [{ 'employment.candidate.high': '1' }, 'employment.candidate.high'], [{ discountRatePct: '-100' }, 'discountRatePct']]) {
    const res = Extensions.parseTransitionDraft({ ...draft, ...patch });
    assert.strictEqual(res.ok, false); assert.ok(res.errors[key], key);
  }
  const instance = Extensions.create(), city = cityResult();
  assert.strictEqual(instance.attach(city, cityInput()).extensions.transition.status, 'not-applied');
  assert.ok(instance.applyTransition(draft).ok);
  const rejected = instance.applyTransition({ ...draft, endYear: '2000' });
  assert.strictEqual(rejected.ok, false); assert.ok(rejected.errors.endYear);
  instance.attach(city, cityInput());
  assert.strictEqual(city.extensions.transition.status, 'applied'); assert.deepStrictEqual(city.extensions.transition.evaluation, recovered, '无效草稿不覆盖已应用结果');
  assert.strictEqual(city.extensions.transition.input.baseline.endYear, 2027);
  const observed = { period: 'observed', extensions: {} }; instance.attach(observed, {});
  assert.ok(!('extensions' in observed), '实测日结果不携带年度扩展');
  const payload = Exporter.buildPayload({ kind: 'regional', entry: { result: city, input: cityInput() } }, 'test');
  assert.strictEqual(Object.keys(payload).length, 8); assert.deepStrictEqual(payload.result.extensions, city.extensions);
  instance.clearTransition(); assert.strictEqual(instance.attach(city, cityInput()).extensions.transition.status, 'not-applied');
});

test('Pages 上传与部署分离，权限完整，重跑沿用实际产物名且部署重试不重复上传', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');
  const occurrences = (pattern) => (workflow.match(pattern) || []).length;
  assert.ok(workflow.indexOf('  package:') < workflow.indexOf('  deploy:'));
  assert.ok(workflow.includes('  deploy:\n    needs: package'));
  const packageJob = workflow.slice(workflow.indexOf('  package:'), workflow.indexOf('  deploy:'));
  const deployJob = workflow.slice(workflow.indexOf('  deploy:'));
  assert.ok(packageJob.includes('    permissions:\n      contents: read\n      pages: read\n'));
  assert.ok(!packageJob.includes('pages: write'));
  assert.ok(packageJob.includes('    outputs:\n      artifact_name: ${{ env.PAGES_ARTIFACT_NAME }}\n'));
  assert.ok(deployJob.includes('      PAGES_ARTIFACT_NAME: ${{ needs.package.outputs.artifact_name }}'));
  assert.strictEqual(occurrences(/github\.run_attempt/g), 1);
  for (const job of [packageJob, deployJob]) assert.ok(job.includes("if: ${{ github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch') }}"));
  assert.ok(deployJob.includes('    permissions:\n      contents: read\n      pages: write\n      id-token: write\n'));
  assert.ok(deployJob.includes('    timeout-minutes: 45\n'));
  assert.strictEqual(occurrences(/actions\/upload-pages-artifact@v5/g), 1);
  assert.strictEqual(occurrences(/actions\/deploy-pages@v5/g), 4);
  assert.strictEqual((deployJob.match(/artifact_name: \${\{ env\.PAGES_ARTIFACT_NAME \}\}/g) || []).length, 4);
  for (const seconds of [5, 20, 60]) assert.ok(workflow.includes(`run: sleep ${seconds}`));
  assert.strictEqual(occurrences(/continue-on-error: true/g), 3);
  assert.strictEqual(occurrences(/if: steps\.deployment\.outcome == 'failure'/g), 2);
  assert.strictEqual(occurrences(/if: steps\.deployment_retry_1\.outcome == 'failure'/g), 2);
  assert.strictEqual(occurrences(/if: steps\.deployment_retry_2\.outcome == 'failure'/g), 2);
  const finalAttempt = workflow.split('id: deployment_retry_3')[1];
  assert.ok(!finalAttempt.includes('continue-on-error'));
  const environmentUrl = workflow.match(/url: (.+)/)[1];
  for (const id of ['deployment', 'deployment_retry_1', 'deployment_retry_2', 'deployment_retry_3']) assert.ok(environmentUrl.includes(`steps.${id}.outputs.page_url`));
});
