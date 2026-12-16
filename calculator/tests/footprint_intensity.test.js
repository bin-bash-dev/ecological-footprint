'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const EconomicAccount = require('../src/core/economic_account.js');
const Intensity = require('../src/core/footprint_intensity.js');
const National = require('../src/core/national.js');
const Scale = require('../src/core/scale.js');
const Exporter = require('../src/export_service.js');
const Build = require('../tools/build_economic.js');
const economic = require('../src/economic_accounts.js');
const clone = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);
const account2023 = economic.accounts.find((account) => account.year === 2023);

test('国家 2023：生产/消费强度分列，BC 不继承 EF 口径', () => {
  const national = National.nationalAccount(), result = Intensity.attachEconomic(national, economic);
  const gdp10k = account2023.gdp.value * 10000, production = result.economic.production, consumption = result.economic.consumption;
  near(production.metrics.footprintIntensity.value, national.ef_production.gha / gdp10k);
  near(production.metrics.deficitIntensity.value, (national.ef_production.gha - national.bc.gha) / gdp10k);
  near(production.metrics.economicOutputPerGha.value, gdp10k / national.ef_production.gha);
  near(consumption.metrics.footprintIntensity.value, national.ef_consumption.gha / gdp10k);
  assert.strictEqual(production.inputs.bc_gha, consumption.inputs.bc_gha);
  assert.strictEqual(production.deficitLabel, '生产压力与区域供给差额');
  assert.strictEqual(consumption.deficitLabel, '消费口径生态赤字/盈余');
  assert.strictEqual(consumption.gdpReleaseStage, 'revised');
  assert.strictEqual(consumption.dataCutoffAt, '2026-12-16');
  assert.deepStrictEqual(production.missing, []);
  assert.strictEqual(result.economic.defaultBasis, 'consumption');
  const payload = Exporter.buildPayload({ kind: 'regional', entry: { result, input: { scale: 'country', year: 2023 } } }, 'test');
  assert.deepStrictEqual(payload.result.economic, result.economic);
  assert.strictEqual(Object.keys(payload).length, 8);
});

test('强度零值与盈余：EF=0 仅倒数为 null，负差不被截零', () => {
  const result = { scale: 'city', year: 2023, ef_production: { gha: 0 }, ef_consumption: { gha: 0 }, bc: { gha: 150 } };
  const value = Intensity.forRegional(result, account2023, { efBasis: 'production' });
  assert.strictEqual(value.metrics.footprintIntensity.value, 0);
  assert.strictEqual(value.metrics.economicOutputPerGha.value, null);
  near(value.metrics.deficitIntensity.value, -150 / (account2023.gdp.value * 10000));
  assert.strictEqual(value.deficitStatus, 'surplus');
});

test('强度缺项：GDP/EF 与 BC 分别失效，非有限数和年份不匹配被拦截', () => {
  const zeroGdp = clone(account2023); zeroGdp.gdp.value = 0;
  const base = { scale: 'city', year: 2023, ef_production: { gha: 20 }, ef_consumption: null, bc: { gha: 10 } };
  const invalidGdp = Intensity.forRegional(base, zeroGdp, { efBasis: 'production' });
  assert.ok(Object.values(invalidGdp.metrics).every((metric) => metric.value === null));
  const missingBc = Intensity.forRegional({ ...base, bc: { gha: null } }, account2023, { efBasis: 'production' });
  assert.ok(missingBc.metrics.footprintIntensity.value > 0 && missingBc.metrics.economicOutputPerGha.value > 0);
  assert.strictEqual(missingBc.metrics.deficitIntensity.value, null);
  assert.ok(missingBc.missing.includes('bc'));
  const missingEf = Intensity.forRegional({ ...base, ef_production: { gha: null } }, account2023, { efBasis: 'production' });
  assert.ok(Object.values(missingEf.metrics).every((metric) => metric.value === null));
  const wrongYear = Intensity.forRegional({ ...base, year: 2024 }, account2023, { efBasis: 'production' });
  assert.ok(wrongYear.missing.includes('yearMismatch'));
  assert.ok(Object.values(wrongYear.metrics).every((metric) => metric.value === null));
  const nonFinite = Intensity.forRegional({ ...base, ef_production: { gha: Infinity } }, account2023, { efBasis: 'production' });
  assert.ok(nonFinite.missing.includes('ef'));
  const partialBc = Intensity.forRegional({ ...base, bc: { gha: 5, missing: ['areas.fishing'] } }, account2023, { efBasis: 'production' });
  assert.ok(partialBc.metrics.footprintIntensity.value > 0 && partialBc.metrics.economicOutputPerGha.value > 0);
  assert.strictEqual(partialBc.metrics.deficitIntensity.value, null);
  assert.ok(partialBc.missing.includes('bc') && partialBc.missing.includes('bc.areas.fishing'));
  assert.strictEqual(partialBc.coverage.bc, false);
});

