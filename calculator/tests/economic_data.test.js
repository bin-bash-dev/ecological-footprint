'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const Build = require('../tools/build_economic.js');
const Verify = require('../tools/verify_economic.js');

const { economic, registry } = Build.loadInputs();
const baselines = require('../data/baselines_2026.json');
const generated = require('../src/economic_accounts.js');
const clone = (value) => JSON.parse(JSON.stringify(value));

test('经济数据包：来源、canonical、仓库哈希与生成文件全部通过', () => {
  const result = Verify.verifyFiles();
  assert.deepStrictEqual(result.errors, []);
  assert.strictEqual(result.canonicalAccounts.length, 7);
  assert.strictEqual(result.canonicalAccounts.find((account) => account.year === 2023).gdp.releaseStage, 'revised');
  assert.strictEqual(result.canonicalAccounts.find((account) => account.year === 2024).gdp.releaseStage, 'final');
});

test('经济版本选择：截止日含当日、输入乱序不影响结果、同日冲突停止', () => {
  assert.deepStrictEqual(Build.selectCanonicalAccounts(economic, '2024-01-17').map((account) => account.year), [2018, 2019, 2020, 2021, 2022]);
  assert.deepStrictEqual(Build.selectCanonicalAccounts(economic, '2024-01-18').map((account) => account.year), [2018, 2019, 2020, 2021, 2022, 2023]);
  assert.deepStrictEqual(Build.selectCanonicalAccounts(economic, '2024-12-27').map((account) => account.year), [2018, 2019, 2020, 2021, 2022, 2023]);
  assert.strictEqual(Build.selectCanonicalAccounts(economic, '2024-12-27').find((account) => account.year === 2023).gdp.releaseId, 'nbs-gdp-2023-revised-20241227');
  const reversed = clone(economic); reversed.releases.reverse();
  assert.deepStrictEqual(Build.selectCanonicalAccounts(reversed).map((account) => account.gdp.releaseId), Build.selectCanonicalAccounts(economic).map((account) => account.gdp.releaseId));
  const initial = clone(economic.releases[0]), revised = clone(economic.releases[1]), final = clone(economic.releases[2]), duplicate = clone(initial);
  duplicate.gdp.releaseId = 'same-day-old-conflict';
  const candidates = [initial, duplicate, revised], orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const order of orders) {
    const conflict = clone(economic); conflict.releases = [...order.map((index) => clone(candidates[index])), clone(final)];
    assert.throws(() => Build.selectCanonicalAccounts(conflict), /同日冲突/, `顺序 ${order.join(',')} 应失败`);
  }
});

test('经济价格边界：修订增速不沿用初值，现价金额不冒用 2020 基期', () => {
  const revised = generated.accounts.find((account) => account.year === 2023), final = generated.accounts.find((account) => account.year === 2024);
  assert.strictEqual(revised.gdp.constantGrowthRatePct, null);
  assert.strictEqual(revised.gdp.constantGrowthBaseYear, null);
  assert.ok(revised.missing.includes('gdp.constantGrowthRatePct'));
  assert.ok(revised.notes[0].includes('不得沿用初步核算的 5.2%'));
  assert.strictEqual(revised.gdp.baseYear, null);
  assert.strictEqual(final.gdp.priceMode, 'current');
  assert.strictEqual(final.gdp.baseYear, null);
  assert.strictEqual(final.gdp.constantGrowthRatePct, 5);
  assert.strictEqual(final.gdp.constantGrowthBaseYear, 2020);
  const nominalGrowthPct = (final.gdp.value / revised.gdp.value - 1) * 100;
  assert.strictEqual(nominalGrowthPct.toFixed(2), '4.16');
  assert.notStrictEqual(nominalGrowthPct, final.gdp.constantGrowthRatePct);
});

