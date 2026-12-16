(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./land.js'), require('./economic_account.js'));
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.sector = factory(root.EF.core.land, root.EF.core.economicAccount); }
}(typeof self !== 'undefined' ? self : this, function (Land, EconomicAccount) {
  'use strict';
  const { LANDS } = Land;
  const { gdpIn10kCny } = EconomicAccount;

  const text = value => typeof value === 'string' && value.trim().length > 0 && value.trim().toLowerCase() !== 'missing';
  const amount = value => Number.isFinite(value) && value >= 0;
  const weight = value => amount(value) && value <= 1;
  const ratio = (a, b) => amount(a) && amount(b) && b > 0 && Number.isFinite(a / b) ? a / b : null;
  const coverage = (a, b) => b > 0 ? Math.min(1, a / b) : null;
  const sum = (rows, get) => rows.reduce((total, row) => total + get(row), 0);

  function utilization(capacity, year) {
    const a = capacity?.actualOutput, b = capacity?.designCapacity;
    if (!Number.isInteger(year) || a?.year !== year || b?.year !== year ||
        !text(a.source) || !text(b.source) || !text(a.product) || a.product !== b.product ||
        !text(a.unit) || a.unit !== b.unit) return null;
    return ratio(a.value, b.value);
  }

  function checkEvidence(account, footprint, e) {
    if (!e || !footprint || !text(e.source) || !text(e.doubleCountingCheck) || e.estimated !== false ||
        footprint.status === 'missing' || e.status === 'missing') return 'evidence';
    if (!Array.isArray(e.conflicts) || e.conflicts.length) return 'conflicts';
    if (!text(e.regionId) || !Number.isInteger(e.year) || !text(e.accountEdition) ||
        !['production', 'consumption'].includes(e.footprintBasis) ||
        ['regionId', 'year', 'footprintBasis', 'accountEdition'].some(k => e[k] !== footprint[k]) ||
        e.regionId !== account.region?.id || e.year !== account.year || !text(e.classification) ||
        e.classification !== account.classification || e.priceMode !== account.gdp.priceMode ||
        e.baseYear !== account.gdp.baseYear) return 'scope';
    if (!Array.isArray(e.rows) || e.rows.length !== account.sectors.length ||
        account.sectors.some(s => !e.rows.some(row => row?.sectorId === s.sectorId))) return 'sectorId';
    if (e.method === 'independent') {
      if (e.footprintBasis !== 'production' || e.io || e.rows.some(r => r.directWeight || r.upstreamWeight)) return 'method';
    } else if (e.method === 'input-output') {
      const io = e.io;
      if (e.rows.some(r => r.direct_gha) || io?.upstreamBasis !== 'excluding-direct' ||
          ['year', 'classification', 'priceMode', 'baseYear'].some(k => io[k] !== e[k]) ||
          !['tableVersion', 'matrixId', 'directVectorId', 'imports', 'exports', 'adjustment',
            'finalDemand', 'auditSource'].every(k => text(io[k]))) return 'io';
    } else return 'method';
    return null;
  }

  function allocate(footprint, e) {
    const io = e.method === 'input-output';
    const totals = new Map(e.rows.map(r => [r.sectorId, { direct_gha: 0, upstream_gha: io ? 0 : null }]));
    const byLand = {};
    for (const land of LANDS) {
      const total = footprint.byLand_gha?.[land], unallocatedWeight = e.unallocatedWeight?.[land];
      if (!amount(total) || !weight(unallocatedWeight)) return { error: land };
      let assignedWeight = 0, assigned = 0;
      for (const row of e.rows) {
        const direct = io ? row.directWeight?.[land] : row.direct_gha?.[land];
        const upstream = io ? row.upstreamWeight?.[land] : null;
        if (io ? !weight(direct) || !weight(upstream) : !amount(direct) || direct > total) return { error: land };
        const result = totals.get(row.sectorId);
        if (io) {
          result.direct_gha += direct * total;
          result.upstream_gha += upstream * total;
          assignedWeight += direct + upstream;
          assigned += (direct + upstream) * total;
        } else {
          result.direct_gha += direct;
          assigned += direct;
          if (total > 0) assignedWeight += direct / total;
        }
      }
      if ((io || total > 0) && (assignedWeight > 1 + 1e-12 ||
          Math.abs(assignedWeight + unallocatedWeight - 1) > 1e-6)) return { error: land };
      byLand[land] = { total_gha: total, assigned_gha: assigned, unallocated_gha: total * unallocatedWeight,
        assignedWeight: io || total > 0 ? assignedWeight : null, unallocatedWeight, coverage: coverage(assigned, total) };
    }
    const total = sum(LANDS, k => byLand[k].total_gha);
    const assigned = sum(LANDS, k => byLand[k].assigned_gha);
    if (!amount(total) || !amount(assigned)) return { error: 'total' };
    return { totals, byLand, coverage: coverage(assigned, total), unallocated_gha: sum(LANDS, k => byLand[k].unallocated_gha) };
  }

  function calculate({ account, footprint, evidence } = {}) {
    const rows = Array.isArray(account?.sectors) ? account.sectors : [];
    const gdp = account?.gdp;
    const validPrice = gdp?.priceMode === 'current' && gdp.baseYear === null ||
      gdp?.priceMode === 'constant' && Number.isInteger(gdp.baseYear) && gdp.baseYear >= 1900 && gdp.baseYear <= account.year;
    const valid = account?.aggregation === 'total' && account.status !== 'missing' && validPrice &&
      text(account.region?.id) && Number.isInteger(account.year) && text(account.classification) &&
      rows.length > 0 && rows.every(s => text(s?.sectorId)) &&
      new Set(rows.map(s => s.sectorId)).size === rows.length;
    const error = valid ? checkEvidence(account, footprint, evidence) : 'account';
    const allocation = error ? { error } : allocate(footprint, evidence);
    const gdpValue = gdpIn10kCny(account);
    const sectors = rows.map(row => {
      const sectorId = row?.sectorId ?? null;
      const va = valid && row.status !== 'missing' && amount(row.valueAdded_亿元) ? row.valueAdded_亿元 * 10000 : null;
      const { direct_gha = null, upstream_gha = null } = allocation.totals?.get(sectorId) ?? {};
      const footprint_gha = allocation.error ? null : evidence.method === 'independent' ? direct_gha : direct_gha + upstream_gha;
      const capacityUtilization = valid ? utilization(row.capacity, account.year) : null;
      const missing = [];
      if (va === null) missing.push('valueAdded_亿元');
      if (capacityUtilization === null) missing.push('capacity');
      if (allocation.error) missing.push('footprint');
      return { sectorId, valueAddedShare: ratio(va, gdpValue), direct_gha, upstream_gha, footprint_gha,
        intensity_ghaPer10kCny: ratio(footprint_gha, va), productivity_10kCnyPerGha: va > 0 ? ratio(va, footprint_gha) : null,
        capacityUtilization, missing };
    });
    return { sectors, method: allocation.error ? null : evidence.method, source: allocation.error ? null : evidence.source,
      coverage: allocation.coverage ?? null, unallocated_gha: allocation.unallocated_gha ?? null,
      byLand: allocation.byLand ?? null, missing: allocation.error ? [allocation.error] : [],
      conflicts: Array.isArray(evidence?.conflicts) ? evidence.conflicts.slice() : null,
      assumptions: evidence?.method === 'input-output' ? ['部门同质', '线性生产函数', '货币量与实物量等价换算'] : [] };
  }

  return { calculate };
}));
