(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.environmental = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function shenzhen2023() {
    return {
      water: {
        year: 2023, region: '深圳市（未含深汕）', unit: '万立方米',
        use: 219396.14, totalResources: 209955.02,
        method: '年度统计，地表与地下水资源扣重',
        source: 'https://swj.sz.gov.cn/xxgk/zfxxgkml/szswgk/tjsj/swjcsj/content/post_11813427.html'
      },
      air: {
        year: 2023, region: '深圳市（公报全市监测范围）', unit: '天',
        goodDays: 357, validDays: 365,
        method: '日 AQI 国家一级或二级天数 / 全年监测有效天数',
        // 单年公报未给出可核对的跨年站网与剔除规则版本。
        monitoringBasis: null,
        source: 'https://www.sz.gov.cn/zfgb/2024/gb1335/content/post_11350067.html'
      }
    };
  }

  function hasText(value) {
    const text = typeof value === 'string' ? value.trim() : '';
    return text.length > 0 && text.toLowerCase() !== 'missing';
  }

  function indicator(row, numerator, denominator, unit, direction) {
    const missing = [];
    const year = row?.year;
    if (!Number.isInteger(year) || year < 1 || year > 9999) missing.push('year');
    for (const key of ['region', 'source', 'method']) {
      if (!hasText(row?.[key])) missing.push(key);
    }
    if (row?.unit !== unit) missing.push('unit');
    const n = row?.[numerator], d = row?.[denominator];
    if (!Number.isFinite(n) || n < 0) missing.push(numerator);
    if (!Number.isFinite(d) || d <= 0) missing.push(denominator);
    if (!missing.length && unit === '天') {
      const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
      if (!Number.isInteger(n) || !Number.isInteger(d) || n > d || d > (leap ? 366 : 365)) missing.push('invalid-days');
    }
    if (!missing.length && !Number.isFinite(n / d)) missing.push('overflow');
    return {
      year: year ?? null, region: row?.region ?? null, source: row?.source ?? null,
      method: row?.method ?? null, unit: row?.unit ?? null, direction,
      numerator: Number.isFinite(n) ? n : null, denominator: Number.isFinite(d) ? d : null,
      ratio: missing.length ? null : n / d, missing
    };
  }

  function calculate(input) {
    return {
      water: {
        name: '用水量/本地水资源总量',
        ...indicator(input?.water, 'use', 'totalResources', '万立方米', 'higher-pressure')
      },
      air: {
        name: '环境空气质量优良天数比例',
        ...indicator(input?.air, 'goodDays', 'validDays', '天', 'higher-quality'),
        monitoringBasis: input?.air?.monitoringBasis ?? null
      }
    };
  }

  function change(before, after) {
    const missing = [];
    if (before.ratio === null || after.ratio === null) missing.push('missing-observation');
    else {
      if (before.year >= after.year) missing.push('year-order');
      if (before.region !== after.region) missing.push('region-change');
      if (before.method !== after.method) missing.push('method-change');
      if ('monitoringBasis' in before) {
        if (!hasText(before.monitoringBasis) || !hasText(after.monitoringBasis)) missing.push('unknown-monitoring');
        else if (before.monitoringBasis !== after.monitoringBasis) missing.push('monitoring-change');
      }
    }
    return { before, after, delta: missing.length ? null : after.ratio - before.ratio, missing };
  }

  function compare(previous, current) {
    const before = calculate(previous), after = calculate(current);
    return { water: change(before.water, after.water), air: change(before.air, after.air) };
  }

  return { calculate, compare, shenzhen2023 };
}));