test('强度缺项小计：已知项 gha 不可当真实零，真零仍可计算', () => {
  const partial = { scale: 'city', year: 2023, ef_production: { gha: 0, missing: ['electricity', 'bio', 'builtUp_ha'] }, ef_consumption: null, bc: { gha: 6 } };
  const value = Intensity.forRegional(partial, account2023, { efBasis: 'production' });
  assert.ok(Object.values(value.metrics).every((metric) => metric.value === null));
  assert.strictEqual(value.coverage.ef, false);
  assert.strictEqual(value.deficitStatus, null);
  assert.ok(value.missing.includes('ef.electricity') && value.missing.includes('ef.bio') && value.missing.includes('ef.builtUp_ha'));
  const trueZero = { ...partial, ef_production: { gha: 0, missing: [] } };
  const zero = Intensity.forRegional(trueZero, account2023, { efBasis: 'production' });
  assert.strictEqual(zero.coverage.ef, true);
  assert.strictEqual(zero.metrics.footprintIntensity.value, 0);
  assert.strictEqual(zero.metrics.economicOutputPerGha.value, null);
});

test('直接计算门槛：非总量、缺年份和缺地区不得计算', () => {
  const base = { account: account2023, efBasis: 'production', efGha: 20, bcGha: 10 };
  const invalid = [clone(account2023), clone(account2023), clone(account2023)];
  invalid[0].aggregation = 'per-capita'; invalid[1].year = null; invalid[2].region = null;
  for (const account of invalid) {
    const result = Intensity.calculate({ ...base, account });
    assert.ok(Object.values(result.metrics).every((metric) => metric.value === null));
  }
  const mismatch = Intensity.calculate({ ...base, sourceRegionName: '乙市' });
  assert.ok(mismatch.missing.includes('regionMismatch') && Object.values(mismatch.metrics).every((metric) => metric.value === null));
  const extraMissing = Intensity.calculate({ ...base, extraMissing: ['ef.bio'] });
  assert.ok(Object.values(extraMissing.metrics).every((metric) => metric.value === null));
  const futureBase = clone(account2023); futureBase.gdp.priceMode = 'constant'; futureBase.gdp.baseYear = 2099;
  const invalidBase = Intensity.calculate({ ...base, account: futureBase });
  assert.ok(Object.values(invalidBase.metrics).every((metric) => metric.value === null));
});

