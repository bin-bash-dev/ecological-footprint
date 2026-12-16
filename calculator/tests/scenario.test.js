'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Scenario = require('../src/core/scenario.js');
const National = require('../src/core/national.js');
const Intensity = require('../src/core/footprint_intensity.js');
const Scale = require('../src/core/scale.js');
const Exporter = require('../src/export_service.js');
const data = require('../src/economic_accounts.js');
const country = () => Intensity.attachEconomic(National.nationalAccount(), data);
const base = () => country().economic.consumption;
const unchanged = { gdpDeltaPct: 0, efDeltaPct: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} ≠ ${b}`);

test('同年试算可同时出现强度下降、总量超限，保留发布版本和约束证据', () => {
  const run = Scenario.evaluate(base(), { gdpDeltaPct: 5, efDeltaPct: 2, maxTotalEfIncreasePct: 1 });
  assert.equal(run.validationStatus, 'unverified');
  assert.equal(run.violations.length, 1);
  assert.deepEqual(run.constraintEvidence, [{ key: 'maxTotalEfIncreasePct', value: 1, unit: '%', year: 2023, source: 'user-assumption' }]);
  assert.equal(run.evidence.gdpReleaseId, base().gdpReleaseId);
  assert.equal(run.evidence.accountEdition, 'NEFBA 2026');
  assert.equal(run.baseline.gdp_亿元, 1294272);
  near(run.scenario.gdp_亿元, 1358985.6);
  near(run.scenario.ef_gha, 5291573420.478);
  near(run.result.intensityDeltaPct, (1.02 / 1.05 - 1) * 100);
  assert.equal(run.scenario.bc_gha, run.baseline.bc_gha);
  assert.equal(run.result.efDelta_gha, run.result.deficitDelta_gha);
});

test('空调整、缺失和非法百分比不会变成零或非有限结果', () => {
  for (const input of [undefined, null, {}, { efDeltaPct: 0 }, { gdpDeltaPct: 0 },
    ...[NaN, Infinity, null, '', '5', -100, Number.MAX_VALUE].map((gdpDeltaPct) => ({ ...unchanged, gdpDeltaPct })),
    ...[NaN, -101, null, Number.MAX_VALUE].map((efDeltaPct) => ({ ...unchanged, efDeltaPct })),
    ...[-101, '0', Infinity].map((maxTotalEfIncreasePct) => ({ ...unchanged, maxTotalEfIncreasePct }))]) {
    const run = Scenario.evaluate(base(), input);
    assert.equal(run.validationStatus, 'invalid'); assert.ok(run.errors.length);
    assert.equal(run.scenario, null); assert.equal(run.result, null);
  }
});

test('显式零变化、未设上限与未超限均不代表独立验证通过', () => {
  const run = Scenario.evaluate(base(), unchanged);
  assert.deepEqual(run.scenario, run.baseline);
  assert.equal(run.result.intensityDeltaPct, 0);
  assert.equal(run.constraints.maxTotalEfIncreasePct, null);
  assert.deepEqual(run.constraintEvidence, []);
  assert.equal(run.validationStatus, 'unverified');
  for (const rate of [-100, -5, 0, 0.1, 2, 50]) {
    const same = Scenario.evaluate(base(), { gdpDeltaPct: 0, efDeltaPct: rate, maxTotalEfIncreasePct: rate });
    assert.equal(same.validationStatus, 'unverified'); assert.deepEqual(same.violations, []);
  }
});

test('基准、假设不被修改，多次应用不累乘，结果不能充当年度基准', () => {
  const side = base(), original = structuredClone(side), options = Object.freeze({ gdpDeltaPct: 10, efDeltaPct: -20 });
  const first = Scenario.evaluate(side, options);
  assert.deepEqual(Scenario.evaluate(side, options), first);
  assert.deepEqual(side, original);
  assert.equal(Scenario.evaluate(first.scenario, options).validationStatus, 'invalid');
  first.baseline.gdp_亿元 = 1; first.changes.efDeltaPct = 1;
  assert.deepEqual(side, original); assert.equal(options.efDeltaPct, -20);
});

test('拒绝日值、错年、错价、生产口径、未覆盖项和过期发布版本', () => {
  const c = country(), s = c.economic.consumption;
  for (const side of [null, c.economic.production, Scale.present(c, 'day').display.economic.consumption,
    ...[{ year: 2022 }, { regionId: 'city' }, { aggregation: 'per-capita' }, { priceMode: 'constant' },
      { sectorId: '01' }, { accountEdition: 'other' }, { gdpReleaseId: 'initial' }, { dataCutoffAt: null }, { missing: ['ef'] },
      { inputs: { ...s.inputs, bc_gha: null } }, { coverage: { ...s.coverage, ef: false } }].map((patch) => ({ ...s, ...patch }))]) {
    assert.equal(Scenario.evaluate(side, unchanged).validationStatus, 'invalid');
  }
});

test('产业、就业、能耗与投资参数不能被静默忽略', () => {
  for (const extra of [{ sectorId: '01' }, { changes: [{ sectorId: '01' }] }, { maxSectorShiftPct: 1 },
    { minEmployment: 0 }, { maxInvestment: 1 }, { maxEnergy: 2 }, { constraints: {} }, { gdpDeltaPct: { sectorId: '01' } }]) {
    assert.equal(Scenario.evaluate(base(), { ...unchanged, ...extra }).validationStatus, 'invalid');
  }
});

test('足迹可降至零，赤字跨零只报绝对变化和两端状态', () => {
  const run = Scenario.evaluate(base(), { gdpDeltaPct: 0, efDeltaPct: -100 });
  assert.equal(run.scenario.ef_gha, 0); assert.equal(run.scenario.intensity_ghaPer10kCNY, 0);
  assert.equal(run.result.baselineDeficitStatus, 'deficit'); assert.equal(run.result.scenarioDeficitStatus, 'surplus');
  assert.equal(run.result.deficitDelta_gha, -run.baseline.ef_gha);
  assert.ok(!('deficitDeltaPct' in run.result));
  const reverse = Scenario.compare(run.scenario, run.baseline);
  assert.equal(reverse.efDeltaPct, null); assert.equal(reverse.intensityDeltaPct, null);
  assert.equal(reverse.scenarioDeficitStatus, 'deficit');
  const zero = Scenario.compare({ ...run.scenario, gdp_亿元: 0, deficit_gha: 0, deficitStatus: 'balance' }, run.baseline);
  assert.equal(zero.gdpDeltaPct, null); assert.equal(zero.deficitDelta_gha, run.baseline.deficit_gha);
  const incomplete = Scenario.compare(run.baseline, { ...run.scenario, ef_gha: null });
  assert.equal(incomplete.efDelta_gha, null); assert.equal(incomplete.efDeltaPct, null);
  assert.ok(!('deficitDeltaPct' in zero));
});

test('年平均日展示和 JSON 导出保留同一份已应用年度情景', () => {
  const result = country(), input = { scenario: { ...unchanged, maxTotalEfIncreasePct: -5 } };
  const run = Scenario.evaluate(result.economic.consumption, input.scenario);
  result.economic.scenario = run;
  assert.deepEqual(Scale.present(result, 'day').display.economic.scenario, run);
  const out = Exporter.buildPayload({ kind: 'regional', entry: { result, input } }, 'test');
  assert.deepEqual(out.result.economic.scenario, run);
  assert.deepEqual(out.input.scenario, input.scenario);
  input.scenario.gdpDeltaPct = 77; run.violations.length = 0;
  assert.equal(out.input.scenario.gdpDeltaPct, 0); assert.equal(out.result.economic.scenario.violations.length, 1);
});
