/* 浏览器界面版本；Node 测试与浏览器检查同时校验 package.json。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.version = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return { APP_VERSION: '2026.12.16.15' };
}));