test('城市经济输入：缺字段不计算，完整用户提供来源仍标 unverified', () => {
  const blank = EconomicAccount.fromRegionalInput({ name: '测试市', year: 2024, economic: { gdpValue_亿元: null, priceMode: 'current', baseYear: null, releaseStage: '', releaseId: '', publishedAt: '', sourceTitle: '', sourceUrl: '' } });
  assert.strictEqual(blank.complete, false);
  assert.ok(blank.missing.includes('economic.gdpValue_亿元') && blank.missing.includes('economic.sourceUrl'));
  const input = { name: '测试市', year: 2024, economic: { gdpValue_亿元: 100, priceMode: 'constant', baseYear: 2020, releaseStage: 'final', releaseId: 'city-final-2024', publishedAt: '2025-12-26', sourceTitle: '测试官方公告', sourceUrl: 'https://example.com/gdp' } };
  const complete = EconomicAccount.fromRegionalInput(input);
  assert.strictEqual(complete.complete, true);
  assert.strictEqual(complete.account.verificationStatus, 'unverified');
  const value = Intensity.calculate({ account: complete.account, efBasis: 'production', efGha: 20, bcGha: 10 });
  near(value.metrics.footprintIntensity.value, 20 / 1000000);
  assert.strictEqual(value.warnings.length, 1);
  const missingSource = clone(input); missingSource.economic.sourceUrl = '';
  const blocked = Intensity.calculate({ account: EconomicAccount.fromRegionalInput(missingSource).account, efBasis: 'production', efGha: 20, bcGha: 10 });
  assert.ok(Object.values(blocked.metrics).every((metric) => metric.value === null));
  const wrongBase = clone(input); wrongBase.economic.priceMode = 'current';
  assert.ok(EconomicAccount.fromRegionalInput(wrongBase).missing.includes('economic.baseYear'));
  const bareUrl = clone(input); bareUrl.economic.sourceUrl = 'https://';
  assert.ok(EconomicAccount.fromRegionalInput(bareUrl).missing.includes('economic.sourceUrl'));
  const upperUrl = clone(input); upperUrl.economic.sourceUrl = 'HTTPS://example.org/gdp';
  assert.strictEqual(EconomicAccount.fromRegionalInput(upperUrl).complete, true);
});

test('经济日值：GDP/EF/BC 各除一次 365，三个比率不变且原快照不改', () => {
  const annual = Intensity.attachEconomic(National.nationalAccount(), economic), original = clone(annual);
  const day = Scale.present(annual, 'day'), again = Scale.present(annual, 'day');
  const yearSide = annual.economic.production, daySide = day.display.economic.production;
  near(daySide.inputs.gdp_亿元, yearSide.inputs.gdp_亿元 / 365);
  near(daySide.inputs.ef_gha, yearSide.inputs.ef_gha / 365);
  near(daySide.inputs.bc_gha, yearSide.inputs.bc_gha / 365);
  assert.deepStrictEqual(daySide.metrics, yearSide.metrics);
  assert.deepStrictEqual(day, again);
  assert.deepStrictEqual(annual, original);
});

test('经济附加边界：个人尺度不附加，城市消费缺项不回退生产', () => {
  const national = National.nationalAccount(), person = { ...national, scale: 'person' };
  assert.strictEqual(Intensity.attachEconomic(person, economic).economic, undefined);
  const cityInput = { name: '测试市', year: 2023, economic: { gdpValue_亿元: 100, priceMode: 'current', baseYear: null, releaseStage: 'revised', releaseId: 'city-2023', publishedAt: '2024-12-27', sourceTitle: '公告', sourceUrl: 'https://example.com/city' } };
  const city = { scale: 'city', year: 2023, ef_production: { gha: 20 }, ef_consumption: null, bc: { gha: 10 } };
  const attached = Intensity.attachEconomic(city, economic, { cityInput });
  assert.ok(attached.economic.production.metrics.footprintIntensity.value > 0);
  assert.strictEqual(attached.economic.consumption.metrics.footprintIntensity.value, null);
  assert.ok(attached.economic.consumption.missing.includes('ef_consumption'));
  const collisionInput = clone(cityInput); collisionInput.economic.releaseId = 'nbs-gdp-2023-initial-20240118'; collisionInput.economic.sourceTitle = '用户城市来源';
  collisionInput.economic.sourceUrl = 'https://example.org/city';
  const collision = Intensity.attachEconomic(city, economic, { cityInput: collisionInput });
  assert.strictEqual(collision.economic.production.sources.gdp.title, '用户城市来源');
  assert.strictEqual(collision.economic.production.sources.gdp.url, 'https://example.org/city');
  assert.strictEqual(collision.economic.production.dataCutoffAt, null);
  assert.strictEqual(collision.economic.production.revisionPolicy, null);
  assert.strictEqual(attached.economic.production.sources.gdp.title, '公告');
});

test('生成器与核心共享 canonical 实现，避免双份版本规则', () => {
  assert.strictEqual(Build.canonicalKey, EconomicAccount.canonicalKey);
  assert.strictEqual(Build.selectCanonicalAccounts, EconomicAccount.selectCanonicalAccounts);
  assert.deepStrictEqual(Build.selectCanonicalAccounts(economic), EconomicAccount.selectCanonicalAccounts(economic));
});
