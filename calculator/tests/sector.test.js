'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { LANDS } = require('../src/core/land.js');
const { calculate } = require('../src/core/sector.js');

const lands = n => Object.fromEntries(LANDS.map(k => [k, n]));
function city(a = 2000) {
  const scope = { regionId: 'demo', year: 2020, footprintBasis: 'production', accountEdition: 'synthetic' };
  const sectors = ['A', 'B'].map(sectorId => ({ sectorId, valueAdded_亿元: 1 }));
  const account = { year: 2020, region: { id: 'demo' }, classification: 'demo', aggregation: 'total', sectors,
    gdp: { value: 2, unit: '亿元', currency: 'CNY', priceMode: 'current', baseYear: null } };
  const footprint = { ...scope, byLand_gha: lands(10000) };
  const evidence = { ...scope, classification: 'demo', priceMode: 'current', baseYear: null, source: 'synthetic',
    method: 'independent', estimated: false, doubleCountingCheck: 'disjoint', conflicts: [], unallocatedWeight: lands(0),
    rows: [{ sectorId: 'A', direct_gha: lands(a) }, { sectorId: 'B', direct_gha: lands(10000 - a) }] };
  return { account, footprint, evidence };
}

function matrix() {
  const input = city();
  const e = input.evidence;
  e.method = 'input-output';
  e.io = { year: 2020, classification: 'demo', priceMode: 'current', baseYear: null,
    tableVersion: 'demo2020', matrixId: 'M', directVectorId: 'V', auditSource: 'synthetic',
    imports: 'excluded', exports: 'included', adjustment: 'identity', finalDemand: 'all', upstreamBasis: 'excluding-direct' };
  e.unallocatedWeight = lands(0.1);
  e.rows = [{ sectorId: 'A', directWeight: lands(0.2), upstreamWeight: lands(0.1) },
    { sectorId: 'B', directWeight: lands(0.4), upstreamWeight: lands(0.2) }];
  return input;
}

test('同为 3 gha/万元的城市，产业强度和生产率可以不同', () => {
  for (const [a, expected] of [[2000, [1.2, 4.8]], [7000, [4.2, 1.8]]]) {
    const input = city(a);
    const result = calculate(input);
    assert.deepEqual(result.sectors.map(s => s.intensity_ghaPer10kCny), expected);
    assert.equal(result.sectors[0].productivity_10kCnyPerGha, 10000 / (a * 6));
    assert.equal(result.sectors[0].upstream_gha, null);
    assert.equal(result.sectors.reduce((v, s) => v + s.footprint_gha, 0) / 20000, 3);
    assert.equal(result.coverage, 1);
    assert.deepEqual(input, city(a));
  }
});

test('六类逐类守恒，覆盖率按 gha 加权，直接与纯上游只计一次', () => {
  const input = matrix();
  input.footprint.byLand_gha.crop = 50000;
  input.evidence.rows[1].directWeight.crop = 0.2;
  input.evidence.unallocatedWeight.crop = 0.3;
  const result = calculate(input);
  for (const k of LANDS) {
    const land = result.byLand[k];
    assert.ok(Math.abs(land.assignedWeight + land.unallocatedWeight - 1) < 1e-12);
  }
  assert.equal(result.sectors[0].direct_gha, 20000);
  assert.equal(result.sectors[0].upstream_gha, 10000);
  assert.equal(result.sectors[0].footprint_gha, 30000);
  assert.equal(result.unallocated_gha, 20000);
  assert.equal(result.sectors.reduce((n, s) => n + s.footprint_gha, result.unallocated_gha), 100000);
  assert.ok(Math.abs(result.coverage - 0.8) < 1e-12);
});

test('拒绝循环分配、错年、重复、权重异常、未审计和上游含直接部分', () => {
  for (const change of [
    e => { e.method = 'value-added-share'; }, e => { e.year++; }, e => { e.classification = 'other'; },
    e => { delete e.io.auditSource; }, e => { e.io.year--; }, e => { e.io.priceMode = 'constant'; },
    e => { e.rows[0].sectorId = 'B'; }, e => { e.conflicts.push('overlap'); },
    e => { e.rows[0].direct_gha = lands(0); }, e => { e.io.upstreamBasis = 'including-direct'; },
    e => { e.estimated = true; }, e => { delete e.io.imports; }, e => { delete e.doubleCountingCheck; },
    e => { e.unallocatedWeight.crop = -0.1; e.rows[0].directWeight.crop += 0.2; },
    e => { e.rows[0].directWeight.crop += 0.01; e.rows[0].directWeight.carbon -= 0.01; },
    e => { delete e.rows[0].upstreamWeight.carbon; }, e => { e.rows[0].directWeight.crop = NaN; }
  ]) {
    const input = matrix();
    change(input.evidence);
    const result = calculate(input);
    assert.equal(result.coverage, null);
    assert.equal(result.sectors[0].footprint_gha, null);
    assert.ok(result.missing.length);
  }
});

