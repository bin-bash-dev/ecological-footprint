'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Simple = require('../src/core/simple.js');
const Lab = require('../src/core/classroom_lab.js');
const PersonalUI = require('../src/simple_personal_ui.js');
const ClassroomUI = require('../src/classroom_lab_ui.js');
const RegionalUI = require('../src/simple_regional_ui.js');
const source = (file) => fs.readFileSync(path.join(__dirname, '..', 'src', file), 'utf8');

test('简略界面在 Node 中只导出纯函数，挂载需要浏览器 DOM', () => {
  assert.equal(typeof PersonalUI.mount, 'function');
  assert.equal(typeof ClassroomUI.mount, 'function');
  assert.equal(typeof RegionalUI.mount, 'function');
  assert.throws(() => PersonalUI.mount({}), /需要浏览器 DOM/);
  assert.throws(() => ClassroomUI.mount({}), /需要浏览器 DOM/);
  assert.throws(() => RegionalUI.mount({}), /需要浏览器 DOM/);
  assert.equal(PersonalUI.SAVE_KEY, 'simplePersonal');
  assert.equal(RegionalUI.SAVE_KEY, 'simpleRegional');
  assert.equal(ClassroomUI.SAVE_KEY, 'classroomLab');
  assert.deepEqual(ClassroomUI.STEPS.map((step) => step.id), ['diet', 'power', 'combined']);
});

test('简略个人食堂保留五项，素菜与海鲜分别对应 vegetables 与 fish', () => {
  assert.deepEqual(Object.keys(PersonalUI.FOOD_LABELS), Simple.PERSONAL_FOOD_KEYS);
  assert.deepEqual(Object.values(PersonalUI.FOOD_LABELS), ['主食', '素菜', '水果', '畜肉', '海鲜']);
  assert.deepEqual(Object.keys(PersonalUI.FOOD_INDICATORS), Simple.PERSONAL_FOOD_KEYS);
  assert.match(PersonalUI.FOOD_INDICATOR_NOTE, /主食＝粮食（原粮，含谷物、薯类、豆类）；素菜＝蔬菜及食用菌；水果＝鲜瓜果；畜肉＝肉类.*；海鲜＝水产品/);
  assert.match(PersonalUI.foodText('vegetables', 1), /^1\.0 倍 · 约 \d+ 克\/天$/);
  assert.equal(PersonalUI.overshootText(150), '若人人如此，地球超载日约在 5 月 30 日');
  assert.equal(PersonalUI.overshootText(null), '地球超载日：—');
});

test('简略个人恢复保留七个可见键，空存档与课堂 schema2 不生成虚假旧报告', () => {
  const { input, error } = PersonalUI.restore({ grain: 1.23, meat: 2, area: 'rural', poultry: 3, distanceKm: 20, commute: 'bus', monthlyKWh: 300 });
  assert.equal(error, undefined);
  assert.deepEqual(Object.keys(input), Simple.PERSONAL_INPUT_KEYS);
  assert.deepEqual([input.grain, input.meat, input.commute], [1.2, 2, 'bus']);
  assert.deepEqual(PersonalUI.restore({ input }).input, input, '兼容 { input } 包装');
  assert.equal(Simple.personal(input).input.area, 'urban');
  assert.match(PersonalUI.restore({ vegetables: 9 }).error, /已恢复默认值/);
  const empty = PersonalUI.restore(null).input;
  assert.deepEqual(PersonalUI.restore({}).input, empty);
  assert.equal(PersonalUI.restore({}).hasSaved, false);
  assert.deepEqual(PersonalUI.restore({ schema: 2, profileId: 'female', revealed: true }).input, empty);
  assert.equal(PersonalUI.restore({ schema: 2, profileId: 'female' }).hasSaved, false);
  assert.equal(PersonalUI.restore({ input: { schema: 2, profileId: 'female' } }).hasSaved, false);
  assert.deepEqual(PersonalUI.restore({ input: { schema: 2, profileId: 'female' } }).input, empty);
});

