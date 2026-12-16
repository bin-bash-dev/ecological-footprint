(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./economic_account.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.footprintIntensity = factory(root.EF.core.economicAccount); }
}(typeof self !== 'undefined' ? self : this, function (EconomicAccount) {
  'use strict';
  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);
  const metric = (value, unit) => ({ value, unit });
  const emptyMetrics = () => ({
    footprintIntensity: metric(null, 'gha/万元'),
    deficitIntensity: metric(null, 'gha/万元'),
    economicOutputPerGha: metric(null, '万元/gha')
  });

  function calculate(options) {
    const account = options.account, gdp = account && account.gdp ? account.gdp : {}, missing = new Set(options.extraMissing || []), warnings = [];
    if (account && account.status === 'missing') for (const field of account.missing || []) missing.add(field);
    if (!account || !account.region || !account.region.id) missing.add('regionId');
    if (!account || !Number.isInteger(account.year)) missing.add('year');
    if (!['production', 'consumption'].includes(options.efBasis)) missing.add('efBasis');
    const yearMismatch = options.sourceYear !== undefined && options.sourceYear !== null && options.sourceYear !== (account && account.year);
    if (yearMismatch) missing.add('yearMismatch');
    const sourceRegionName = typeof options.sourceRegionName === 'string' ? options.sourceRegionName.trim() : '';
    const accountRegionName = account && account.region && typeof account.region.name === 'string' ? account.region.name.trim() : '';
    const regionMismatch = Boolean(sourceRegionName && accountRegionName && sourceRegionName !== accountRegionName);
    if (regionMismatch) missing.add('regionMismatch');
    const gdpValid = account && account.status !== 'missing' && account.region && account.region.id && Number.isInteger(account.year) && account.aggregation === 'total' && !yearMismatch && !regionMismatch && EconomicAccount.gdpIn10kCny(account) !== null && ['current', 'constant'].includes(gdp.priceMode) && (gdp.priceMode === 'current' ? gdp.baseYear === null : Number.isInteger(gdp.baseYear) && gdp.baseYear >= 1900 && gdp.baseYear <= account.year);
    if (!gdpValid) missing.add('gdp');
    const missingEfInput = [...missing].some((item) => item === 'ef' || item.startsWith('ef.') || item.startsWith('ef_'));
    const efValid = isNumber(options.efGha) && options.efGha >= 0 && ['production', 'consumption'].includes(options.efBasis) && !missingEfInput;
    if (!efValid) missing.add('ef');
    const bcValid = isNumber(options.bcGha) && options.bcGha >= 0;
    if (!bcValid) missing.add('bc');
    const metrics = emptyMetrics(), gdp10k = gdpValid ? EconomicAccount.gdpIn10kCny(account) : null;
    if (gdpValid && efValid) {
      metrics.footprintIntensity.value = options.efGha / gdp10k;
      metrics.economicOutputPerGha.value = options.efGha === 0 ? null : gdp10k / options.efGha;
      if (bcValid) metrics.deficitIntensity.value = (options.efGha - options.bcGha) / gdp10k;
    }
    if (account && account.verificationStatus === 'unverified') warnings.push('GDP 与来源由用户提供，未经本项目独立官方复核。');
    const deficit = bcValid && efValid && !regionMismatch ? options.efGha - options.bcGha : null;
    return {
      regionId: account && account.region ? account.region.id : null,
      year: account && Number.isInteger(account.year) ? account.year : null,
      aggregation: 'total',
      efBasis: options.efBasis,
      accountEdition: options.accountEdition || null,
      priceMode: gdp.priceMode || null,
      baseYear: gdp.baseYear === undefined ? null : gdp.baseYear,
      gdpReleaseStage: gdp.releaseStage || null,
      gdpReleaseId: gdp.releaseId || null,
      revisionPolicy: options.revisionPolicy || null,
      dataCutoffAt: options.dataCutoffAt || null,
      inputs: { gdp_亿元: isNumber(gdp.value) ? gdp.value : null, ef_gha: isNumber(options.efGha) ? options.efGha : null, bc_gha: isNumber(options.bcGha) ? options.bcGha : null },
      metrics,
      deficitStatus: deficit === null ? null : deficit > 0 ? 'deficit' : deficit < 0 ? 'surplus' : 'balance',
      deficitLabel: options.efBasis === 'consumption' ? '消费口径生态赤字/盈余' : '生产压力与区域供给差额',
      sources: options.sources || { gdp: null, ef: null, bc: null },
      estimated: Boolean(options.estimated || (account && account.status === 'estimated')),
      missing: [...missing],
      warnings,
      coverage: { gdp: Boolean(gdpValid), ef: Boolean(efValid), bc: Boolean(bcValid) }
    };
  }

  function forRegional(result, account, options) {
    const efBasis = options.efBasis, side = efBasis === 'consumption' ? result.ef_consumption : result.ef_production;
    const sideMissing = side && Array.isArray(side.missing) ? side.missing : [];
    const completeSide = side && sideMissing.length === 0;
    const bcMissing = result.bc && Array.isArray(result.bc.missing) ? result.bc.missing : [];
    const completeBc = result.bc && bcMissing.length === 0;
    return calculate({
      account,
      efBasis,
      efGha: completeSide && isNumber(side.gha) ? side.gha : null,
      bcGha: completeBc && isNumber(result.bc.gha) ? result.bc.gha : null,
      sourceYear: result.year,
      sourceRegionName: result.name,
      accountEdition: options.accountEdition,
      revisionPolicy: options.revisionPolicy,
      dataCutoffAt: options.dataCutoffAt,
      sources: options.sources,
      estimated: options.estimated,
      extraMissing: [...(completeSide ? [] : [`ef_${efBasis}`, ...sideMissing.map((item) => `ef.${item}`)]), ...bcMissing.map((item) => `bc.${item}`)]
    });
  }

  function attachEconomic(result, economicData, options = {}) {
    if (result.scale === 'person') return { ...result };
    const isCountry = result.scale === 'country';
    const account = isCountry ? EconomicAccount.getCanonicalAccount(economicData, { year: result.year }) : EconomicAccount.fromRegionalInput(options.cityInput).account;
    const fallback = { region: { id: isCountry ? 'CN' : 'city:unknown' }, year: result.year, aggregation: 'total', gdp: {}, status: 'missing', missing: ['economic'], classification: 'three-sectors-2018' };
    const source = isCountry && account ? (economicData.sources || []).find((item) => item.id === account.sourceId) : account && account.source;
    const common = {
      accountEdition: isCountry && economicData.nefbaReference ? economicData.nefbaReference.accountEdition : 'regional-inventory',
      revisionPolicy: isCountry ? economicData.revisionPolicy || null : null,
      dataCutoffAt: isCountry ? economicData.dataCutoffAt || null : null,
      sources: { gdp: source || null, ef: result.account ? result.account.source : 'regional-inventory', bc: result.account ? result.account.source : 'regional-inventory' },
      estimated: Boolean(result.account && result.account.flag === 'E')
    };
    return {
      ...result,
      economic: {
        defaultBasis: isCountry ? 'consumption' : 'production',
        production: forRegional(result, account || fallback, { ...common, efBasis: 'production' }),
        consumption: forRegional(result, account || fallback, { ...common, efBasis: 'consumption' })
      }
    };
  }

  return { calculate, forRegional, attachEconomic };
}));
