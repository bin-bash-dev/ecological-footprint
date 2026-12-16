'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { calculate, compare, shenzhen2023 } = require('../src/core/environmental.js');

test('深圳用水量/本地水资源总量可从五类用水和扣重水资源量复算，允许超过 100%', () => {
  const { water } = calculate(shenzhen2023());
  assert.equal(water.name, '用水量/本地水资源总量');
  assert.equal(water.source, 'https://swj.sz.gov.cn/xxgk/zfxxgkml/szswgk/tjsj/swjcsj/content/post_11813427.html');
  assert.deepEqual([water.year, water.region, water.unit], [2023, '深圳市（未含深汕）', '万立方米']);
  assert.deepEqual([water.numerator, water.denominator], [219396.14, 209955.02]);
  const use = 87506.61 + 43509.55 + 63506.74 + 4645.93 + 20227.31;
  const resources = 209687.47 + 43812.42 - 43544.87;
  assert.ok(Math.abs(water.ratio - use / resources) < 1e-12);
  assert.equal((100 * water.ratio).toFixed(2), '104.50');
  assert.equal(water.direction, 'higher-pressure');
});

test('全市 AQI 优良日除以有效监测日，与公报公布的年比例一致', () => {
  const { air } = calculate(shenzhen2023());
  assert.equal(air.source, 'https://www.sz.gov.cn/zfgb/2024/gb1335/content/post_11350067.html');
  assert.deepEqual([air.year, air.region, air.unit], [2023, '深圳市（公报全市监测范围）', '天']);
  assert.deepEqual([air.numerator, air.denominator], [357, 365]);
  assert.equal(air.ratio, 357 / 365);
  assert.equal((100 * air.ratio).toFixed(1), '97.8');
  assert.equal(air.direction, 'higher-quality');
});

test('任一分母缺失或无效时只阻止对应结果，合法零分子保留', () => {
  const { water, air } = shenzhen2023();
  for (const value of [undefined, null, 0, -1, NaN, Infinity, '365']) {
    const a = calculate({ water: { ...water, totalResources: value }, air });
    assert.equal(a.water.ratio, null);
    assert.ok(a.water.missing.includes('totalResources'));
    assert.equal(a.air.ratio, 357 / 365);
    const b = calculate({ water, air: { ...air, validDays: value } });
    assert.equal(b.air.ratio, null);
    assert.ok(b.air.missing.includes('validDays'));
    assert.equal(b.water.ratio, 219396.14 / 209955.02);
  }
  assert.equal(calculate({ water: { ...water, use: 0 } }).water.ratio, 0);
  assert.equal(calculate({ air: { ...air, goodDays: 0 } }).air.ratio, 0);
});

test('不从默认样本、错误单位、排放量或浓度补齐缺测', () => {
  const { water, air } = shenzhen2023();
  assert.equal(calculate({ water }).air.ratio, null);
  assert.equal(calculate({ air }).water.ratio, null);
  for (const patch of [{ source: '' }, { year: null }, { region: null }, { method: '' }, { unit: '吨' }, { use: null }]) {
    assert.equal(calculate({ water: { ...water, ...patch } }).water.ratio, null);
  }
  for (const goodDays of [null, -1, 2.5, 366]) {
    const result = calculate({ air: { ...air, goodDays, emissionsTonnes: 32, concentration: 12 } });
    assert.equal(result.air.ratio, null);
  }
  assert.equal(calculate({ air: { ...air, validDays: 366 } }).air.ratio, null);
});

test('必要元数据的 missing 标记按缺项处理，合法文字保留', () => {
  const sample = shenzhen2023();
  for (const key of ['water', 'air']) {
    for (const field of ['region', 'source', 'method']) {
      for (const value of ['missing', ' MiSsInG ']) {
        const result = calculate({ [key]: { ...sample[key], [field]: value } })[key];
        assert.equal(result.ratio, null);
        assert.deepEqual(result.missing, [field]);
      }
    }
  }
  const water = { ...sample.water, source: 'https://example.org/missing-data' };
  assert.equal(calculate({ water }).water.ratio, sample.water.use / sample.water.totalResources);
});

test('监测口径为 missing 时保留单年值并阻止跨年比较', () => {
  const { air } = shenzhen2023();
  const pair = (a, b) => compare(
    { air: { ...air, monitoringBasis: a } },
    { air: { ...air, year: 2024, source: '模拟空气', monitoringBasis: b } }
  ).air;
  for (const result of [pair('missing', 'missing'), pair('站网 A', ' MISSING '), pair('Missing', '站网 A')]) {
    assert.deepEqual(result.missing, ['unknown-monitoring']);
    assert.equal(result.delta, null);
    assert.equal(result.before.ratio, 357 / 365);
    assert.equal(result.after.ratio, 357 / 365);
  }
  assert.equal(pair('missing-day rule', 'missing-day rule').delta, 0);
});

test('跨年分别检查监测方法、地域和年序，保留单年值及其他可比指标', () => {
  const sample = shenzhen2023();
  const next = {
    water: { ...sample.water, year: 2024, source: '模拟水量', use: 100 },
    air: { ...sample.air, year: 2024, source: '模拟空气', validDays: 366 }
  };
  const unknown = compare(sample, next);
  assert.deepEqual(unknown.air.missing, ['unknown-monitoring']);
  assert.equal(unknown.air.delta, null);
  assert.ok(unknown.water.delta < 0);
  sample.air.monitoringBasis = '模拟站网 A';
  next.air.monitoringBasis = '模拟站网 B';
  const changed = compare(sample, next);
  assert.deepEqual(changed.air.missing, ['monitoring-change']);
  assert.equal(changed.air.delta, null);
  assert.equal(changed.air.before.ratio, 357 / 365);
  assert.equal(changed.air.after.ratio, 357 / 366);
  next.air.monitoringBasis = sample.air.monitoringBasis;
  next.water.region = '含深汕';
  assert.equal(compare(sample, next).air.delta, 357 / 366 - 357 / 365);
  assert.deepEqual(compare(sample, next).water.missing, ['region-change']);
  next.air.method = '模拟：改用一级天数';
  assert.deepEqual(compare(sample, next).air.missing, ['method-change']);
  assert.deepEqual(compare(sample, sample).water.missing, ['year-order']);
  assert.equal(compare(sample, {}).water.after.ratio, null);
});

test('传统脚本在无 DOM 环境挂载 EF.core.environmental', () => {
  const self = { EF: { core: {} } };
  vm.runInNewContext(readFileSync(require.resolve('../src/core/environmental.js'), 'utf8'), { self });
  const service = self.EF.core.environmental;
  assert.equal(service.calculate(service.shenzhen2023()).air.ratio, 357 / 365);
});