test('课堂恢复升级旧男女存档，旧三步问卷明确重新开始', () => {
  const legacy = ClassroomUI.restore({ grain: 1.2, commute: 'bus', monthlyKWh: 300 });
  assert.deepEqual(legacy.input, { ...Lab.DEFAULT_INPUT });
  assert.equal(legacy.hasSaved, false);
  assert.match(legacy.notice, /旧记录不再使用/);
  const wrappedLegacy = ClassroomUI.restore({ input: { grain: 1.2, commute: 'bus' } });
  assert.equal(wrappedLegacy.hasSaved, false);
  assert.match(wrappedLegacy.notice, /旧记录不再使用/);
  const saved = { ...Lab.DEFAULT_INPUT, viewedDiet: 'pork', selectedDiet: 'rice', electricityScale: 1.5 };
  assert.deepEqual(ClassroomUI.restore(saved), { input: saved, hasSaved: true, upgraded: false, notice: null });
  assert.deepEqual(ClassroomUI.restore({ input: saved }).input, saved, '兼容 { input } 包装');
  const old = { schema: 2, profileId: 'female', prediction: 'pork', revealed: true, selectedDiet: 'rice', electricityScale: 1.5 };
  const upgraded = ClassroomUI.restore(old);
  assert.deepEqual(upgraded.input, saved, '旧存档已揭晓的预测转为已点选的吃法');
  assert.equal(upgraded.hasSaved, true);
  assert.equal(upgraded.upgraded, true);
  assert.match(upgraded.notice, /不区分男女/);
  assert.deepEqual(ClassroomUI.restore({ input: old }).input, upgraded.input, '包装的旧课堂存档同样升级');
  assert.equal(ClassroomUI.restore({ schema: 2, profileId: null }).input.profileId, 'reference');
  const oldCustom = ClassroomUI.restore({ ...old, customEnergyKcal: 2350 });
  assert.equal(oldCustom.hasSaved, true); assert.equal(oldCustom.upgraded, true);
  assert.equal(oldCustom.input.customEnergyKcal, 2350); assert.equal(Lab.calculate(oldCustom.input).energyKcalPerDay, 2350);
  const previous = ClassroomUI.restore({ ...old, schema: 3, profileId: 'reference' });
  assert.deepEqual(previous, { input: saved, hasSaved: true, upgraded: true, notice: null }, '统一参考之后的存档静默升级，不再提示男女情景变更');
  assert.equal(ClassroomUI.restore({ ...old, revealed: false }).input.viewedDiet, null, '只预测未揭晓的旧存档不直接展开结果');
  const bad = ClassroomUI.restore({ schema: 2, customEnergyKcal: 0 });
  assert.match(bad.notice, /已恢复默认值/);
  assert.deepEqual(bad.input, { ...Lab.DEFAULT_INPUT });
  assert.deepEqual(ClassroomUI.restore(null).input, { ...Lab.DEFAULT_INPUT });
});

