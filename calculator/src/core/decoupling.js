(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.decoupling = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
  const isIsoDate = (value) => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const TOLERANCE = 1e-12;
  const direction = (value) => !isNumber(value) ? null : value > 0 ? 'growth' : value < 0 ? 'decline' : 'zero';
  const near = (value, threshold) => Math.abs(value - threshold) <= TOLERANCE;

  function classifyTapio(gGDP, gEF) {
    if (!isNumber(gGDP) || !isNumber(gEF) || gGDP === 0) return null;
    if (gEF === 0) return 'stable-pressure';
    const elasticity = gEF / gGDP;
    if (gGDP > 0 && gEF < 0) return 'strong-decoupling';
    if (gGDP > 0 && gEF > 0) {
      if (near(elasticity, 0.8) || near(elasticity, 1.2)) return 'expansive-coupling';
      return elasticity < 0.8 ? 'weak-decoupling' : elasticity < 1.2 ? 'expansive-coupling' : 'expansive-negative-decoupling';
    }
    if (gGDP < 0 && gEF > 0) return 'strong-negative-decoupling';
    if (gGDP < 0 && gEF < 0) {
      if (near(elasticity, 0.8) || near(elasticity, 1.2)) return 'recessive-coupling';
      return elasticity < 0.8 ? 'weak-negative-decoupling' : elasticity < 1.2 ? 'recessive-coupling' : 'recessive-decoupling';
    }
    return null;
  }

  function classifyDirectional(gGDP, gEF) {
    if (!isNumber(gGDP) || !isNumber(gEF) || gGDP <= 0) return null;
    if (gEF < 0) return 'absolute-decoupling';
    return gEF < gGDP ? 'relative-decoupling' : null;
  }

  function classify(gGDP, gEF, scheme = 'directional') {
    if (scheme === 'tapio-2005') return classifyTapio(gGDP, gEF);
    if (scheme === 'directional') return classifyDirectional(gGDP, gEF);
    return null;
  }

  function evaluate(observations, growthLinks, options = {}) {
    const scheme = options.classificationScheme || 'directional', warnings = [], missing = [];
    if (!['directional', 'tapio-2005'].includes(scheme)) throw new Error('classificationScheme 必须是 directional 或 tapio-2005');
    if (!Array.isArray(observations)) throw new Error('observations 必须是数组');
    if (!Array.isArray(growthLinks)) throw new Error('growthLinks 必须是数组');
    const byYear = new Map();
    for (const observation of observations) {
      if (!Number.isInteger(observation.year)) throw new Error('observation.year 必须是整数');
      if (byYear.has(observation.year)) throw new Error(`重复年份：${observation.year}`);
      if (observation.ef_gha !== null && (!isNumber(observation.ef_gha) || observation.ef_gha < 0)) throw new Error(`${observation.year} 年 EF 必须是非负有限数或 null`);
      byYear.set(observation.year, observation);
    }
    const years = [...byYear.keys()].sort((a, b) => a - b), linkByFrom = new Map();
    for (const link of growthLinks) {
      if (!Number.isInteger(link.fromYear) || !Number.isInteger(link.toYear) || link.toYear !== link.fromYear + 1) throw new Error('growthLink 的 fromYear/toYear 必须连续');
      if (!isNumber(link.ratePct) || link.ratePct <= -100 || !Number.isInteger(link.baseYear)) throw new Error('growthLink 的 ratePct/baseYear 无效');
      if (!link.releaseId || !['initial', 'revised', 'final'].includes(link.releaseStage) || !isIsoDate(link.publishedAt) || !link.sourceId || !isIsoDate(link.dataCutoffAt)) throw new Error('growthLink 缺少发布版本、发布日期、来源或截止日元数据');
      if (!isIsoDate(options.dataCutoffAt) || link.dataCutoffAt !== options.dataCutoffAt) throw new Error(`growthLink ${link.fromYear}→${link.toYear} 的截止日不一致`);
      if (link.publishedAt > link.dataCutoffAt) throw new Error(`growthLink ${link.fromYear}→${link.toYear} 的发布日期晚于截止日`);
      if (linkByFrom.has(link.fromYear)) throw new Error(`重复 growthLink：${link.fromYear}`);
      linkByFrom.set(link.fromYear, link);
    }
    const realIndex = new Map(); if (years.length) realIndex.set(years[0], 1);
    const series = [], pairs = [];
    for (let index = 0; index < years.length; index++) {
      const year = years[index], observation = byYear.get(year);
      if (index > 0) {
        const previousYear = years[index - 1], link = linkByFrom.get(previousYear), previousIndex = realIndex.get(previousYear);
        if (!link || link.toYear !== year) { missing.push(`gdpGrowth:${previousYear}->${year}`); warnings.push(`${previousYear}→${year} 缺官方实际增速，实量指数链在此中断。`); }
        else if (previousIndex === null || previousIndex === undefined) realIndex.set(year, null);
        else {
          const nextIndex = previousIndex * (1 + link.ratePct / 100); realIndex.set(year, nextIndex);
          const previous = byYear.get(previousYear), gdpGrowth = link.ratePct / 100;
          const gEF = previous.ef_gha === null || observation.ef_gha === null || previous.ef_gha === 0 ? null : observation.ef_gha / previous.ef_gha - 1;
          const elasticity = gEF === null || gdpGrowth === 0 ? null : gEF / gdpGrowth;
          pairs.push({
            fromYear: previousYear, toYear: year, deltaEF_gha: previous.ef_gha === null || observation.ef_gha === null ? null : observation.ef_gha - previous.ef_gha,
            gEF, gGDP: gdpGrowth, elasticity, classificationScheme: scheme, classification: classify(gdpGrowth, gEF, scheme),
            classificationTolerance: scheme === 'tapio-2005' ? TOLERANCE : null,
            directions: { gdp: direction(gdpGrowth), ef: direction(gEF) }, baseYear: link.baseYear,
            releaseId: link.releaseId, releaseStage: link.releaseStage, publishedAt: link.publishedAt, sourceId: link.sourceId, dataCutoffAt: link.dataCutoffAt
          });
        }
      }
      series.push({ year, ef_gha: observation.ef_gha, realGdpIndex: realIndex.get(year) ?? null });
    }
    const last = pairs[pairs.length - 1] || null;
    return {
      series, pairs, gEF: last ? last.gEF : null, gGDP: last ? last.gGDP : null, elasticity: last ? last.elasticity : null,
      classificationScheme: scheme, classification: last ? last.classification : null, classificationTolerance: scheme === 'tapio-2005' ? TOLERANCE : null,
      deltaEF_gha: last ? last.deltaEF_gha : null, directions: last ? last.directions : { gdp: null, ef: null },
      efBasis: options.efBasis || null, aggregation: 'total', accountEdition: options.accountEdition || null, priceMode: 'constant', baseYear: null,
      realGdpMethod: 'official-yoy-chain', revisionPolicy: options.revisionPolicy || null, dataCutoffAt: options.dataCutoffAt || null,
      gdpGrowthLinks: growthLinks.map((link) => ({ ...link })), warnings, missing
    };
  }

  function forNational(economicData, nationalAccount, options = {}) {
    if (!economicData || !economicData.decoupling) throw new Error('经济数据包缺少 decoupling 配置');
    if (typeof nationalAccount !== 'function') throw new Error('nationalAccount 必须是函数');
    const config = economicData.decoupling, gapYears = config.gapYears || [], end = Math.max(config.seriesEnd, ...gapYears.map((item) => item.year));
    const country = options.country || (economicData.nefbaReference && economicData.nefbaReference.country) || 'china';
    const expectedCountry = (economicData.nefbaReference && economicData.nefbaReference.country) || 'china';
    if (country !== expectedCountry) throw new Error('country 与经济数据包地域不一致');
    if (!['production', 'consumption'].includes(options.efBasis)) throw new Error('efBasis 必须是 production 或 consumption');
    const observations = [];
    for (let year = config.seriesStart; year <= end; year++) {
      const account = nationalAccount({ country, year });
      if (account.country !== country) throw new Error(`${year} 年账户地域不一致`);
      if (account.year !== year) throw new Error(`${year} 年账户年份不一致`);
      const side = options.efBasis === 'consumption' ? account.ef_consumption : account.ef_production;
      const complete = side && Array.isArray(side.missing) && side.missing.length === 0 && isNumber(side.gha) && side.gha >= 0;
      observations.push({ year, ef_gha: complete ? side.gha : null });
    }
    return evaluate(observations, economicData.growthLinks, {
      ...options, dataCutoffAt: economicData.dataCutoffAt, accountEdition: config.accountEdition, revisionPolicy: economicData.revisionPolicy
    });
  }
  return { TOLERANCE, classify, evaluate, forNational };
}));