test('必要凭据拒绝 missing 占位符，保留合法来源原文', () => {
  const ioFields = ['tableVersion', 'matrixId', 'directVectorId', 'imports', 'exports', 'adjustment', 'finalDemand', 'auditSource'];
  for (const key of ['source', 'doubleCountingCheck', ...ioFields]) {
    const io = ioFields.includes(key);
    for (const placeholder of ['missing', '  MiSsInG\t']) {
      const input = io ? matrix() : city();
      const target = io ? input.evidence.io : input.evidence;
      target[key] = placeholder;
      const result = calculate(input);
      assert.deepEqual(result.missing, [io ? 'io' : 'evidence'], key);
      assert.equal(result.coverage, null);
      assert.equal(result.sectors[0].footprint_gha, null);
      assert.equal(result.sectors[0].intensity_ghaPer10kCny, null);
      assert.equal(result.sectors[0].productivity_10kCnyPerGha, null);
      assert.equal(result.sectors[0].valueAddedShare, 0.5);
    }
  }
  const input = matrix();
  input.evidence.source = ' Missing values checked ';
  assert.equal(calculate(input).source, ' Missing values checked ');
});

test('缺证据时仅保留产出占比，不推算足迹或产能', () => {
  const { account } = city();
  const result = calculate({ account });
  assert.equal(result.coverage, null);
  assert.equal(result.unallocated_gha, null);
  assert.equal(result.sectors[0].valueAddedShare, 0.5);
  assert.equal(result.sectors[0].capacityUtilization, null);
  assert.equal(result.sectors[0].intensity_ghaPer10kCny, null);
  assert.equal(result.sectors[0].productivity_10kCnyPerGha, null);
});

test('产量与产能同产品、同单位、同年且有来源时独立核算', () => {
  const { account } = city();
  const actualOutput = { product: '纸', unit: '吨', year: 2020, value: 80, source: 'demo' };
  const rate = patch => {
    account.sectors[0].capacity = { actualOutput, designCapacity: { ...actualOutput, value: 100, ...patch } };
    return calculate({ account }).sectors[0].capacityUtilization;
  };
  assert.equal(rate({}), 0.8);
  for (const patch of [{ value: 0 }, { value: null }, { unit: 'kg' }, { product: '木' }, { year: 2019 }, { source: '' }]) {
    assert.equal(rate(patch), null);
  }
});

test('独立 EF 明确为零可算强度，缺地类不可补零，缺增加值不影响 EF', () => {
  const input = city(0);
  input.account.sectors[1].valueAdded_亿元 = null;
  const [a, b] = calculate(input).sectors;
  assert.equal(a.intensity_ghaPer10kCny, 0);
  assert.equal(a.productivity_10kCnyPerGha, null);
  assert.equal(b.footprint_gha, 60000);
  assert.equal(b.intensity_ghaPer10kCny, null);
  assert.equal(b.valueAddedShare, null);
  delete input.evidence.rows[0].direct_gha.forest;
  assert.equal(calculate(input).coverage, null);
});

test('独立生产归属保留未分配量，拒绝超量及口径冲突', () => {
  const input = city();
  input.evidence.rows[0].direct_gha = lands(1000);
  input.evidence.unallocatedWeight = lands(0.1);
  const result = calculate(input);
  assert.equal(result.coverage, 0.9);
  assert.equal(result.sectors.reduce((n, s) => n + s.footprint_gha, result.unallocated_gha), 60000);
  for (const key of LANDS) assert.equal(result.byLand[key].assignedWeight + result.byLand[key].unallocatedWeight, 1);
  for (const change of [
    x => { x.evidence.rows[0].direct_gha.crop += 0.005; },
    x => { x.evidence.footprintBasis = x.footprint.footprintBasis = 'consumption'; },
    x => { x.evidence.accountEdition = 'other'; }, x => { x.evidence.regionId = 'other'; }
  ]) {
    const invalid = city();
    change(invalid);
    assert.equal(calculate(invalid).coverage, null);
  }
});

test('零总量不产生覆盖率，残留的历史值与非法基期不可用', () => {
  const input = city(0);
  input.evidence.rows[1].direct_gha = lands(0);
  input.footprint.byLand_gha = lands(0);
  assert.equal(calculate(input).coverage, null);
  assert.equal(calculate(input).sectors[1].footprint_gha, 0);
  input.account.status = 'missing';
  assert.equal(calculate(input).sectors[0].valueAddedShare, null);
  delete input.account.status;
  input.account.gdp.priceMode = 'constant';
  input.account.gdp.baseYear = 2021;
  assert.equal(calculate(input).sectors[0].valueAddedShare, null);
});

test('传统脚本按依赖顺序加载可使用 EF.core.sector', () => {
  const vm = require('node:vm'), fs = require('node:fs');
  const sandbox = vm.createContext({});
  for (const name of ['land', 'economic_account', 'sector']) {
    vm.runInContext(fs.readFileSync(require.resolve(`../src/core/${name}.js`), 'utf8'), sandbox);
  }
  assert.equal(sandbox.EF.core.sector.calculate(city()).coverage, 1);
});
