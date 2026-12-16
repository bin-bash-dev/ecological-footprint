'use strict';
const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data', 'economic');
const OUTPUT = path.join(__dirname, '..', 'src', 'economic_accounts.js');

function canonicalKey(account) {
  return [account.region.id, account.year, account.aggregation, account.gdp.priceMode, account.classification].join('|');
}

function selectCanonicalAccounts(economic, cutoff = economic.dataCutoffAt) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoff)) throw new Error('dataCutoffAt 必须是 ISO 日期');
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

function buildPayload(economic, registry) {
  const accounts = selectCanonicalAccounts(economic);
  const canonicalIndex = Object.fromEntries(accounts.map((account) => [canonicalKey(account), account.gdp.releaseId]));
  return {
    schemaVersion: economic.schemaVersion,
    revisionPolicy: economic.revisionPolicy,
    dataCutoffAt: economic.dataCutoffAt,
    nefbaReference: economic.nefbaReference,
    canonicalIndex,
    accounts,
    releases: economic.releases,
    sources: registry.sources.map(({ artifacts, ...source }) => source)
  };
}

function render(economic, registry) {
  const payload = JSON.stringify(buildPayload(economic, registry), null, 2);
  return [
    '/* 自动生成：tools/build_economic.js；请勿手改。数据来源见 data/economic/。 */',
    '(function (root, factory) {',
    "  if (typeof module === 'object' && module.exports) module.exports = factory();",
    '  else { root.EF = root.EF || {}; root.EF.economicAccounts = factory(); }',
    "}(typeof self !== 'undefined' ? self : this, function () {",
    "  'use strict';",
    `  return ${payload.replace(/\n/g, '\n  ')};`,
    '}));',
    ''
  ].join('\n');
}

function loadInputs() {
  return {
    economic: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'accounts.json'), 'utf8')),
    registry: JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'sources.json'), 'utf8'))
  };
}

if (require.main === module) {
  const { economic, registry } = loadInputs(), body = render(economic, registry);
  fs.writeFileSync(OUTPUT, body);
  console.log(`written ${OUTPUT} (${body.length} chars)`);
}

module.exports = { canonicalKey, selectCanonicalAccounts, buildPayload, render, loadInputs, OUTPUT };
