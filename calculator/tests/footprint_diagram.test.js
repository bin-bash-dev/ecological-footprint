'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const D = require('../src/footprint_diagram.js');
const K = require('../src/classroom.js');
// 示意图摘要的固定数值按全国居民参照核对（课堂默认参照已改为城镇居民）
const NAT = { ...K.DEFAULTS, area: 'national' };

const ROOT = path.join(__dirname, '..');
const FROZEN_SHA256 = '2379eb0fd2243c3e1860665de07452b02fbab3d59cb812f47b361a39f3cc4ea7';
const WEBP_SHA256 = '1f0f1748830624f69c69947381f11027f5fc4d43f8d90994dcb3cc557fad79e2';
const EXPECTED = [
  ['建设用地', '表示交通设施、住房、工业建筑物、水电库区等人类基础设施所占用的土地面积。'],
  ['碳足迹', '表示扣除海洋对碳的吸收量之后，吸收化石燃料排放的二氧化碳等所需的森林面积。'],
  ['林地', '表示生产木材、纸浆、薪柴等林木产品所需的林地面积。'],
  ['草地', '表示生产肉、奶、毛、皮等畜牧产品所需的草地面积。'],
  ['耕地', '表示用来种植人类消费的作物、油料、橡胶以及生产牲畜饲料等农产品所需的农田面积。'],
  ['渔业用地', '表示支持水产品生产所需的水域面积。']
];

test('生态足迹示意图：六类顺序、名称与释义和图中文字逐字一致', () => {
  assert.deepStrictEqual(D.ITEMS.map((it) => [it.name, it.desc]), EXPECTED);
  assert.strictEqual(new Set(D.ITEMS.map((it) => it.id)).size, 6);
  assert.ok(Object.isFrozen(D.ITEMS) && D.ITEMS.every((it) => Object.isFrozen(it)), '图解数据不应在运行时被改写');
});

test('生态足迹示意图：范围说明逐字，示意图替代文本写明六类与面积不按比例', () => {
  assert.strictEqual(D.SCOPE_NOTE, '完整生态足迹的六类组成示意，不是你的可核算足迹；图中区域大小只作示意，不代表比例。');
  assert.ok(D.IMAGE.alt.startsWith('生态足迹示意图：六类组成，面积不按比例'));
  assert.strictEqual(D.IMAGE.src, 'assets/ecological-footprint-diagram.webp');
  assert.strictEqual(D.IMAGE.fallbackSrc, 'assets/ecological-footprint-diagram.png');
  assert.deepStrictEqual([D.IMAGE.width, D.IMAGE.height], [1536, 1024]);
  EXPECTED.forEach(([name]) => { assert.ok(D.IMAGE.alt.includes(name), '替代文本应列出：' + name); });
});

test('生态足迹示意图：六类释义保持概念性，结果边界明确不能与六类相加', () => {
  for (const it of D.ITEMS) {
    assert.ok(!/[0-9０-９%％]/.test(it.name + it.desc), '不应出现数值或百分比：' + it.name);
    assert.ok(!/你|可核算|gha/.test(it.desc), '释义不应指向学生结果：' + it.name);
  }
  assert.ok(!/[0-9０-９%％]/.test(D.SCOPE_NOTE + D.IMAGE.alt));
  assert.strictEqual(D.RESULT_SCOPE, '只含页面设置和固定默认值中能按公式复算的项目，不是完整生态足迹；图上的六类数值和活动构成是同一批贡献的两种分法，不能相加，也不能与六类地类的概念示意相加。');
  assert.ok(!/[0-9０-９%％]|3\.57|全国/.test(D.RESULT_SCOPE), '结果说明不应写死数值或引入全国参照');
  assert.strictEqual(D.SCALE_NOTE, '比例说明：图中六块区域的大小不按比例；六类数字标签大小固定，只写数值；只有活动构成卡里的短条长度按数值比例绘制。');
  assert.ok(!/[0-9０-９%％]/.test(D.SCALE_NOTE) && D.SCALE_NOTE.includes('不按比例') && D.SCALE_NOTE.includes('按数值比例'), '图解应同时写明哪些按比例、哪些不按比例');
});