test('经济数据反例：产业合计错误和半套实际增速字段必须失败', () => {
  const badSum = clone(economic); badSum.releases[1].sectors[0].valueAdded_亿元 += 1;
  assert.ok(Verify.verifyData(badSum, registry, baselines).errors.some((error) => error.includes('三次产业合计')));
  const oldGrowth = clone(economic); oldGrowth.releases[1].gdp.constantGrowthRatePct = 5.2;
  assert.ok(Verify.verifyData(oldGrowth, registry, baselines).errors.some((error) => error.includes('实际增速与基期')));
  const staleMissing = clone(economic); staleMissing.releases[1].gdp.constantGrowthRatePct = 5.2; staleMissing.releases[1].gdp.constantGrowthBaseYear = 2020;
  assert.ok(Verify.verifyData(staleMissing, registry, baselines).errors.some((error) => error.includes('不得同时列入 missing')));
  const badSource = clone(registry); badSource.sources[1].publishedAt = '2024-12-26';
  assert.ok(Verify.verifyData(economic, badSource, baselines).errors.some((error) => error.includes('来源版本、发布日期或数据年不匹配')));
  const badCutoff = clone(registry); badCutoff.sources[0].dataCutoffAt = '2026-12-15';
  assert.ok(Verify.verifyData(economic, badCutoff, baselines).errors.some((error) => error.includes('dataCutoffAt 与经济包不一致')));
});

test('NEFBA 对照：2023 舍入差异入 reconciliation，2024 只保留估计总量', () => {
  const result = Verify.reconcileNefba(economic, baselines);
  assert.deepStrictEqual(result.errors, []);
  assert.strictEqual(result.reconciliation.length, 1);
  assert.ok(Math.abs(result.reconciliation[0].differences.consumptionIdentity + 0.01) < 1e-12);
  assert.strictEqual(result.missingByYear['2024'].length, 7);
  assert.strictEqual(baselines.china['2024'].efp_percapita, 3.47);
  assert.deepStrictEqual(baselines.china['2024'].efp_components_percapita, {});
  const backfilled = clone(baselines); backfilled.china['2024'].efp_components_percapita = clone(backfilled.china['2023'].efp_components_percapita);
  assert.ok(Verify.reconcileNefba(economic, backfilled).errors.some((error) => error.includes('不得从其他年份回填')));
  const badIdentity = clone(baselines); badIdentity.china['2023'].efc_components_percapita.crop += 0.01;
  assert.ok(Verify.reconcileNefba(economic, badIdentity).errors.some((error) => error.includes('消费≠生产+进口−出口')));
  const unknownSource = clone(economic); unknownSource.nefbaReference.sourceId = 'unknown';
  assert.ok(Verify.verifyData(unknownSource, registry, baselines).errors.some((error) => error.includes('NEFBA 来源不存在')));
  const noYears = clone(economic); noYears.nefbaReference.years = [];
  assert.ok(Verify.verifyData(noYears, registry, baselines).errors.some((error) => error.includes('years')));
  const noArtifacts = clone(registry); noArtifacts.sources.find((source) => source.id === 'nefba-2026-workbook').artifacts = [];
  assert.ok(Verify.verifyData(economic, noArtifacts, baselines).errors.some((error) => error.includes('必须绑定唯一 repository 文件')));
  const localOnly = clone(registry); localOnly.sources.find((source) => source.id === 'nefba-2026-baseline').artifacts[0].availability = 'local-only';
  assert.ok(Verify.verifyData(economic, localOnly, baselines).errors.some((error) => error.includes('必须绑定唯一 repository 文件')));
});

test('经济 UMD：CommonJS 与浏览器全局一致，生成确定且不携带本地附件路径', () => {
  const expected = Build.buildPayload(economic, registry);
  assert.deepStrictEqual(generated, expected);
  const source = fs.readFileSync(Build.OUTPUT, 'utf8'), sandbox = {};
  vm.runInNewContext(source, sandbox);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.EF.economicAccounts)), generated);
  assert.strictEqual(source, Build.render(economic, registry));
  assert.ok(!source.includes('docs/research/'));
  assert.ok(!source.includes('"artifacts"'));
});

test('经济来源哈希：仓库文件篡改失败，本地论文缺席只警告', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ef-economic-')), file = path.join(directory, 'artifact.txt');
  try {
    fs.writeFileSync(file, 'original');
    const changed = { sources: [{ id: 'changed', artifacts: [{ availability: 'repository', path: 'artifact.txt', sha256: '0'.repeat(64) }] }] };
    assert.ok(Verify.verifyArtifacts(changed, directory).errors.some((error) => error.includes('SHA-256 不匹配')));
    const localOnly = { sources: [{ id: 'local', artifacts: [{ availability: 'local-only', path: 'missing.pdf', sha256: '0'.repeat(64) }] }] };
    const result = Verify.verifyArtifacts(localOnly, directory);
    assert.deepStrictEqual(result.errors, []);
    assert.strictEqual(result.warnings.length, 1);
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(directory);
  }
});