test('课堂数字、面积和对比结论保持可读且来自结果', () => {
  assert.equal(ClassroomUI.num(0.169832), '0.170');
  assert.equal(ClassroomUI.num(529.0082), '529');
  assert.equal(ClassroomUI.areaText({ m2: 20000, mu: 30 }), '30 亩');
  assert.equal(ClassroomUI.areaText({ m2: 1.327959, mu: 0.00199 }), '1.3 平方米');
  assert.equal(ClassroomUI.footballText({ footballFields: 1 }), '约 1.00 个足球场');
  assert.equal(ClassroomUI.footballText({ footballFields: 0.001 }), '<0.01 个足球场');
  assert.equal(ClassroomUI.footballText({ footballFields: 0 }), '0 个足球场');
  assert.equal(ClassroomUI.footballText({ footballFields: -1 }), '—');
  const result = Lab.calculate({ ...Lab.DEFAULT_INPUT, viewedDiet: 'pork' });
  for (const [viewedId, referenceId] of [['pork', 'rice'], ['rice', 'rice'], ['balanced', 'balanced']]) {
    const comparison = ClassroomUI.compareDiets(result.diets, viewedId), annual = (id) => result.diets.find((diet) => diet.id === id).annualGha;
    assert.deepEqual([comparison.top.id, comparison.reference.id], ['pork', referenceId]);
    assert.equal(comparison.ratio, annual('pork') / annual(referenceId));
  }
  assert.equal(ClassroomUI.comparisonText(result, 'pork'), '每天同样是 2200 千卡，猪肉供能（假想）的足迹最大，是米饭供能（假想）的 6.2 倍。');
  assert.equal(ClassroomUI.comparisonText(result, 'balanced'), '每天同样是 2200 千卡，猪肉供能（假想）的足迹最大，是均衡搭配的 1.2 倍。');
  assert.equal(ClassroomUI.comparisonText({ ...result, diets: [] }, 'pork'), '');
  const sides = ClassroomUI.plotSides(result.diets);
  assert.equal(sides.length, 3);
  assert.ok(sides.flat().every((side) => side >= 0 && side <= 92));
  assert.ok(Math.max(...sides.flat()) > 0);
});

test('简略区域恢复：城市与年份来自 CITY_OPTIONS，人数为正整数，五类食物独立保存并恢复远程出行与用水档位', () => {
  const first = Simple.CITY_OPTIONS[0], def = RegionalUI.restore(null);
  assert.deepEqual([def.input.city, def.input.year], [first.id, first.years[0]]);
  assert.equal(def.input.residents, Simple.cityYear(first.id, first.years[0]).population);
  assert.equal(def.input.displayBasis, 'scenario', '三明默认保留互动估算视图');
  assert.equal(def.input.personal.longMode, Simple.DEFAULT_LONG_MODE);
  assert.equal(def.input.personal.monthlyWaterM3, Simple.DEFAULT_WATER_M3);
  const fixed = RegionalUI.restore({ city: 'unknown', year: 1999, residents: 1.5, personal: { grain: 2, vegetables: 1, fruit: 1, meat: 1, fish: 1, longMode: 'invalid', monthlyWaterM3: 23 } });
  assert.deepEqual([fixed.input.city, fixed.input.year], [first.id, first.years[0]]);
  assert.equal(fixed.input.residents, def.input.residents);
  assert.deepEqual([fixed.input.personal.grain, fixed.input.personal.vegetables], [2, 1]);
  assert.equal(fixed.input.personal.longMode, Simple.DEFAULT_LONG_MODE);
  assert.equal(fixed.input.personal.monthlyWaterM3, 22);
  const kept = RegionalUI.restore({ city: 'sanming', year: 2023, residents: 1000, personal: { meat: 2, commute: 'ev', longMode: 'air', monthlyWaterM3: 30 } });
  assert.deepEqual([kept.input.year, kept.input.residents, kept.input.personal.commute, kept.input.personal.longMode, kept.input.personal.monthlyWaterM3], [2023, 1000, 'ev', 'air', 30]);
  assert.equal(Simple.regional(kept.input).residents, 1000);
  assert.equal(RegionalUI.restore({ city: 'changting', year: 2003 }).input.displayBasis, 'paper', '长汀默认与论文原表对齐');
  assert.equal(RegionalUI.restore({ city: 'changting', year: 2003, displayBasis: 'scenario' }).input.displayBasis, 'scenario', '课堂可主动切换到互动估算');
  assert.equal(RegionalUI.restore({ city: 'changting', year: 2003, displayBasis: 'paper' }).input.displayBasis, 'paper');
  assert.equal(RegionalUI.restore({ city: 'sanming', year: 2023, displayBasis: 'paper' }).input.displayBasis, 'scenario', '没有论文分项的年份不保留失效视图');
  assert.match(RegionalUI.restore({ personal: { meat: 99 } }).error, /恢复默认值/);
});

