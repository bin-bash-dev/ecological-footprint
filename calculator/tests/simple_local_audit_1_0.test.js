'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Simple = require('../src/core/simple.js');
const LocalAccounts = require('../src/local_accounts.js');
const SimpleUI = require('../src/simple_regional_ui.js');
const Params = require('../src/params.js');
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≠ ${expected}`);

test('长汀按当地活动量校正全国账户，不叠加当地生产小计，校正倍数可由参数库重算', () => {
  const result = Simple.regional({ city: 'changting', year: 2003 });
  assert.strictEqual(result.accounting.basis, 'national-account-local-adjusted'); assert.strictEqual(result.ef.basis, 'local-adjusted');
  const v = Params.value, { lands, energy, params } = result.local_intensity;
  const energyPerKWh = v('city.longyan.2005.energy_per_gdp') / v('city.longyan.2005.electricity_per_gdp');
  const nationalEnergy = v('national.2003.energy_total') / v('national.2003.population');
  near(lands.carbon.ratio, v('county.changting.2003.electricity_total') * energyPerKWh / v('county.changting.2003.population') / nationalEnergy, 1e-12);
  assert.strictEqual(v('county.changting.2003.population_town') + v('county.changting.2003.population_rural'), v('county.changting.2003.population'), '城乡人口分项必须与总人口一致');
  assert.strictEqual(lands.carbon.proxyYear, 2005);
  assert.ok(lands.carbon.method.includes('2005') && lands.carbon.method.includes('代理 2003 年'));
  const townShare = v('county.changting.2003.population_town') / (v('county.changting.2003.population_town') + v('county.changting.2003.population_rural')), nationalTownShare = v('national.2003.population_town') / v('national.2003.population');
  const localFish = v('county.changting.2003.food.town.fish') * townShare + v('province.fujian.2003.food.rural.fish') * (1 - townShare);
  const nationalFish = v('national.2003.food.town.fish') * nationalTownShare + v('national.2003.food.rural.fish') * (1 - nationalTownShare);
  near(lands.fishing.ratio, localFish / nationalFish, 1e-12);
  near(result.ef.percapita_by_land.built, result.bc.gha_by_land.built / result.residents, 1e-6);
  assert.deepStrictEqual([lands.forest.ratio, lands.forest.basis], [1, 'national'], '没有当地木材消费时沿用全国人均值');
  near(result.ef.per_capita, 1.0333, 1e-4); near(result.national_reference.per_capita, 1.9223, 1e-4);
  assert.strictEqual(result.national_reference.role, 'reference');
  assert.ok(result.ef.label.includes('估算') && result.balance.label.includes('估算'));
  assert.ok(!Object.values(result.labels).some((label) => label.includes('低可信度')), '界面估算标签不再使用低可信度措辞');
  assert.ok(result.base.label.includes('当地活动量校正基础') && !result.base.label.includes('全国账户'));
  assert.ok(result.personal.label.includes('按当地校正倍数缩放'));
  assert.ok(result.estimates.some((note) => note.includes('龙岩 2005 年')));
  assert.ok(result.estimates.some((note) => note.includes('50 户调查样本') && note.includes('农村肉类仅有现金购买量')));
  assert.ok(!result.estimates.some((note) => note.includes('整链补缺') || note.includes('作用于同年全国基准')), '当地校正不得复用全国整链补缺的说明');
  const coalUpper = v('county.changting.2003.industrial_exhaust') / 9000, coalLower = v('county.changting.2003.industrial_so2_listed') * 1000 / 16;
  const knownEnergy = v('county.changting.2003.electricity_total') * 0.00037 + v('county.changting.2003.residential_coal') * 0.7143 + (v('county.changting.2003.gasoline_sales') + v('county.changting.2003.diesel_sales') + v('county.changting.2003.kerosene_sales')) * 1.46 + v('county.changting.2003.lpg_supply') * 1.7143;
  const impliedIndustrialCoal = (energy.total_tce - knownEnergy) / 0.7143;
  assert.ok(impliedIndustrialCoal > coalLower && impliedIndustrialCoal < coalUpper, '推算的工业用煤应落在县志环保数据给出的上下限之间');
  assert.ok(params.every((id) => Params.get(id).confidence !== 'missing' && Params.get(id).url));
  const orchard = LocalAccounts.get('changting', 2003).areaEstimates.orchard.inputs.map((item) => item.value);
  assert.deepStrictEqual(orchard, [v('county.changting.2003.area.fruit'), v('county.changting.2003.area.tea')]);
  assert.deepStrictEqual([Simple.regional({ city: 'fujian', year: 2010 }).local_intensity, Simple.regional({ city: 'sanming', year: 2020 }).ef.basis], [null, 'national-fill']);
  assert.ok(Math.abs(result.ef.gha - result.base.gha - result.personal.gha) < 0.0002);
  assert.ok(result.local_account.scopes.find((scope) => scope.id === 'production-bio').known_gha > 0);
  assert.ok(result.local_account.scopes.find((scope) => scope.id === 'production-bio').missing.some((key) => key.includes('油料')));
  assert.strictEqual(result.bc.per_capita_deducted, 0.9515); assert.strictEqual(result.balance.status, 'deficit');
  const orchardEstimate = result.estimates.find((note) => note.includes('园地面积 15046.67 公顷为估算值'));
  assert.ok(orchardEstimate.includes('数据年 2003') && orchardEstimate.includes('中等可信度') && orchardEstimate.includes('板栗'));
  const chestnutOverlap = 5540 * result.bc.base_factor_by_land.crop * 0.88 / result.residents;
  assert.ok(result.ef.per_capita > result.bc.per_capita_deducted - chestnutOverlap, '即使扣除可能与林地重叠的板栗，赤字方向仍不变');
  for (const { id, years } of Simple.CITY_OPTIONS) for (const year of years) {
    const regional = Simple.regional({ city: id, year });
    assert.deepStrictEqual(regional.bc.missing, [], `${id} ${year} 承载力不得留空`);
    assert.ok(regional.charts.supply_demand.every((item) => Number.isFinite(item.bc)));
  }
});

test('三明人口时点与园地包含关系进入实际承载力', () => {
  const selected2020 = Simple.cityYear('sanming', 2020);
  assert.strictEqual(selected2020.population, 2490000); assert.strictEqual(selected2020.localRecord.population.timePoint.value, 2486450);
  const selected2023 = Simple.cityYear('sanming', 2023);
  assert.strictEqual(selected2023.areas.orchard, undefined); assert.strictEqual(selected2023.areas.crop, 164322.42 + 63285.33);
  const result = Simple.regional({ city: 'sanming', year: 2023, policy: { ecoRestorePct: 20 } });
  assert.ok(Math.abs(result.bc.gha_by_land.crop - selected2023.areas.crop * result.bc.effective_factor_by_land.crop) < 0.001);
  assert.ok(result.bc.estimatedAreas.includes('fishing')); assert.ok(result.local_account.unmodelledAreas.some((row) => row.id === 'wetland'));
});

test('完整当地消费账户自动退出全国补缺且不与全国量相加', () => {
  const record = JSON.parse(JSON.stringify(LocalAccounts.get('changting', 2003))), percapita_by_land = { crop: 0.1, forest: 0.2, grazing: 0.3, fishing: 0.4, built: 0.5, carbon: 0.6 };
  record.consumption = { complete: true, source: '合成完整账户测试', percapita_by_land };
  const result = Simple.regional({ city: 'changting', year: 2003, localAccount: record });
  assert.strictEqual(result.accounting.basis, 'local-consumption-account'); assert.strictEqual(result.ef.basis, 'local');
  assert.strictEqual(result.base, null); assert.strictEqual(result.personal, null); assert.strictEqual(result.national_reference.role, 'reference');
  assert.ok(Math.abs(result.ef.gha - 2.1 * 492370) < 0.001);
  assert.strictEqual(result.local_account.complete, true);
  assert.strictEqual(result.charts.energy.length, 0);
  assert.strictEqual(SimpleUI.fillParts(result), null, '完整当地账户没有全国补缺的 base/personal 时不得读取 gha');
  assert.ok(SimpleUI.fillParts(Simple.regional({ city: 'changting', year: 2003 })), '普通补缺结果仍保留城市基础与个人部分');
});

test('地方数据生成文件保持同步', () => {
  assert.strictEqual(LocalAccounts.records.length, 4); assert.strictEqual(LocalAccounts.get('sanming', 2023).areas.orchard, 63285.33);
});
