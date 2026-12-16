'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/store.js');

function manualTimers() {
  const q = [];
  return { setTimeout: (fn) => { q.push(fn); return q.length; }, clearTimeout: (id) => { q[id - 1] = null; }, run: () => { q.splice(0).forEach((fn) => fn && fn()); }, size: () => q.filter(Boolean).length };
}

test('本地保存：分区往返读写，带版本号和时间', () => {
  const storage = S.memoryStorage();
  const a = S.createStore({ storage, debounceMs: 0 });
  a.save('prefs', { theme: 'dark', projection: true });
  a.save('classroom', { input: { meat: 0.4 }, mode: 'wizard' });
  const raw = JSON.parse(storage.getItem(S.DEFAULT_KEY));
  assert.strictEqual(raw.schema, 1);
  assert.ok(typeof raw.savedAt === 'string');
  const b = S.createStore({ storage });
  const loaded = b.load();
  assert.deepStrictEqual(loaded.prefs, { theme: 'dark', projection: true });
  assert.strictEqual(loaded.classroom.input.meat, 0.4);
  assert.throws(() => a.save('unknown', {}), /未知的保存分区/);
});

test('本地保存：防抖合并多次写入，flush 立即落盘', () => {
  const storage = S.memoryStorage();
  const timers = manualTimers();
  const s = S.createStore({ storage, debounceMs: 300, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  s.save('prefs', { theme: 'light' });
  s.save('prefs', { theme: 'dark' });
  assert.strictEqual(storage.getItem(S.DEFAULT_KEY), null, '防抖期间不应写入');
  assert.strictEqual(timers.size(), 1, '多次保存只保留一个计时器');
  assert.ok(s.pending());
  timers.run();
  assert.strictEqual(JSON.parse(storage.getItem(S.DEFAULT_KEY)).prefs.theme, 'dark');
  s.save('prefs', { theme: 'auto' });
  s.flush();
  assert.strictEqual(JSON.parse(storage.getItem(S.DEFAULT_KEY)).prefs.theme, 'auto');
  assert.ok(!s.pending());
});

test('本地保存：损坏 JSON 与未知版本都退回默认值并提示', () => {
  const storage = S.memoryStorage();
  storage.setItem(S.DEFAULT_KEY, '{not json');
  const a = S.createStore({ storage });
  assert.deepStrictEqual(a.load(), {});
  assert.ok(a.notices[0].includes('损坏'));
  storage.setItem(S.DEFAULT_KEY, JSON.stringify({ schema: 99, prefs: { theme: 'dark' } }));
  const b = S.createStore({ storage });
  assert.deepStrictEqual(b.load(), {});
  assert.ok(b.notices[0].includes('版本不兼容'));
  assert.ok(b.persistent, '版本不兼容不等于存储不可用');
});

test('本地保存：读取被拒绝或写入超限时退回内存，不抛错', () => {
  const denied = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() { throw new Error('SecurityError'); } };
  const a = S.createStore({ storage: denied, debounceMs: 0 });
  assert.deepStrictEqual(a.load(), {});
  assert.strictEqual(a.persistent, false);
  assert.ok(a.notices[0].includes('内存'));
  a.save('prefs', { theme: 'dark' });
  assert.deepStrictEqual(a.get('prefs'), { theme: 'dark' });
  const statuses = [];
  const full = { getItem: () => null, setItem() { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }, removeItem() {} };
  const b = S.createStore({ storage: full, debounceMs: 0, onStatus: (s) => statuses.push(s.kind) });
  assert.strictEqual(b.save('personal', { area: 'urban' }), false);
  assert.strictEqual(b.persistent, false);
  assert.ok(b.notices[0].includes('已满'));
  assert.deepStrictEqual(statuses, ['memory']);
  assert.strictEqual(b.save('personal', { area: 'rural' }), true, '降级后写入内存成功');
  assert.strictEqual(b.notices.length, 1, '降级提示只出现一次');
});

test('本地保存：清除数据删除存档并取消待写入', () => {
  const storage = S.memoryStorage();
  const timers = manualTimers();
  const s = S.createStore({ storage, debounceMs: 300, setTimeout: timers.setTimeout, clearTimeout: timers.clearTimeout });
  s.save('prefs', { theme: 'dark' });
  s.flush();
  s.save('classroom', { mode: 'dashboard' });
  s.clear();
  timers.run();
  assert.strictEqual(storage.getItem(S.DEFAULT_KEY), null);
  assert.strictEqual(s.get('prefs'), undefined);
});

test('mergeKnown：只接受已知键和同类型值，字典与数组按模板过滤', () => {
  const defaults = { area: 'national', householdSize: 2.52, kWh: null, flag: false, amounts: {}, opts: { eqfSet: 'a', share: 0.5 }, bio: [{ product: 'grain', amount: null }], imports: [] };
  const saved = { area: 'urban', householdSize: '3', kWh: 1200, flag: 'yes', extra: 1, amounts: { meat: 20, bad: 'x', inf: null }, opts: { eqfSet: 'b', share: Infinity, hack: 1 }, bio: [{ product: 'meat', amount: 5, x: 1 }, 'junk'], imports: [{ product: 'grain', amount: 9 }] };
  const out = S.mergeKnown(defaults, saved, { imports: { product: 'grain', amount: null } });
  assert.deepStrictEqual(out, { area: 'urban', householdSize: 2.52, kWh: 1200, flag: false, amounts: { meat: 20 }, opts: { eqfSet: 'b', share: 0.5 }, bio: [{ product: 'meat', amount: 5 }], imports: [{ product: 'grain', amount: 9 }] });
  assert.deepStrictEqual(S.mergeKnown(defaults, null), defaults);
  assert.notStrictEqual(S.mergeKnown(defaults, {}).opts, defaults.opts, '返回值不得与默认值共享引用');
});

test('个人表单兼容旧合并档位，旧默认人数和油耗不算本人实测', () => {
  const page = require('../src/pages/personal_page.js');
  const old = page.restorePersonal({ answers: { animal: 0.4 }, transport: { car_km: 1000, car_l_per100km: 7.5 } });
  for (const id of ['poultry', 'fish', 'eggs', 'milk']) assert.strictEqual(old.answers[id], 0.4);
  assert.strictEqual(old.transport.car_l_per100km, null);
  assert.strictEqual(old.householdConfirmed, false);
  const result = require('../src/calc.js').personalFootprint(page.personalInput(old));
  assert.ok(result.by_module.transport.gha > 0);
  assert.strictEqual(result.traceable_coverage, 0);
});

test('个人详细清单存档往返保留空、零、全国参照和独立分母', () => {
  const page = require('../src/pages/personal_page.js');
  const storage = S.memoryStorage();
  const store = S.createStore({ storage, debounceMs: 0 });
  const draft = page.restorePersonal({ foodMode: 'detailed', amounts: { fish: 0, eggs: null }, references: { milk: true, fish: true },
    answers: { fish: 0, animal: 1 }, timber_m3: 0, builtUp_m2: 100, builtUsers: 4, paper_kg: 0, householdConfirmed: true, transport: { car_l_per100km: 7.5 } });
  store.save('personal', draft);
  const restored = page.restorePersonal(S.createStore({ storage }).load().personal);
  assert.deepStrictEqual(restored, draft);
  const input = page.personalInput(restored);
  assert.strictEqual(input.food.amounts.eggs, null);
  assert.strictEqual(input.food.amounts.fish, 0);
  assert.strictEqual(input.food.references.fish, false);
  assert.strictEqual(input.food.references.milk, true);
  assert.strictEqual(input.food.answers.fish, 0);
  assert.strictEqual(input.transport.car_l_per100km, 7.5);
  assert.deepStrictEqual([input.timber_m3, input.builtUp_m2, input.builtUsers, input.paper_kg], [0, 100, 4, 0]);
});
