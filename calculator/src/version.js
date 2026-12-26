/* 应用唯一版本；参数服务保留同值兼容别名。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.version = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '1.1.0';
  return { VERSION, APP_VERSION: VERSION };
}));
