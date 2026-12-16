/* 生态足迹计算器 · 本地保存（store.js）：本机存储，失败时退回内存 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.store = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const SCHEMA = 1, DEFAULT_KEY = 'ef-calculator/v1', SECTIONS = ['prefs', 'classroom', 'personal', 'regional', 'observations'];
  const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const hasOwn = Object.prototype.hasOwnProperty;
  const isSafeKey = (k) => k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && !(k in Object.prototype);
  function clone(x) {
    if (x === null || typeof x !== 'object') return x;
    if (Array.isArray(x)) { const a = new Array(x.length); for (let i = 0; i < x.length; i++) a[i] = clone(x[i]); return a; }
    const o = {}; for (const k in x) if (hasOwn.call(x, k) && x[k] !== undefined) o[k] = clone(x[k]);
    return o;
  }
  function mergeKnown(defaults, saved, templates = {}) {
    if (!isObj(defaults)) return clone(defaults);
    const out = clone(defaults); if (!isObj(saved)) return out;
    const keys = Object.keys(defaults);
    if (!keys.length) { for (const k of Object.keys(saved)) if (isSafeKey(k) && isNum(saved[k])) out[k] = saved[k]; return out; }
    for (const k of keys) {
      if (!hasOwn.call(saved, k)) continue;
      const d = defaults[k], v = saved[k];
      if (Array.isArray(d)) {
        if (!Array.isArray(v)) continue;
        const tpl = templates[k] || (d.length && isObj(d[0]) ? d[0] : null);
        out[k] = tpl ? v.filter(isObj).map((it) => mergeKnown(tpl, it, templates)) : v.filter((it) => typeof it === 'string' || isNum(it));
      } else if (isObj(d)) out[k] = mergeKnown(d, v, templates);
      else if (d === null ? (v === null || isNum(v)) : typeof d === 'number' ? (v === null || isNum(v)) : typeof d === typeof v) out[k] = v;
    }
    return out;
  }
  function memoryStorage() { const m = Object.create(null); return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: (k) => { delete m[k]; } }; }
  function createStore(opts = {}) {
    const key = opts.key || DEFAULT_KEY, debounceMs = isNum(opts.debounceMs) ? opts.debounceMs : 300;
    const setT = opts.setTimeout || (typeof setTimeout === 'function' ? setTimeout : null);
    const clearT = opts.clearTimeout || (typeof clearTimeout === 'function' ? clearTimeout : null);
    const onStatus = typeof opts.onStatus === 'function' ? opts.onStatus : null;
    let storage = opts.storage || null, data = {}, timer = null;
    const api = { key, available: !!storage, persistent: !!storage, savedAt: null, notices: [] };
    if (!storage) storage = memoryStorage();
    const status = (kind, message = '') => { if (message) api.notices.push(message); if (onStatus) onStatus({ kind, message, savedAt: api.savedAt, persistent: api.persistent }); };
    const degrade = (msg) => { if (api.persistent) { api.persistent = api.available = false; storage = memoryStorage(); status('memory', msg); } };
    const cancel = () => { if (timer !== null && clearT) clearT(timer); timer = null; };
    api.load = () => {
      data = {}; api.savedAt = null;
      let raw, parsed;
      try { raw = storage.getItem(key); } catch { degrade('浏览器拒绝读取本地存储，本次只在内存中保存，关闭页面后不会保留。'); return {}; }
      if (!raw) return {};
      try { parsed = JSON.parse(raw); } catch { status('reset', '本地保存的数据已损坏，已改用默认值；下次保存会覆盖它。'); return {}; }
      if (!isObj(parsed) || parsed.schema !== SCHEMA) { status('reset', '本地保存的数据版本不兼容，已改用默认值。'); return {}; }
      for (const s of SECTIONS) if (isObj(parsed[s])) data[s] = parsed[s];
      api.savedAt = typeof parsed.savedAt === 'string' ? parsed.savedAt : null;
      return clone(data);
    };
    api.flush = () => {
      cancel();
      const payload = { schema: SCHEMA, savedAt: new Date().toISOString() };
      for (const s of SECTIONS) if (data[s] !== undefined) payload[s] = data[s];
      const str = JSON.stringify(payload);
      try { storage.setItem(key, str); api.savedAt = payload.savedAt; status(api.persistent ? 'saved' : 'memory'); return true; }
      catch { degrade('本地存储已满或被浏览器禁止写入，本次只在内存中保存。'); try { storage.setItem(key, str); api.savedAt = payload.savedAt; } catch {} return false; }
    };
    api.save = (section, value) => {
      if (!SECTIONS.includes(section)) throw new Error('未知的保存分区：' + section);
      data[section] = clone(value);
      if (!setT || debounceMs <= 0) return api.flush();
      cancel(); timer = setT(() => { timer = null; api.flush(); }, debounceMs); return true;
    };
    api.get = (s) => clone(data[s]);
    api.pending = () => timer !== null;
    api.clear = () => { cancel(); data = {}; api.savedAt = null; try { storage.removeItem(key); } catch { degrade('浏览器拒绝清除本地存储。'); } status('cleared'); };
    return api;
  }
  return { SCHEMA, DEFAULT_KEY, SECTIONS: SECTIONS.slice(), clone, mergeKnown, createStore, memoryStorage };
}));
