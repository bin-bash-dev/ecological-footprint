(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.EF = root.EF || {};
    root.EF.core = root.EF.core || {};
    root.EF.core.transition = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const text = value => typeof value === 'string' && value.trim().length > 0 && value.trim().toLowerCase() !== 'missing';
  const amount = value => Number.isFinite(value) && value >= 0;
  const dimensions = ['entity', 'region', 'industry', 'currency', 'priceBasis'];

  function impact(base, next, key) {
    const a = base[key], b = next[key];
    const valid = item => item && text(item.source) && text(item.basis) &&
      amount(item.low) && amount(item.high) && item.low <= item.high;
    if (!valid(a) || !valid(b) || a.basis !== b.basis) {
      return { status: 'unverified', change: null };
    }
    return { status: 'estimated', basis: a.basis, sources: [a.source, b.source],
      change: { low: b.low - a.high, high: b.high - a.low } };
  }

  function annualFlow(row) {
    return row.savings + row.otherBenefits - row.operatingCostChange - row.transitionCost;
  }

  function evaluate(input) {
    const { baseline, candidate, discountRate = null, investmentLimit = null } = input || {};
    const missing = [];
    const incomplete = () => ({ status: 'unverified', missing, cashFlows: null, netBenefit: null,
      paybackYears: null, paybackStatus: 'unverified', investmentExceeded: null,
      employment: { status: 'unverified', change: null }, income: { status: 'unverified', change: null } });
    for (const key of dimensions) {
      if (!text(baseline?.[key]) || baseline[key] !== candidate?.[key]) missing.push(key);
    }
    for (const key of ['startYear', 'endYear']) {
      if (!Number.isSafeInteger(baseline?.[key]) || baseline[key] !== candidate?.[key]) missing.push(key);
    }
    if (discountRate !== null && (!Number.isFinite(discountRate) || discountRate <= -1)) missing.push('discountRate');
    if (investmentLimit !== null && !amount(investmentLimit)) missing.push('investmentLimit');
    if (missing.length) return incomplete();

    const { startYear, endYear } = baseline;
    const years = endYear - startYear + 1;
    for (const [name, plan] of Object.entries({ baseline, candidate })) {
      if (!amount(plan.investment)) missing.push(`${name}.investment`);
      if (years < 1 || !Array.isArray(plan.annual) || plan.annual.length !== years) {
        missing.push(`${name}.annual`);
        continue;
      }
      for (let i = 0; i < years; i++) {
        const row = plan.annual[i];
        if (row?.year !== startYear + i) missing.push(`${name}.annual[${i}].year`);
        for (const key of ['savings', 'otherBenefits', 'transitionCost', 'operatingCostChange']) {
          const valid = key === 'operatingCostChange' ? Number.isFinite : amount;
          if (!valid(row?.[key])) missing.push(`${name}.annual[${i}].${key}`);
        }
      }
    }
    if (missing.length) return incomplete();

    let cumulative = baseline.investment - candidate.investment;
    const cashFlows = [{ period: 0, baseline: -baseline.investment, candidate: -candidate.investment,
      net: cumulative, present: cumulative, cumulative }];
    let paybackYears = cumulative >= 0 ? 0 : null;
    for (let period = 1; period <= years; period++) {
      const base = annualFlow(baseline.annual[period - 1]);
      const next = annualFlow(candidate.annual[period - 1]);
      const net = next - base;
      const factor = discountRate === null ? 1 : (1 + discountRate) ** period;
      const present = net / factor;
      const tolerance = Number.EPSILON * 64 * Math.max(1, Math.abs(cumulative), Math.abs(present), Math.abs(next), Math.abs(base));
      cumulative += present;
      if (Number.isFinite(tolerance) && Math.abs(cumulative) <= tolerance) cumulative = 0;
      if (!Number.isFinite(factor) || !Number.isFinite(cumulative)) {
        missing.push('numericRange');
        return incomplete();
      }
      cashFlows.push({ period, year: startYear + period - 1, baseline: base, candidate: next, net, present, cumulative });
      if (paybackYears === null && cumulative >= 0) paybackYears = period;
    }

    const employment = impact(baseline, candidate, 'employment');
    const income = impact(baseline, candidate, 'income');
    if (!employment.change) missing.push('employment');
    if (!income.change) missing.push('income');
    return { status: missing.length ? 'partial' : 'calculated', missing, discountRate, cashFlows,
      netBenefit: cumulative, paybackYears,
      paybackStatus: paybackYears === null ? 'notRecovered' : paybackYears === 0 ? 'noInitialOutlay' : 'recovered',
      investmentExceeded: investmentLimit === null ? null : candidate.investment > investmentLimit,
      employment, income };
  }

  return { evaluate };
}));