test('生态足迹示意图：原图与 WebP 展示图均为冻结版本 1536×1024，各类高亮框都落在图内且互不重叠', () => {
  const buf = fs.readFileSync(path.join(ROOT, D.IMAGE.fallbackSrc));
  assert.strictEqual(crypto.createHash('sha256').update(buf).digest('hex'), FROZEN_SHA256, '示意图必须是已验收的冻结版本');
  assert.strictEqual(buf.toString('ascii', 12, 16), 'IHDR');
  assert.deepStrictEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [D.IMAGE.width, D.IMAGE.height]);
  assert.deepStrictEqual([D.IMAGE.width, D.IMAGE.height], [1536, 1024]);
  const webp = fs.readFileSync(path.join(ROOT, D.IMAGE.src));
  assert.strictEqual(crypto.createHash('sha256').update(webp).digest('hex'), WEBP_SHA256, 'WebP 展示图必须是已验收的转换版本');
  assert.strictEqual(webp.toString('ascii', 0, 4), 'RIFF');
  assert.strictEqual(webp.toString('ascii', 8, 12), 'WEBP');
  assert.strictEqual(webp.toString('ascii', 12, 16), 'VP8 ');
  assert.deepStrictEqual([webp.readUInt16LE(26) & 0x3fff, webp.readUInt16LE(28) & 0x3fff], [D.IMAGE.width, D.IMAGE.height]);
  assert.ok(webp.length * 5 < buf.length, 'WebP 展示图应显著小于冻结原图');
  const boxes = D.ITEMS.map((it) => it.box);
  boxes.forEach(([l, t, w, h], i) => { assert.ok(l >= 0 && t >= 0 && w > 0 && h > 0 && l + w <= 100 && t + h <= 100, '高亮框越界：' + D.ITEMS[i].name); });
  const overlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), `高亮框重叠：${D.ITEMS[i].name} / ${D.ITEMS[j].name}`);
});

test('生态足迹示意图：在 Node 中只提供数据与结果摘要，摘要随 ClassroomResult 变化，构建 DOM 时明确报错', () => {
  const pick = (s) => ({ direct: s.direct, planets: s.planets, largest: s.largest, headline: s.headline, modules: s.modules.map((m) => [m.id, m.name, m.gha, m.share]) });
  const base = K.calculate(NAT), PENDING = [['wood', '木材纸品', '—', '—'], ['land', '住房占地', '—', '—']];
  assert.deepStrictEqual([base.direct_gha, base.planets], [0.8199, 0.5540]);
  assert.deepStrictEqual(pick(D.summarize(base)), { direct: '0.820', planets: '0.55', largest: '食物', headline: '可核算足迹 0.820 gha/年 · 0.55 个地球当量', modules: [['food', '食物', '0.582', '70.9%'], ['housing', '家庭能源', '0.238', '29.1%'], ['transport', '出行', '0.000', '0.0%'], ...PENDING] });
  assert.deepStrictEqual(D.summarize(base).lands.map((l) => [l.id, l.tag, l.status]), [['crop', '0.220 gha', 'known'], ['forest', '待补', 'missing'], ['grazing', '0.176 gha', 'known'], ['fishing', '0.185 gha', 'known'], ['built', '待补', 'missing'], ['carbon', '0.238 gha', 'known']], '六类标签直接来自 ClassroomResult.six');
  assert.strictEqual(D.summarize(base).lands[4].text, '待补（住房实际占地未填写）');
  assert.strictEqual(D.summarize(base).complete, false);
  const partial = D.summarize(K.calculate({ ...NAT, timberM3: 0.05, paperKg: 3 })).lands[1];
  assert.deepStrictEqual([partial.tag, partial.text], ['0.032+待补', '已知 0.032 gha，另有待补（纸品缺换算系数）']);
  assert.strictEqual(D.summarize({ modules: [] }).lands, null, '没有六类字段的旧快照仍可摘要');
  D.summarize(base).modules.forEach((m, i) => { assert.strictEqual(m.ratio, base.modules[i].share ?? 0, '构成条宽度应直接来自 share，待补组为 0 宽：' + m.name); });
  const baseSummary = D.summarize(base);
  assert.deepStrictEqual([baseSummary.directValue, baseSummary.planetsValue], [base.direct_gha, base.planets], '动画数字应从当前结果的原始数值生成');
  assert.deepStrictEqual(baseSummary.modules.map((m) => [m.ghaValue, m.shareValue]), base.modules.map((m) => [m.gha, m.share]), '三项原始数值应直接来自当前结果');
  const noMeat = K.calculate({ ...NAT, meat: 0 });
  assert.deepStrictEqual(pick(D.summarize(noMeat)), { direct: '0.662', planets: '0.45', largest: '食物', headline: '可核算足迹 0.662 gha/年 · 0.45 个地球当量', modules: [['food', '食物', '0.424', '64.0%'], ['housing', '家庭能源', '0.238', '36.0%'], ['transport', '出行', '0.000', '0.0%'], ...PENDING] }, '摘要应随输入重新计算，而不是常量');
  const car = K.calculate({ ...NAT, commute: 'gasoline', distanceKm: 20, occupants: 1 }), carSummary = D.summarize(car);
  assert.strictEqual(carSummary.largest, car.largest.name);
  assert.strictEqual(carSummary.direct, car.direct_gha.toFixed(3));
  assert.strictEqual(carSummary.modules[2].gha, car.modules[2].gha.toFixed(3));
  assert.notStrictEqual(carSummary.modules[2].share, '0.0%', '出行变化后构成应同步');
  assert.strictEqual(D.summarize(null), null);
  assert.strictEqual(D.summarize({}), null);
  assert.throws(() => D.make(), /需要浏览器 DOM/);
  assert.throws(() => D.make({ result: base }), /需要浏览器 DOM/);
  assert.strictEqual(D.running(), 0);
  assert.ok(D.STEP_MS >= 3000, '自动播放每类至少停留 3 秒，便于课堂讲解');
  assert.deepStrictEqual(D.SCENES, [...D.ITEMS.map((it) => it.id), 'result'], '动画先依次高亮六类，最后一幕标出活动构成');
  assert.ok(D.RESULT_MS >= 2000 && D.RESULT_MS < D.STEP_MS, '三项构成的出场应完整播完且不拖长');
});

