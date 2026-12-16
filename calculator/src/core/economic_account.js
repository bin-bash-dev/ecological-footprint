(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.EF = root.EF || {}; root.EF.core = root.EF.core || {}; root.EF.core.economicAccount = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

  function isIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }

  function isHttpsUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
      const url = new URL(value.trim());
      return url.protocol === 'https:' && Boolean(url.hostname);
    } catch (error) { return false; }
  }

  function canonicalKey(account) {
    return [account.region.id, account.year, account.aggregation, account.gdp.priceMode, account.classification].join('|');
  }

  function selectCanonicalAccounts(economic, cutoff = economic.dataCutoffAt) {
    if (!isIsoDate(cutoff)) throw new Error('dataCutoffAt 必须是有效 ISO 日期');
    const selected = new Map(), seenReleaseDates = new Set();
    for (const account of economic.releases) {
      const publishedAt = account.gdp.publishedAt;
      if (account.status !== 'official' || publishedAt > cutoff) continue;
      const key = canonicalKey(account), dateKey = `${key}|${publishedAt}`;
      if (seenReleaseDates.has(dateKey)) throw new Error(`同一 canonical 键存在同日冲突：${key} / ${publishedAt}`);
      seenReleaseDates.add(dateKey);
      const previous = selected.get(key);
      if (!previous || publishedAt > previous.gdp.publishedAt) selected.set(key, account);
    }
    return [...selected.values()].sort((a, b) => canonicalKey(a).localeCompare(canonicalKey(b)) || a.gdp.releaseId.localeCompare(b.gdp.releaseId));
  }

  function getCanonicalAccount(economic, options = {}) {
    const year = Number(options.year), regionId = options.regionId || 'CN';
    return (economic.accounts || []).find((account) => account.region.id === regionId && account.year === year && account.aggregation === (options.aggregation || 'total') && account.gdp.priceMode === (options.priceMode || 'current') && account.classification === (options.classification || 'three-sectors-2018')) || null;
  }

  function gdpIn10kCny(account) {
    return account && account.gdp && isNumber(account.gdp.value) && account.gdp.value > 0 && account.gdp.unit === '亿元' && account.gdp.currency === 'CNY' ? account.gdp.value * 10000 : null;
  }

  function fromRegionalInput(input = {}) {
    const raw = input.economic || {}, missing = [];
    const requireField = (valid, field) => { if (!valid) missing.push(`economic.${field}`); };
    requireField(isNumber(raw.gdpValue_亿元) && raw.gdpValue_亿元 > 0, 'gdpValue_亿元');
    requireField(['current', 'constant'].includes(raw.priceMode), 'priceMode');
    if (raw.priceMode === 'constant') requireField(Number.isInteger(raw.baseYear) && raw.baseYear >= 1900 && raw.baseYear <= input.year, 'baseYear');
    else if (raw.priceMode === 'current' && raw.baseYear !== null) requireField(false, 'baseYear');
    requireField(['initial', 'revised', 'final'].includes(raw.releaseStage), 'releaseStage');
    requireField(typeof raw.releaseId === 'string' && raw.releaseId.trim().length > 0, 'releaseId');
    requireField(isIsoDate(raw.publishedAt), 'publishedAt');
    requireField(typeof raw.sourceTitle === 'string' && raw.sourceTitle.trim().length > 0, 'sourceTitle');
    requireField(isHttpsUrl(raw.sourceUrl), 'sourceUrl');
    const releaseId = typeof raw.releaseId === 'string' ? raw.releaseId.trim() : '';
    const account = {
      region: { id: `city:${input.name || 'unnamed'}`, name: input.name || '未命名城市', level: 'city', parentId: null },
      year: input.year,
      aggregation: 'total',
      gdp: {
        value: isNumber(raw.gdpValue_亿元) ? raw.gdpValue_亿元 : null,
        unit: '亿元', currency: 'CNY', priceMode: raw.priceMode || 'current',
        baseYear: raw.priceMode === 'constant' && Number.isInteger(raw.baseYear) ? raw.baseYear : null,
        releaseStage: raw.releaseStage || 'missing', releaseId: releaseId || 'missing', publishedAt: raw.publishedAt || null,
        constantGrowthRatePct: null, constantGrowthBaseYear: null
      },
      population: null,
      sourceId: releaseId || 'missing',
      source: { id: releaseId || 'missing', title: raw.sourceTitle || '', publisher: '用户提供', url: raw.sourceUrl || '', accessedAt: null, publishedAt: raw.publishedAt || null, version: releaseId || 'missing', license: 'user-provided' },
      classification: 'three-sectors-2018',
      status: missing.length ? 'missing' : 'official',
      verificationStatus: 'unverified',
      missing: missing.slice(),
      notes: ['城市经济账户由用户提供，未经本项目独立官方复核。']
    };
    return { account, missing, complete: missing.length === 0 };
  }

  return { isIsoDate, isHttpsUrl, canonicalKey, selectCanonicalAccounts, getCanonicalAccount, gdpIn10kCny, fromRegionalInput };
}));
