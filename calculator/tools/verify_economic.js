'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Build = require('./build_economic.js');

const REPO_ROOT = path.join(__dirname, '..', '..');
const LANDS = ['crop', 'grazing', 'forest', 'fishing', 'built', 'carbon'];
const TRADE_LANDS = ['crop', 'grazing', 'forest', 'fishing', 'carbon'];
const SUPPLY_LANDS = ['crop', 'grazing', 'forest', 'fishing', 'built'];
const SHA256 = /^[a-f0-9]{64}$/;
const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateSources(registry) {
  const errors = [], ids = new Set();
  if (registry.schemaVersion !== 'ef-source-registry/v1') errors.push('registry.schemaVersion: 不支持的版本');
  if (!Array.isArray(registry.sources)) return { errors: [...errors, 'registry.sources: 必须是数组'], ids };
  for (const [index, source] of registry.sources.entries()) {
    const at = `sources[${index}]`;
    for (const field of ['id', 'title', 'publisher', 'url', 'sourceType', 'version', 'accessedAt', 'dataCutoffAt', 'license', 'readingStatus', 'hashScope']) {
      if (typeof source[field] !== 'string' || !source[field]) errors.push(`${at}.${field}: 必须是非空字符串`);
    }
    if (ids.has(source.id)) errors.push(`${at}.id: 重复来源 ${source.id}`);
    ids.add(source.id);
    if (!/^https:\/\//.test(source.url)) errors.push(`${at}.url: 必须使用 HTTPS`);
    if (!isIsoDate(source.accessedAt) || !isIsoDate(source.dataCutoffAt)) errors.push(`${at}: accessedAt/dataCutoffAt 必须是有效 ISO 日期`);
    if (!['full-text', 'official-abstract', 'metadata-only'].includes(source.readingStatus)) errors.push(`${at}.readingStatus: 无效证据等级`);
    if (source.sourceType === 'official-web' && (!source.releaseId || !isIsoDate(source.publishedAt))) errors.push(`${at}: 官方发布记录缺 releaseId/publishedAt`);
    if (source.sha256 !== null && !SHA256.test(source.sha256)) errors.push(`${at}.sha256: 必须是 null 或 SHA-256`);
    if (!Array.isArray(source.dataYears) || source.dataYears.some((year) => !Number.isInteger(year))) errors.push(`${at}.dataYears: 必须是整数年份数组`);
    if (!Array.isArray(source.artifacts)) { errors.push(`${at}.artifacts: 必须是数组`); continue; }
    for (const artifact of source.artifacts) {
      if (!['repository', 'local-only'].includes(artifact.availability)) errors.push(`${at}.artifacts: 无效可用性`);
      if (typeof artifact.path !== 'string' || path.isAbsolute(artifact.path) || artifact.path.split(/[\\/]/).includes('..')) errors.push(`${at}.artifacts: 路径必须是仓库内相对路径`);
      if (!SHA256.test(artifact.sha256)) errors.push(`${at}.artifacts: 缺 SHA-256`);
    }
    if (source.sha256 && source.artifacts.length === 1 && source.sha256 !== source.artifacts[0].sha256) errors.push(`${at}.sha256: 与文件哈希不一致`);
  }
  return { errors, ids };
}

function validateAccounts(economic, registry) {
  const errors = [], sourceIds = new Set(registry.sources.map((source) => source.id));
  if (economic.schemaVersion !== 'ef-economic-accounts/v1') errors.push('economic.schemaVersion: 不支持的版本');
  if (economic.revisionPolicy !== 'latest-official-at-cutoff') errors.push('economic.revisionPolicy: 仅支持 latest-official-at-cutoff');
  if (!isIsoDate(economic.dataCutoffAt)) errors.push('economic.dataCutoffAt: 必须是有效 ISO 日期');
  for (const source of registry.sources) if (source.dataCutoffAt !== economic.dataCutoffAt) errors.push(`source ${source.id}: dataCutoffAt 与经济包不一致`);
  if (!Array.isArray(economic.releases) || !economic.releases.length) return [...errors, 'economic.releases: 不能为空'];
  const releaseIds = new Set();
  for (const [index, account] of economic.releases.entries()) {
    const at = `releases[${index}]`, gdp = account.gdp || {};
    if (!account.region || !account.region.id || account.region.level !== 'country') errors.push(`${at}.region: 本数据包只接受国家账户`);
    if (!Number.isInteger(account.year) || account.aggregation !== 'total') errors.push(`${at}: year/aggregation 无效`);
    if (!sourceIds.has(account.sourceId)) errors.push(`${at}.sourceId: 来源不存在`);
    if (!isNumber(gdp.value) || gdp.value <= 0 || gdp.unit !== '亿元' || gdp.currency !== 'CNY') errors.push(`${at}.gdp: 总值必须为正，单位为亿元 CNY`);
    if (gdp.priceMode !== 'current' || gdp.baseYear !== null) errors.push(`${at}.gdp: 本包现价记录必须 priceMode=current 且 baseYear=null`);
    if (!['initial', 'revised', 'final'].includes(gdp.releaseStage)) errors.push(`${at}.gdp.releaseStage: 无效发布阶段`);
    if (typeof gdp.releaseId !== 'string' || !gdp.releaseId || releaseIds.has(gdp.releaseId)) errors.push(`${at}.gdp.releaseId: 缺失或重复`);
    releaseIds.add(gdp.releaseId);
    if (!isIsoDate(gdp.publishedAt)) errors.push(`${at}.gdp.publishedAt: 无效日期`);
    const growthMissing = gdp.constantGrowthRatePct === null && gdp.constantGrowthBaseYear === null;
    const growthPresent = isNumber(gdp.constantGrowthRatePct) && gdp.constantGrowthRatePct > -100 && Number.isInteger(gdp.constantGrowthBaseYear);
    if (!growthMissing && !growthPresent) errors.push(`${at}.gdp: 实际增速与基期必须同时存在或同时为 null，且增速大于 -100%`);
    if (!Array.isArray(account.missing)) errors.push(`${at}.missing: 必须是数组`);
    if (growthMissing && account.missing && (!account.missing.includes('gdp.constantGrowthRatePct') || !account.missing.includes('gdp.constantGrowthBaseYear'))) errors.push(`${at}.missing: 缺实际增速时必须登记两个字段`);
    if (growthPresent && Array.isArray(account.missing) && ['gdp.constantGrowthRatePct', 'gdp.constantGrowthBaseYear'].some((field) => account.missing.includes(field))) errors.push(`${at}.missing: 已有实际增速与基期时不得同时列入 missing`);
    if (growthMissing && (!Array.isArray(account.notes) || !account.notes.length)) errors.push(`${at}.notes: 必须说明实际增速缺失原因`);
    const source = registry.sources.find((item) => item.id === account.sourceId);
    if (source && (source.releaseId !== gdp.releaseId || source.publishedAt !== gdp.publishedAt || !source.dataYears.includes(account.year))) errors.push(`${at}.sourceId: 来源版本、发布日期或数据年不匹配`);
    if (account.status !== 'official' || account.classification !== 'three-sectors-2018') errors.push(`${at}: 本包只接受 official 三次产业账户`);
    if (!Array.isArray(account.sectors)) { errors.push(`${at}.sectors: 必须是数组`); continue; }
    const sectorIds = account.sectors.map((sector) => sector.sectorId);
    if (sectorIds.join(',') !== 'primary,secondary,tertiary' || new Set(sectorIds).size !== 3) errors.push(`${at}.sectors: 必须依次含三次产业且不重复`);
    if (account.sectors.some((sector) => !isNumber(sector.valueAdded_亿元) || sector.valueAdded_亿元 < 0)) errors.push(`${at}.sectors: 增加值必须有限且非负`);
    const sectorSum = account.sectors.reduce((sum, sector) => sum + sector.valueAdded_亿元, 0);
    const sectorTolerance = account.sectorSumTolerance === undefined ? 0 : account.sectorSumTolerance;
    const allowedTolerance = ['nbs-gdp-2019-final-20201230', 'nbs-gdp-2021-final-20221227'].includes(gdp.releaseId) ? 1 : 0;
    if (sectorTolerance !== allowedTolerance) errors.push(`${at}.sectorSumTolerance: 该发布记录只允许容差 ${allowedTolerance}`);
    if (isNumber(gdp.value) && Math.abs(sectorSum - gdp.value) > allowedTolerance + 1e-9) errors.push(`${at}.sectors: 三次产业合计 ${sectorSum} 不等于 GDP ${gdp.value}（容差 ${allowedTolerance}）`);
  }
  try {
    const canonical = Build.selectCanonicalAccounts(economic);
    if (canonical.some((account) => account.gdp.publishedAt > economic.dataCutoffAt)) errors.push('canonical: 选择了截止日之后的版本');
  } catch (error) { errors.push(error.message); }
  return errors;
}

function validateGrowthLinks(economic, registry) {
  const errors = [], links = economic.growthLinks, canonical = Build.selectCanonicalAccounts(economic, economic.dataCutoffAt), canonicalByYear = new Map(canonical.map((account) => [account.year, account]));
  if (!Array.isArray(links)) return ['economic.growthLinks: 必须是数组'];
  const sourceIds = new Set((registry.sources || []).map((source) => source.id)), linkByFrom = new Map();
  for (const [index, link] of links.entries()) {
    const at = `growthLinks[${index}]`;
    if (!Number.isInteger(link.fromYear) || !Number.isInteger(link.toYear) || link.toYear !== link.fromYear + 1) errors.push(`${at}: fromYear/toYear 必须连续`);
    if (!Number.isInteger(link.baseYear)) errors.push(`${at}.baseYear: 必须是整数`);
    if (!isNumber(link.ratePct) || link.ratePct <= -100) errors.push(`${at}.ratePct: 必须大于 -100%`);
    if (!['initial', 'revised', 'final'].includes(link.releaseStage)) errors.push(`${at}.releaseStage: 无效发布阶段`);
    if (!sourceIds.has(link.sourceId)) errors.push(`${at}.sourceId: 来源不存在`);
    if (!isIsoDate(link.publishedAt) || link.dataCutoffAt !== economic.dataCutoffAt) errors.push(`${at}: 发布日期无效或截止日与经济包不一致`);
    const source = (registry.sources || []).find((item) => item.id === link.sourceId), account = canonicalByYear.get(link.toYear);
    if (!account) errors.push(`${at}.releaseId: 找不到目标年的 canonical GDP 记录`);
    else if (account.gdp.releaseId !== link.releaseId || account.sourceId !== link.sourceId || account.gdp.constantGrowthRatePct !== link.ratePct || account.gdp.constantGrowthBaseYear !== link.baseYear || account.gdp.publishedAt !== link.publishedAt || account.gdp.releaseStage !== link.releaseStage) errors.push(`${at}: 与目标年 canonical GDP 记录的来源、增速、基期或发布版本不一致`);
    if (source && (source.releaseId !== link.releaseId || source.publishedAt !== link.publishedAt || !source.dataYears.includes(link.toYear) || source.dataCutoffAt !== economic.dataCutoffAt)) errors.push(`${at}.sourceId: 来源版本、年份或截止日不匹配`);
    if (linkByFrom.has(link.fromYear)) errors.push(`${at}: 同一 fromYear 存在重复链接`);
    linkByFrom.set(link.fromYear, link);
  }
  const config = economic.decoupling;
  if (config) {
    if (!Number.isInteger(config.seriesStart) || !Number.isInteger(config.seriesEnd) || config.seriesStart >= config.seriesEnd) errors.push('decoupling: seriesStart/seriesEnd 无效');
    else {
      for (let year = config.seriesStart + 1; year <= config.seriesEnd; year++) if (!linkByFrom.has(year - 1)) errors.push(`decoupling: 缺少 ${year - 1}→${year} 实际增速链接`);
      for (const year of config.gapYears || []) if (!Number.isInteger(year.year) || linkByFrom.has(year.year - 1)) errors.push(`decoupling.gapYears: ${year.year} 缺口不能同时存在增长链接`);
    }
  }
  return errors;
}
function componentSum(account, prefix, lands) {
  const components = account[`${prefix}_components_percapita`];
  if (!components || !lands.every((land) => isNumber(components[land]))) return null;
  return lands.reduce((sum, land) => sum + components[land], 0);
}

function validateNefbaReference(economic, registry) {
  const errors = [], ref = economic.nefbaReference || {}, years = ref.years, complete = ref.completeYears, estimated = ref.estimatedTotalOnlyYears;
  if (!Array.isArray(years) || !years.length || years.some((year) => !Number.isInteger(year))) errors.push('nefbaReference.years: 必须是非空整数年份数组');
  if (!Array.isArray(complete) || !Array.isArray(estimated)) errors.push('nefbaReference: completeYears/estimatedTotalOnlyYears 必须是数组');
  if (Array.isArray(years) && Array.isArray(complete) && Array.isArray(estimated)) {
    const assigned = [...complete, ...estimated], uniqueYears = new Set(years), uniqueAssigned = new Set(assigned);
    if (uniqueYears.size !== years.length || uniqueAssigned.size !== assigned.length) errors.push('nefbaReference: 年份或完整/估计分区不得重复');
    const missing = years.filter((year) => !uniqueAssigned.has(year)), extra = assigned.filter((year) => !uniqueYears.has(year));
    if (missing.length || extra.length) errors.push(`nefbaReference: 完整年与估计年必须恰好覆盖 years；缺 ${missing.join(',') || '无'}，多 ${extra.join(',') || '无'}`);
  }
  const required = [
    ['sourceId', 'nefba-2026-workbook', 'calculator/data/NEFBA_2026_public.xlsx'],
    ['baselineSourceId', 'nefba-2026-baseline', 'calculator/data/baselines_2026.json']
  ];
  for (const [field, expectedId, expectedPath] of required) {
    const sourceId = ref[field], source = registry.sources.find((item) => item.id === sourceId);
    if (sourceId !== expectedId || !source) { errors.push(`nefbaReference.${field}: NEFBA 来源不存在或不符合约定`); continue; }
    if (Array.isArray(years) && Array.isArray(source.dataYears) && years.some((year) => !source.dataYears.includes(year))) errors.push(`${sourceId}: dataYears 未覆盖 NEFBA 对照年份`);
    const artifacts = Array.isArray(source.artifacts) ? source.artifacts.filter((artifact) => artifact.availability === 'repository' && artifact.path === expectedPath) : [];
    if (artifacts.length !== 1) errors.push(`${sourceId}: 必须绑定唯一 repository 文件 ${expectedPath}`);
    else if (source.sha256 !== artifacts[0].sha256) errors.push(`${sourceId}: 来源与 repository 文件 SHA-256 必须一致`);
  }
  return errors;
}

function reconcileNefba(economic, baselines) {
  const errors = [], reconciliation = [], missingByYear = {}, ref = economic.nefbaReference || {};
  if (ref.accountEdition !== 'NEFBA 2026' || !isNumber(ref.publishedPerCapitaTolerance) || !isNumber(ref.componentIdentityTolerance)) errors.push('nefbaReference: 版本或容差缺失');
  for (const year of ref.years || []) {
    const account = baselines[ref.country] && baselines[ref.country][String(year)];
    if (!account) { errors.push(`NEFBA ${year}: 账户不存在`); continue; }
    if (!isNumber(account.pop) || account.pop <= 0) errors.push(`NEFBA ${year}: 人口必须为正`);
    if ((ref.completeYears || []).includes(year)) {
      if (account.flag === 'E') errors.push(`NEFBA ${year}: 完整年不得标为估计年`);
      const production = componentSum(account, 'efp', LANDS), consumption = componentSum(account, 'efc', LANDS);
      const imports = componentSum(account, 'efi', TRADE_LANDS), exports = componentSum(account, 'efe', TRADE_LANDS), supply = componentSum(account, 'biocap', SUPPLY_LANDS);
      if ([production, consumption, imports, exports, supply].some((value) => value === null)) { errors.push(`NEFBA ${year}: 完整年分项不齐`); continue; }
      for (const land of TRADE_LANDS) {
        const actual = account.efc_components_percapita[land], expected = account.efp_components_percapita[land] + account.efi_components_percapita[land] - account.efe_components_percapita[land];
        if (Math.abs(actual - expected) > ref.componentIdentityTolerance) errors.push(`NEFBA ${year} ${land}: 消费≠生产+进口−出口`);
      }
      if (Math.abs(account.efc_components_percapita.built - account.efp_components_percapita.built) > ref.componentIdentityTolerance) errors.push(`NEFBA ${year} built: 无贸易分项时消费应等于生产`);
      const checks = {
        production: [account.efp_percapita, production], consumption: [account.efc_percapita, consumption],
        imports: [account.efi_percapita, imports], exports: [account.efe_percapita, exports], biocapacity: [account.biocap_percapita, supply],
        consumptionIdentity: [account.efc_percapita, account.efp_percapita + account.efi_percapita - account.efe_percapita]
      };
      const differences = {};
      for (const [name, [published, calculated]] of Object.entries(checks)) {
        if (!isNumber(published)) { errors.push(`NEFBA ${year} ${name}: 公布总量缺失`); continue; }
        differences[name] = published - calculated;
        if (Math.abs(differences[name]) > ref.publishedPerCapitaTolerance) errors.push(`NEFBA ${year} ${name}: 公布值与计算值差 ${differences[name]} 超过容差`);
      }
      reconciliation.push({ year, differences, tolerances: { component: ref.componentIdentityTolerance, published: ref.publishedPerCapitaTolerance } });
    }
    if ((ref.estimatedTotalOnlyYears || []).includes(year)) {
      if (account.flag !== 'E') errors.push(`NEFBA ${year}: 估计年必须带 flag=E`);
      for (const scalar of ['efp_percapita', 'efi_percapita', 'efe_percapita', 'efc_percapita', 'biocap_percapita']) if (!isNumber(account[scalar])) errors.push(`NEFBA ${year}: 估计年公布总量 ${scalar} 缺失`);
      const componentFields = ['efp_components_percapita', 'efi_components_percapita', 'efe_components_percapita', 'efc_components_percapita', 'biocap_components_percapita', 'area_ha', 'eqf_times_yf'];
      missingByYear[year] = [];
      for (const field of componentFields) {
        const value = account[field];
        if (!value || Object.keys(value).length === 0) missingByYear[year].push(field);
        else errors.push(`NEFBA ${year}: ${field} 不得从其他年份回填`);
      }
    }
  }
  return { errors, reconciliation, missingByYear };
}

function verifyArtifacts(registry, root = REPO_ROOT) {
  const errors = [], warnings = [];
  for (const source of registry.sources) for (const artifact of source.artifacts) {
    const absolute = path.resolve(root, artifact.path);
    if (!absolute.startsWith(path.resolve(root) + path.sep)) { errors.push(`${source.id}: 文件路径越界`); continue; }
    if (!fs.existsSync(absolute)) {
      const message = `${source.id}: ${artifact.availability === 'repository' ? '仓库文件缺失' : '本地原件未提供，CI 不依赖该文件'} (${artifact.path})`;
      (artifact.availability === 'repository' ? errors : warnings).push(message);
      continue;
    }
    const actual = crypto.createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
    if (actual !== artifact.sha256) errors.push(`${source.id}: SHA-256 不匹配 (${artifact.path})`);
  }
  return { errors, warnings };
}

function verifyData(economic, registry, baselines) {
  const sourceResult = validateSources(registry), accountErrors = validateAccounts(economic, registry), growthErrors = validateGrowthLinks(economic, registry), referenceErrors = validateNefbaReference(economic, registry), nefba = reconcileNefba(economic, baselines);
  return { errors: [...sourceResult.errors, ...accountErrors, ...growthErrors, ...referenceErrors, ...nefba.errors], warnings: [], reconciliation: nefba.reconciliation, missingByYear: nefba.missingByYear };
}

function verifyFiles() {
  const { economic, registry } = Build.loadInputs();
  const baselines = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'baselines_2026.json'), 'utf8'));
  const result = verifyData(economic, registry, baselines), artifacts = verifyArtifacts(registry);
  result.errors.push(...artifacts.errors); result.warnings.push(...artifacts.warnings);
  const expected = Build.render(economic, registry);
  if (!fs.existsSync(Build.OUTPUT)) result.errors.push('src/economic_accounts.js: 生成文件不存在');
  else {
    const actual = fs.readFileSync(Build.OUTPUT, 'utf8');
    if (actual !== expected) result.errors.push('src/economic_accounts.js: 与审核 JSON 不一致，请重新生成');
    if (actual.includes('docs/research/') || actual.includes('"artifacts"')) result.errors.push('src/economic_accounts.js: 不得包含本地附件路径或工件清单');
  }
  result.canonicalAccounts = Build.selectCanonicalAccounts(economic);
  return result;
}

if (require.main === module) {
  const result = verifyFiles();
  for (const warning of result.warnings) console.warn(`WARN ${warning}`);
  if (result.errors.length) {
    for (const error of result.errors) console.error(`ERROR ${error}`);
    process.exitCode = 1;
  } else {
    console.log(`economic verification: ${result.canonicalAccounts.length} canonical accounts, ${result.reconciliation.length} complete NEFBA comparisons`);
    for (const row of result.reconciliation) console.log(`NEFBA ${row.year} differences: ${JSON.stringify(row.differences)}`);
    for (const [year, missing] of Object.entries(result.missingByYear)) console.log(`NEFBA ${year} estimated missing: ${missing.join(', ')}`);
  }
}

module.exports = { LANDS, TRADE_LANDS, SUPPLY_LANDS, isIsoDate, validateSources, validateAccounts, validateGrowthLinks, validateNefbaReference, reconcileNefba, verifyArtifacts, verifyData, verifyFiles };