test('生态足迹示意图：六类数值标签落在画面内，不压住任何高亮框，也互不重叠', () => {
  const VIEW = { width: 960, height: 640 }, PAD = [1, 1.6];
  const ring = ([l, t, w, h]) => [(l - PAD[0]) * VIEW.width / 100, (t - PAD[1]) * VIEW.height / 100, (w + 2 * PAD[0]) * VIEW.width / 100, (h + 2 * PAD[1]) * VIEW.height / 100];
  const tag = (it) => [it.tag[0], it.tag[1], D.TAG.width, D.TAG.height];
  const overlap = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (const it of D.ITEMS) {
    const [x, y, w, h] = tag(it);
    assert.ok(x >= 0 && y >= 0 && x + w <= VIEW.width && y + h <= VIEW.height, '标签越界：' + it.name);
    for (const other of D.ITEMS) assert.ok(!overlap(tag(it), ring(other.box)), `标签压住高亮框：${it.name} / ${other.name}`);
    for (const other of D.ITEMS) if (other !== it) assert.ok(!overlap(tag(it), tag(other)), `标签重叠：${it.name} / ${other.name}`);
  }
  // 三张活动构成卡与总量面板（与 footprint_diagram.js 中 CALLOUTS、HUD 相同）
  for (const card of [[555, 14, 114, 116], [6, 208, 114, 116], [6, 576, 188, 58], [720, 480, 232, 152]]) for (const it of D.ITEMS) assert.ok(!overlap(tag(it), card), '标签压住结果卡：' + it.name);
});

test('生态足迹示意图紧凑版：六类占比直接来自估算结果 by_land，覆盖卡只盖住标签框的释义区', () => {
  const Simple = require('../src/core/simple.js');
  const result = Simple.personal(), summary = D.compactSummary(result);
  assert.deepStrictEqual(summary.lands.map((l) => l.id), D.ITEMS.map((it) => it.id));
  summary.lands.forEach((l) => {
    assert.strictEqual(l.ghaValue, result.by_land[l.id].total_gha);
    assert.strictEqual(l.shareValue, result.by_land[l.id].share);
    assert.strictEqual(l.share, (result.by_land[l.id].share * 100).toFixed(1) + '%');
  });
  assert.ok(Math.abs(summary.lands.reduce((sum, l) => sum + l.shareValue, 0) - 1) < 1e-6, '六类占比合计为 1');
  assert.strictEqual(summary.total, result.total_gha.toFixed(3));
  assert.strictEqual(D.compactSummary(null), null);
  assert.strictEqual(D.compactSummary({ modules: [] }), null, '课堂结果没有 by_land 时不画紧凑图数值');
  const partial = D.compactSummary({ total_gha: 1, by_land: { crop: { total_gha: 0, share: 0 } } });
  assert.deepStrictEqual([partial.lands.find((l) => l.id === 'crop').share, partial.lands.find((l) => l.id === 'forest').share], ['0.0%', '—'], '零值保留，缺值显示 —');
  for (const it of D.ITEMS) {
    const [l, t, w, h] = D.compactBody(it.box), [bl, bt, bw, bh] = it.box;
    assert.ok(l >= bl && t > bt + 5 && l + w <= bl + bw && t + h <= bt + bh && h > 6, '覆盖卡应落在标签框内并保留标题：' + it.name);
  }
  assert.ok(D.COMPACT_NOTE.includes('不按比例') && !/[0-9]/.test(D.COMPACT_NOTE));
  assert.deepStrictEqual(Object.keys(D.LAND_COLORS), D.ITEMS.map((it) => it.id));
  assert.throws(() => D.make({ result, variant: 'compact' }), /需要浏览器 DOM/);
});
