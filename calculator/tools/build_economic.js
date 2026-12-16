'use strict';
const fs = require('fs');
const path = require('path');
const EconomicAccount = require('../src/core/economic_account.js');

const DATA_DIR = path.join(__dirname, '..', 'data', 'economic');
const OUTPUT = path.join(__dirname, '..', 'src', 'economic_accounts.js');

const canonicalKey = EconomicAccount.canonicalKey, selectCanonicalAccounts = EconomicAccount.selectCanonicalAccounts;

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
    growthLinks: economic.growthLinks || [],
    decoupling: economic.decoupling || null,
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
