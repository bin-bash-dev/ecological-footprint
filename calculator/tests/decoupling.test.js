'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Decoupling = require('../src/core/decoupling.js');
const National = require('../src/core/national.js');
const economic = require('../src/economic_accounts.js');
const Verify = require('../tools/verify_economic.js');
const { loadInputs } = require('../tools/build_economic.js');
const clone = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} ≠ ${expected}`);

test('Tapio 八态、阈值容差与零增长边界', () => {
  const cases = [
    [0.1, -0.05, 'strong-decoupling'], [0.1, 0.05, 'weak-decoupling'],
    [0.1, 0.08, 'expansive-coupling'], [0.1, 0.12, 'expansive-coupling'],
    [0.1, 0.13, 'expansive-negative-decoupling'], [-0.05, 0.02, 'strong-negative-decoupling'],
    [-0.05, -0.025, 'weak-negative-decoupling'], [-0.05, -0.04, 'recessive-coupling'],
    [-0.05, -0.06, 'recessive-coupling'], [-0.05, -0.1, 'recessive-decoupling'],
    [0.1, 0, 'stable-pressure'], [-0.05, 0, 'stable-pressure'], [0, 0.1, null], [0, 0, null],
    [NaN, 0.1, null], [0.1, Infinity, null]
  ];
  for (const [gdp, ef, expected] of cases) assert.equal(Decoupling.classify(gdp, ef, 'tapio-2005'), expected, `gGDP=${gdp}, gEF=${ef}`);
  assert.equal(Decoupling.classify(0.1, -0.02, 'directional'), 'absolute-decoupling');
  assert.equal(Decoupling.classify(0.1, 0.05, 'directional'), 'relative-decoupling');
  assert.equal(Decoupling.classify(0.1, 0.1, 'directional'), null);
  assert.equal(Decoupling.classify(-0.05, 0.02, 'directional'), null);
});

test('官方增速链：累计实量指数、连续年度对与 2023 缺口中断', () => {
  const result = Decoupling.forNational(economic, National.nationalAccount, { efBasis: 'consumption', classificationScheme: 'tapio-2005' });
  assert.deepStrictEqual(result.pairs.map((pair) => pair.toYear), [2019, 2020, 2021, 2022]);
  assert.strictEqual(result.series.length, 6);
  near(result.series[0].realGdpIndex, 1);
  near(result.series[4].realGdpIndex, 1.06 * 1.022 * 1.084 * 1.03, 1e-12);
  assert.strictEqual(result.series[5].realGdpIndex, null);
  assert.ok(result.missing.includes('gdpGrowth:2022->2023'));
  assert.ok(result.warnings.some((warning) => warning.includes('2022→2023')));
  assert.strictEqual(result.baseYear, null);
  assert.strictEqual(result.realGdpMethod, 'official-yoy-chain');
  assert.strictEqual(result.classificationTolerance, 1e-12);
  assert.strictEqual(result.gdpGrowthLinks.length, 4);
  assert.ok(result.pairs.every((pair) => pair.classificationScheme === 'tapio-2005' && pair.releaseId && pair.baseYear));
});

test('脱钩零值与负增长：基期零、末期零和 GDP 零增长不误分类', () => {
  const links = [{ fromYear: 2018, toYear: 2019, baseYear: 2015, ratePct: 0, releaseId: 'x', releaseStage: 'final', publishedAt: '2020-01-01', sourceId: 's', dataCutoffAt: '2026-12-16' }];
  const zeroGdp = Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 110 }], links, { dataCutoffAt: '2026-12-16' });
  near(zeroGdp.pairs[0].gEF, 0.1); assert.strictEqual(zeroGdp.pairs[0].elasticity, null); assert.strictEqual(zeroGdp.pairs[0].classification, null);
  const zeroBase = Decoupling.evaluate([{ year: 2018, ef_gha: 0 }, { year: 2019, ef_gha: 10 }], [{ ...links[0], ratePct: 5 }], { dataCutoffAt: '2026-12-16' });
  assert.strictEqual(zeroBase.pairs[0].gEF, null); assert.strictEqual(zeroBase.pairs[0].classification, null); assert.strictEqual(zeroBase.pairs[0].deltaEF_gha, 10);
  const endZero = Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 0 }], [{ ...links[0], ratePct: 5 }], { dataCutoffAt: '2026-12-16' });
  assert.strictEqual(endZero.pairs[0].gEF, -1); assert.strictEqual(endZero.pairs[0].deltaEF_gha, -100);
  assert.throws(() => Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 110 }], [{ ...links[0], ratePct: -100 }], { dataCutoffAt: '2026-12-16' }), /ratePct/);
});

test('增速链数据校验：缺链接、增速错配和截止日不一致失败', () => {
  const { economic: raw, registry } = loadInputs();
  assert.deepStrictEqual(Verify.validateGrowthLinks(raw, registry), []);
  const missing = clone(raw); missing.growthLinks = missing.growthLinks.slice(0, 3);
  assert.ok(Verify.validateGrowthLinks(missing, registry).some((error) => error.includes('缺少 2021→2022')));
  const wrongRate = clone(raw); wrongRate.growthLinks[0].ratePct = 9;
  assert.ok(Verify.validateGrowthLinks(wrongRate, registry).some((error) => error.includes('canonical GDP 记录')));
  const wrongCutoff = clone(raw); wrongCutoff.growthLinks[0].dataCutoffAt = '2026-12-15';
  assert.ok(Verify.validateGrowthLinks(wrongCutoff, registry).some((error) => error.includes('截止日')));
});

test('缺中间年份或链接 toYear 不匹配时断链，不跨年套用增速', () => {
  const result = Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2020, ef_gha: 105 }], economic.growthLinks, { dataCutoffAt: economic.dataCutoffAt, efBasis: 'production' });
  assert.deepStrictEqual(result.pairs, []);
  assert.strictEqual(result.series[1].realGdpIndex, null);
  assert.ok(result.missing.includes('gdpGrowth:2018->2020'));
});

test('增速链只能绑定目标年 canonical 发布，不能回填 2023 初核', () => {
  const { economic: raw, registry } = loadInputs();
  const tampered = clone(raw); tampered.decoupling.gapYears = []; tampered.decoupling.seriesEnd = 2023;
  tampered.growthLinks.push({ fromYear: 2022, toYear: 2023, baseYear: 2020, ratePct: 5.2, releaseId: 'nbs-gdp-2023-initial-20240118', releaseStage: 'initial', publishedAt: '2024-01-18', sourceId: 'nbs-gdp-2023-initial-20240118', dataCutoffAt: raw.dataCutoffAt });
  const errors = Verify.validateGrowthLinks(tampered, registry);
  assert.ok(errors.some((error) => error.includes('canonical')), JSON.stringify(errors));
});

test('产业修约容差只允许 2019/2021 最终核实记录且上限 1', () => {
  const { economic: raw, registry } = loadInputs();
  const wrongYear = clone(raw); wrongYear.releases.find((account) => account.year === 2020).sectorSumTolerance = 1;
  assert.ok(Verify.validateAccounts(wrongYear, registry).some((error) => error.includes('只允许容差 0')));
  const tooLarge = clone(raw); tooLarge.releases.find((account) => account.year === 2019).sectorSumTolerance = 2;
  assert.ok(Verify.validateAccounts(tooLarge, registry).some((error) => error.includes('只允许容差 1')));
});

test('forNational 拒绝地域和口径错配，直接 evaluate 要求官方链元数据完整', () => {
  assert.throws(() => Decoupling.forNational(economic, National.nationalAccount, { country: 'world', efBasis: 'production' }), /地域不一致/);
  assert.throws(() => Decoupling.forNational(economic, National.nationalAccount, { efBasis: 'deficit' }), /efBasis/);
  assert.throws(() => Decoupling.forNational(economic, () => ({ country: 'world', year: 2018, ef_production: { gha: 1, missing: [] }, ef_consumption: { gha: 1, missing: [] } }), { efBasis: 'production' }), /地域不一致/);
  assert.throws(() => Decoupling.forNational(economic, () => ({ year: 2018, ef_production: { gha: 1, missing: [] }, ef_consumption: { gha: 1, missing: [] } }), { efBasis: 'production' }), /地域不一致/);
  const link = { fromYear: 2018, toYear: 2019, baseYear: 2015, ratePct: 6, dataCutoffAt: economic.dataCutoffAt };
  assert.throws(() => Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 101 }], [link], { dataCutoffAt: economic.dataCutoffAt }), /缺少发布版本/);
  const baseLink = { fromYear: 2018, toYear: 2019, baseYear: 2015, ratePct: 6, releaseId: 'x', releaseStage: 'final', publishedAt: '2020-02-31', sourceId: 's', dataCutoffAt: economic.dataCutoffAt };
  assert.throws(() => Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 101 }], [baseLink], { dataCutoffAt: economic.dataCutoffAt }), /缺少发布版本/);
  assert.throws(() => Decoupling.evaluate([{ year: 2018, ef_gha: 100 }, { year: 2019, ef_gha: 101 }], [{ ...baseLink, publishedAt: '2026-12-17' }], { dataCutoffAt: economic.dataCutoffAt }), /晚于截止日/);
});
