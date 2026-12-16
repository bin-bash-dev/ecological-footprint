/* 国家年度总量试算。变化率以百分数输入，5 表示 5%。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./footprint_intensity.js'), require('./economic_account.js'), require('./national.js'), require('../economic_accounts.js'));
  else {
    const EF = root.EF;
    EF.core.scenario = factory(EF.core.footprintIntensity, EF.core.economicAccount, EF.core.national, EF.economicAccounts);
  }
}(typeof self !== 'undefined' ? self : this, function (Intensity, Accounts, National, data) {
  'use strict';
  const isNumber = Number.isFinite;
  const keys = ['gdpDeltaPct', 'efDeltaPct', 'maxTotalEfIncreasePct'];
  const invalid = (...errors) => ({
    validationStatus: 'invalid', errors, warnings: [], violations: [],
    baseline: null, scenario: null, result: null
  });

  function compare(baseline, scenario) {
    const difference = (before, after) => isNumber(before) && isNumber(after) ? after - before : null;
    const relative = (before, after) => isNumber(before) && before > 0 && isNumber(after) ? (after - before) / before * 100 : null;
    return {
      gdpDelta_亿元: difference(baseline.gdp_亿元, scenario.gdp_亿元),
      efDelta_gha: difference(baseline.ef_gha, scenario.ef_gha),
      deficitDelta_gha: difference(baseline.deficit_gha, scenario.deficit_gha),
      intensityDelta_ghaPer10kCNY: difference(baseline.intensity_ghaPer10kCNY, scenario.intensity_ghaPer10kCNY),
      gdpDeltaPct: relative(baseline.gdp_亿元, scenario.gdp_亿元),
      efDeltaPct: relative(baseline.ef_gha, scenario.ef_gha),
      intensityDeltaPct: relative(baseline.intensity_ghaPer10kCNY, scenario.intensity_ghaPer10kCNY),
      baselineDeficitStatus: baseline.deficitStatus,
      scenarioDeficitStatus: scenario.deficitStatus
    };
  }

  function summary(side) {
    return {
      ...side.inputs, deficit_gha: side.inputs.ef_gha - side.inputs.bc_gha,
      deficitStatus: side.deficitStatus, intensity_ghaPer10kCNY: side.metrics.footprintIntensity.value
    };
  }

  function matchesAnnual(side, reference) {
    const fields = ['regionId', 'year', 'aggregation', 'efBasis', 'accountEdition', 'priceMode', 'baseYear', 'gdpReleaseId', 'gdpReleaseStage', 'dataCutoffAt', 'revisionPolicy'];
    return side && !Object.hasOwn(side, 'sectorId') && reference.sources.gdp?.url && fields.every((field) => side[field] === reference[field]) &&
      Array.isArray(side.missing) && !side.missing.length && !reference.missing.length &&
      side.inputs && Object.entries(reference.inputs).every(([key, value]) => isNumber(value) && value === side.inputs[key]) &&
      ['gdp', 'ef', 'bc'].every((key) => side.coverage && side.coverage[key] === true);
  }

  function evaluate(side, options = {}) {
    if (!options || typeof options !== 'object' || Array.isArray(options) || Object.keys(options).some((key) => !keys.includes(key))) {
      return invalid('仅支持国家总量的 GDP、消费足迹变化和足迹变化上限，暂不接受行业调整或其他约束。');
    }
    const { gdpDeltaPct, efDeltaPct, maxTotalEfIncreasePct: limit = null } = options;
    const errors = [];
    if (!isNumber(gdpDeltaPct) || gdpDeltaPct <= -100) errors.push('GDP 变化率须大于 −100%。');
    if (!isNumber(efDeltaPct) || efDeltaPct < -100) errors.push('消费足迹变化率须不低于 −100%。');
    if (limit !== null && (!isNumber(limit) || limit < -100)) errors.push('足迹变化上限须不低于 −100%，或留空。');
    if (errors.length) return invalid(...errors);

    const national = National.nationalAccount({ country: 'china', year: 2023 });
    const reference = Intensity.attachEconomic(national, data).economic.consumption;
    if (!matchesAnnual(side, reference)) return invalid('请使用完整的中国 2023 年消费口径年度账户，核对年份、版本和单位。');
    const baseline = summary(reference);
    const account = Accounts.getCanonicalAccount(data, { year: reference.year });
    const gdp = { ...account.gdp, value: baseline.gdp_亿元 * (1 + gdpDeltaPct / 100) };
    const efGha = baseline.ef_gha * (1 + efDeltaPct / 100);
    const adjusted = Intensity.calculate({
      account: { ...account, gdp }, efBasis: reference.efBasis, sourceYear: reference.year,
      efGha, bcGha: baseline.bc_gha
    });
    const scenario = summary(adjusted), result = compare(baseline, scenario);
    if (adjusted.missing.length || !isNumber(Accounts.gdpIn10kCny({ gdp })) || !isNumber(scenario.intensity_ghaPer10kCNY) ||
        Object.values(result).some((value) => typeof value === 'number' && !isNumber(value))) {
      return invalid('调整幅度超出可计算范围，请缩小数值。');
    }

    const warnings = ['GDP 和消费足迹变化由用户假设，承载力不变。未核验就业、投资和能耗，结果仅供同年试算。'];
    const violations = [], constraintEvidence = [];
    if (limit === null) warnings.push('未设置足迹变化上限。');
    else {
      constraintEvidence.push({ key: 'maxTotalEfIncreasePct', value: limit, unit: '%', year: reference.year, source: 'user-assumption' });
      // 比较用户输入的百分数，避免用反算的浮点比率在相等处误报。
      if (result.efDeltaPct === null) warnings.push('基准足迹为零，变化上限无法核对。');
      else if (efDeltaPct > limit) violations.push(`消费足迹变化 ${efDeltaPct}% 超出设定上限 ${limit}%。`);
    }
    return {
      scope: 'national-total', period: 'year', year: reference.year, regionId: reference.regionId, efBasis: reference.efBasis,
      baselineSnapshotId: [reference.regionId, reference.year, reference.efBasis, reference.accountEdition, reference.gdpReleaseId].join('/'),
      evidence: { accountEdition: reference.accountEdition, gdpReleaseId: reference.gdpReleaseId,
        priceMode: reference.priceMode, baseYear: reference.baseYear, dataCutoffAt: reference.dataCutoffAt,
        gdp: reference.sources.gdp.url, ef: reference.sources.ef, bc: reference.sources.bc },
      changes: { gdpDeltaPct, efDeltaPct }, assumptionSource: 'user-assumption', bcFixed: true,
      constraints: { maxTotalEfIncreasePct: limit }, constraintEvidence,
      validationStatus: 'unverified', violations, warnings, errors: [], baseline, scenario, result
    };
  }

  return { evaluate, compare };
}));
