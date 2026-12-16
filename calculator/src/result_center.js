/* 结果快照中心：无 DOM，页面只发布有效快照，不共享可变结果对象。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core/land.js'));
  else { root.EF = root.EF || {}; root.EF.resultCenter = factory(root.EF.core.land); }
}(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  function createResultCenter() {
    const entries = Object.create(null); let sequence = 0;
    return {
      publish(kind, result, input) {
        if (result) entries[kind] = { result: L.clone(result), input: L.clone(input), sequence: ++sequence, publishedAt: new Date().toISOString() };
        else delete entries[kind];
        return entries[kind] ? L.clone(entries[kind]) : null;
      },
      remove(kind) { delete entries[kind]; },
      get(kind) { return entries[kind] ? L.clone(entries[kind]) : null; },
      target(activeKind) {
        if (activeKind && entries[activeKind]) return { kind: activeKind, entry: L.clone(entries[activeKind]), fromActive: true };
        let best = null; for (const kind of Object.keys(entries)) if (!best || entries[kind].sequence > entries[best].sequence) best = kind;
        return { kind: best, entry: best ? L.clone(entries[best]) : null, fromActive: false };
      },
      all() { return L.clone(entries); }
    };
  }
  return { createResultCenter };
}));