test('简略区域三张图按生物资源、能源、土地排列，数值原样来自 result.charts', () => {
  for (const year of [2020, 2023]) {
    const result = Simple.regional({ year }), model = RegionalUI.chartModel(result.charts);
    assert.deepEqual(model.map((chart) => chart.key), ['bio', 'energy', 'land']);
    for (const chart of model) {
      assert.deepEqual(chart.items.map((item) => [item.land, item.label, item.value]), result.charts[chart.key].map((item) => [item.land, item.label, item.value]));
      assert.ok(chart.items.every((item) => item.pct >= 0 && item.pct <= 100));
      assert.ok(chart.axis.max >= Math.max(...chart.items.map((item) => item.value)));
      assert.deepEqual([chart.axis.ticks[0], chart.axis.ticks.at(-1)], [0, chart.axis.max]);
    }
  }
  assert.deepEqual(RegionalUI.chartAxis([0, null]), { max: 1, ticks: [0, 1] });
  assert.equal(RegionalUI.chartAxis([1040129]).max, 1200000);
  assert.equal(RegionalUI.chartAxis([6353128]).max, 8000000);
  assert.deepEqual([RegionalUI.ghaText(5524862.416), RegionalUI.ghaText(51.4), RegionalUI.ghaText(null)], ['552.5 万', '51', '—']);
});

test('课堂界面不再复制旧问卷或核心公式，并保留独立保存与教师自定义入口', () => {
  const classroom = source('classroom_lab_ui.js'), personal = source('simple_personal_ui.js'), regional = source('simple_regional_ui.js');
  for (const text of ['K.scenarios', 'K.calculate', 'personalAdvice', 'monthlyWaterM3', 'longMode', 'estimated-other', "variant: 'compact'", 'fetch(', 'XMLHttpRequest']) assert.ok(!classroom.includes(text), '课堂探究不应出现：' + text);
  assert.ok(!classroom.includes('simple-personal'), '课堂界面不得沿用个人 DOM 命名空间');
  assert.ok(classroom.includes('hooks.store.save(SAVE_KEY'));
  assert.ok(classroom.includes("data-role': 'classroom-lab-custom-energy'"));
  assert.ok(classroom.includes('Lab.electricityExperiment'));
  assert.ok(ClassroomUI.FORMULAS[0][1].includes('2200'));
  assert.ok(ClassroomUI.FORMULAS.some(([, formula]) => formula.includes('7140') && formula.includes('不用 gha') && formula.includes('105 m×68 m')));
  assert.ok(ClassroomUI.BOUNDARIES.every((text) => !/男生|女生|人均/.test(text)));
  assert.ok(ClassroomUI.BOUNDARIES.some((text) => text.includes('算术中点') && text.includes('不是统计调查均值')));
  assert.equal(ClassroomUI.METHOD_STEPS.length, 3);
  assert.ok(classroom.includes("data-role': 'classroom-lab-method'"));
  assert.ok(classroom.includes("data-role': 'classroom-lab-reference'"));
  assert.ok(!classroom.includes("field: 'profile'"), '学生端不再渲染性别选择');
  assert.ok(!/预测|揭晓/.test(classroom), '学生端点选吃法即出结果，不再要求预测或揭晓');
  for (const text of ['K.scenarios', 'K.calculate', 'fetch(', 'XMLHttpRequest']) assert.ok(!personal.includes(text), '个人简略版不应复制：' + text);
  assert.ok(personal.includes('store.save(SAVE_KEY') && personal.includes("variant: 'compact'"));
  for (const text of ['经济', 'GDP', '空间尺度', '时间尺度', '年平均日', '人口口径', '预置', '录入指引', 'textField', 'fetch(', '0.88', 'regionalFootprint']) assert.ok(!regional.includes(text), '区域简略版不应出现：' + text);
  assert.ok(regional.includes('store.save(SAVE_KEY'));
  assert.ok(regional.includes('chartModel(r.charts)'), '区域图表直接读取 result.charts');
});
