/* 承载力只有五类实际供给；碳吸收需求没有独立的供给地类。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./land.js'), require('./factors.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.biocapacity = factory(root.EF.core.land, root.EF.core.factors); }
}(typeof self !== 'undefined' ? self : this, function (L, F) {
  'use strict';
  function biocapacity(areas, opts = {}) {
    opts = opts || {}; const eqfSet = opts.eqfSet || 'nfa-2026-derived', yfSet = opts.yfSet || 'china-2026-derived', byLand = L.emptyLands(), factor = {}, missing = [];
    const separateOrchard = areas && Object.hasOwn(areas, 'orchard'), knownByLand = L.emptyLands();
    for (const land of L.LAND5) {
      const fields = land === 'crop' && separateOrchard ? ['crop', 'orchard'] : [land];
      let area = 0, knownArea = 0, hasKnown = false, complete = true;
      for (const key of fields) {
        if (!areas || !L.isNum(areas[key])) { missing.push(`areas.${key}`); complete = false; }
        else {
          const value = L.reqNN(areas[key], 'areas.' + key);
          area += value; knownArea += value; hasKnown = true;
        }
      }
      factor[land] = F.bcFactor(yfSet, opts, land); byLand[land] = complete ? area * factor[land] : null;
      knownByLand[land] = hasKnown ? knownArea * factor[land] : null;
    }
    byLand.carbon = null;
    const known = L.LAND5.some((land) => knownByLand[land] !== null) ? L.sumLands(knownByLand) : null;
    const total = missing.length ? null : known;
    const population = L.isNum(opts.population) && opts.population > 0 ? opts.population : null;
    const perCapita = population && total !== null ? total / population : null;
    return { gha_by_land: byLand, gha_total: total, known_gha: known, missing, factor_by_land: factor, eqfSet, yfSet, population, gha_per_capita: perCapita, gha_per_capita_deducted: perCapita === null ? null : perCapita * 0.88, deduct12: true, carbon_supply: 'not_applicable', note: '12% 生物多样性扣除是国内文献惯例，国家账户没有规定固定比例；扣与不扣两个结果都报。碳吸收需求没有独立的碳吸收地供给，林地承载力只计一次。' };
  }
  return { biocapacity };
}));
