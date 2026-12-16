/* 区域扩展：把年度独立指标组装进区域快照并负责展示；公式只在 core 服务中。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    const ui = require('../ui.js');
    module.exports = factory(ui.EF ? ui.EF.ui : ui, require('../core/land.js'), require('../core/environmental.js'), require('../core/sector.js'), require('../core/transition.js'), require('../core/economic_account.js'), require('../economic_accounts.js'));
  } else { root.EF = root.EF || {}; root.EF.pages = root.EF.pages || {}; root.EF.pages.regionalExtensions = factory(root.EF.ui, root.EF.core.land, root.EF.core.environmental, root.EF.core.sector, root.EF.core.transition, root.EF.core.economicAccount, root.EF.economicAccounts); }
}(typeof self !== 'undefined' ? self : this, function (U, L, Environmental, Sector, Transition, EA, economicData) {
  'use strict';
  const ANNUAL_NOTE = '扩展指标均为年度独立口径：不与 gha 相加，不合成评分，也不随年平均日换算。';

  const ENVIRONMENTAL_META = {
    water: { numeratorLabel: '用水量', denominatorLabel: '本地水资源总量', digits: 2, sourceTitle: '深圳市水务局《2023年水务基础统计数据》',
      directionText: '越高表示相对本地当年水量的用水压力越大',
      limits: ['用水可来自调入水等其他来源，比值可以超过 100%；本地水资源总量受当年降水影响。', '不判定超采或可持续，不设阈值，也不推断水质或渔业用地足迹。'] },
    air: { numeratorLabel: 'AQI 优良天数', denominatorLabel: '有效监测天数', digits: 1, sourceTitle: '深圳市生态环境局《2023年深圳市生态环境状况公报》',
      directionText: '越高表示优良日占比越大',
      limits: ['公报未单列站点清单与异常日剔除规则，跨年比较留缺。', '衡量环境质量达标情况，不能反推污染物排放负荷或浓度。'] }
  };
  function environmentalExample() {
    const calculated = Environmental.calculate(Environmental.shenzhen2023());
    const indicator = (key) => ({ ...calculated[key], ...ENVIRONMENTAL_META[key], limits: ENVIRONMENTAL_META[key].limits.slice() });
    return { kind: 'independent-official-example', scope: '深圳市 2023 年官方统计独立示例', addableToGha: false,
      notes: ['示例地域与年份固定，不是当前城市、国家或个人的值。', '两项比值各自单列，不与 gha 相加，不合成综合分数。'],
      water: indicator('water'), air: indicator('air') };
  }

  const SECTOR_EVIDENCE = ['独立分产业六类直接生产 EF，或经审计的投入产出归属（同年、同域、同分类、同价格口径）', '同产品、同单位、同年的实际产量与设计产能'];
  function sectorAttribution(result, input) {
    const country = result.scale === 'country';
    const account = country ? EA.getCanonicalAccount(economicData, { year: result.year }) : EA.fromRegionalInput(input || {}).account;
    const rows = account && Array.isArray(account.sectors) ? account.sectors : [];
    const base = { accountSource: country ? 'country-canonical' : 'city-input', regionId: account ? account.region.id : null,
      regionName: account ? account.region.name : null, year: account ? account.year : null, classification: account ? account.classification : null,
      priceMode: account ? account.gdp.priceMode : null, releaseId: account && account.gdp.releaseId !== 'missing' ? account.gdp.releaseId : null,
      ranked: false, evidenceRequired: SECTOR_EVIDENCE.slice() };
    if (!rows.length) return { ...base, status: 'missing-sectors', method: null, coverage: null, missing: ['sectors', 'evidence', 'capacity'], sectors: [] };
    const calculated = Sector.calculate({ account });
    return { ...base, status: calculated.method ? 'attributed' : 'output-share-only', method: calculated.method, coverage: calculated.coverage,
      missing: calculated.missing.slice(), sectors: calculated.sectors.map((row, index) => ({ ...row, sectorName: rows[index].sectorName || row.sectorId, valueAdded_亿元: L.isNum(rows[index].valueAdded_亿元) ? rows[index].valueAdded_亿元 : null })) };
  }

  const PLANS = [['baseline', '基准方案'], ['candidate', '候选方案']];
  const SHARED_FIELDS = [
    { key: 'entity', label: '承担主体', type: 'text' }, { key: 'region', label: '地区', type: 'text' }, { key: 'industry', label: '行业', type: 'text' },
    { key: 'currency', label: '币种与金额单位', type: 'text' }, { key: 'priceBasis', label: '价格基准', type: 'text' },
    { key: 'startYear', label: '起始年', type: 'year' }, { key: 'endYear', label: '结束年', type: 'year', hint: '含首尾，最长 30 年' }
  ];
  const PLAN_FIELDS = [
    { key: 'investment', label: '期初投资', rule: { min: 0 } }, { key: 'savings', label: '年节约', rule: { min: 0 } },
    { key: 'otherBenefits', label: '年其他收益', rule: { min: 0 } }, { key: 'operatingCostChange', label: '年运营支出变化', rule: {}, hint: '增加为正，减少为负' },
    { key: 'transitionCost', label: '年过渡成本', rule: { min: 0 } }
  ];
  const OPTION_FIELDS = [
    { key: 'discountRatePct', label: '折现率', unit: '%', optional: true, rule: { minExclusive: -100 }, hint: '留空不折现' },
    { key: 'investmentLimit', label: '候选投资上限', optional: true, rule: { min: 0 }, hint: '留空不检查上限' }
  ];
  const LIVELIHOOD = [['employment', '就业'], ['income', '收入']];
  const BOUNDS = [['low', '下界'], ['high', '上界']];
  const MAX_YEARS = 30;
  const DEFAULT_DRAFT = {
    entity: '合成示例企业', region: '示例地区', industry: '示例行业', currency: '万元', priceBasis: '2025 年不变价（假设）', startYear: '2026', endYear: '2027',
    'baseline.investment': '80', 'baseline.savings': '0', 'baseline.otherBenefits': '5', 'baseline.operatingCostChange': '2', 'baseline.transitionCost': '1',
    'candidate.investment': '110', 'candidate.savings': '12', 'candidate.otherBenefits': '8', 'candidate.operatingCostChange': '2', 'candidate.transitionCost': '1',
    discountRatePct: '', investmentLimit: '',
    'employment.basis': '期末在岗人数（人）', 'employment.source': '合成名册（示例）',
    'employment.baseline.low': '10', 'employment.baseline.high': '12', 'employment.candidate.low': '6', 'employment.candidate.high': '8',
    'income.basis': '居民年人均可支配收入（元）', 'income.source': '合成调查（示例）',
    'income.baseline.low': '30000', 'income.baseline.high': '30100', 'income.candidate.low': '29500', 'income.candidate.high': '29600'
  };
  const textValidator = (label, optional) => (raw) => {
    const value = String(raw == null ? '' : raw).trim();
    return value || optional ? { ok: true, value, message: '' } : { ok: false, value, message: '请填写' + label };
  };
  const livelihoodLabel = (indicator, plan, bound) => `${indicator[1]}·${plan[1].slice(0, 2)}${bound[1]}`;
  const TRANSITION_FIELDS = [
    ...SHARED_FIELDS.map((field) => ({ ...field, validate: field.type === 'year' ? U.numberValidator({ label: field.label, integer: true, min: 1900, max: 2100 }) : textValidator(field.label) })),
    ...PLANS.flatMap((plan) => PLAN_FIELDS.map((field) => ({ ...field, key: `${plan[0]}.${field.key}`, label: plan[1].slice(0, 2) + field.label, hint: null, validate: U.numberValidator({ label: plan[1].slice(0, 2) + field.label, ...field.rule }) }))),
    ...OPTION_FIELDS.map((field) => ({ ...field, validate: U.numberValidator({ label: field.label, optional: true, ...field.rule }) })),
    ...LIVELIHOOD.flatMap((indicator) => [
      { key: `${indicator[0]}.basis`, label: indicator[1] + '口径', type: 'text', optional: true, validate: textValidator(indicator[1] + '口径', true) },
      { key: `${indicator[0]}.source`, label: indicator[1] + '来源', type: 'text', optional: true, validate: textValidator(indicator[1] + '来源', true) },
      ...PLANS.flatMap((plan) => BOUNDS.map((bound) => ({ key: `${indicator[0]}.${plan[0]}.${bound[0]}`, label: indicator[1] + plan[1].slice(0, 2) + bound[1], optional: true, validate: U.numberValidator({ label: livelihoodLabel(indicator, plan, bound), optional: true, min: 0 }) })))
    ])
  ];
  const FIELD_BY_KEY = Object.fromEntries(TRANSITION_FIELDS.map((field) => [field.key, field]));

  function parseTransitionDraft(draft) {
    const value = {}, errors = {};
    for (const field of TRANSITION_FIELDS) {
      const res = field.validate(draft ? draft[field.key] : undefined);
      if (res.ok) value[field.key] = res.value; else errors[field.key] = res.message;
    }
    if (!errors.startYear && !errors.endYear) {
      if (value.endYear < value.startYear) errors.endYear = '结束年不能早于起始年';
      else if (value.endYear - value.startYear + 1 > MAX_YEARS) errors.endYear = `分析期最长 ${MAX_YEARS} 年（含首尾）`;
    }
    for (const [indicator, label] of LIVELIHOOD) for (const [plan, planLabel] of PLANS) {
      const lowKey = `${indicator}.${plan}.low`, highKey = `${indicator}.${plan}.high`;
      if (!errors[lowKey] && !errors[highKey] && L.isNum(value[lowKey]) && L.isNum(value[highKey]) && value[lowKey] > value[highKey]) errors[highKey] = `${label}${planLabel.slice(0, 2)}上界不能小于下界`;
    }
    if (Object.keys(errors).length) return { ok: false, errors };
    const years = value.endYear - value.startYear + 1;
    const plan = (name) => {
      const out = { entity: value.entity, region: value.region, industry: value.industry, currency: value.currency, priceBasis: value.priceBasis, startYear: value.startYear, endYear: value.endYear, investment: value[`${name}.investment`],
        annual: Array.from({ length: years }, (_, index) => ({ year: value.startYear + index, savings: value[`${name}.savings`], otherBenefits: value[`${name}.otherBenefits`], operatingCostChange: value[`${name}.operatingCostChange`], transitionCost: value[`${name}.transitionCost`] })) };
      for (const [indicator] of LIVELIHOOD) {
        const basis = value[`${indicator}.basis`], source = value[`${indicator}.source`], low = value[`${indicator}.${name}.low`], high = value[`${indicator}.${name}.high`];
        if (basis && source && L.isNum(low) && L.isNum(high)) out[indicator] = { low, high, basis, source };
      }
      return out;
    };
    return { ok: true, errors, input: { baseline: plan('baseline'), candidate: plan('candidate'), discountRate: value.discountRatePct === null ? null : value.discountRatePct / 100, investmentLimit: value.investmentLimit } };
  }
  function evaluateTransition(input) {
    const evaluation = Transition.evaluate(L.clone(input));
    return evaluation.status === 'unverified' ? { ok: false, messages: ['转型核心未能计算：' + evaluation.missing.join('、')] } : { ok: true, evaluation };
  }
  const TRANSITION_NOTES = ['合成示例：数值是可编辑的假设，不是真实项目，本项目未核验。', '各年流量按所填年值相同（简化输入）；GDP 增量、企业现金流、财政预算和居民收入须分别说明。', '结果只描述给定假设下的收支与民生区间，不构成现实政策结论。'];

  function build(result, input, appliedTransition) {
    if (!result || result.period === 'observed') return null;
    const transition = appliedTransition
      ? { status: 'applied', kind: 'synthetic-example', input: L.clone(appliedTransition.input), evaluation: L.clone(appliedTransition.evaluation), notes: TRANSITION_NOTES.slice() }
      : { status: 'not-applied', kind: 'synthetic-example', input: null, evaluation: null, notes: ['尚未应用合成现金流示例，快照不含现金流结果。'] };
    return { period: 'annual', notes: [ANNUAL_NOTE], environmental: environmentalExample(), sector: sectorAttribution(result, input), transition };
  }

  const pending = (value, digits) => (L.isNum(value) ? U.fmt(value, digits) : '待补');
  const amount = (value) => (L.isNum(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: 8 }) : '—');
  const signedAmount = (value) => (!L.isNum(value) ? '—' : (value > 0 ? '+' : value < 0 ? '−' : '±') + amount(Math.abs(value)));
  const ratioText = (indicator) => (L.isNum(indicator.ratio) ? (indicator.ratio * 100).toFixed(indicator.digits) + '%' : '缺测');
  const metaList = (items) => U.el('dl', { class: 'econ-meta' }, items.flatMap(([term, value]) => [U.el('dt', { text: term }), U.el('dd', null, [value])]));
  const sourceLink = (indicator) => (EA.isHttpsUrl(indicator.source) ? U.el('a', { href: indicator.source, target: '_blank', rel: 'noopener noreferrer', text: indicator.sourceTitle + ' ↗' }) : (indicator.sourceTitle || '来源缺失'));
  const regionLabel = (result) => (result.scale === 'country' ? '中国' : result.name ? result.name : '当前城市');

  function environmentalRows(env) {
    return ['water', 'air'].map((key) => { const x = env[key]; return [x.name, `${x.numeratorLabel} ${amount(x.numerator)} ${x.unit}`, `${x.denominatorLabel} ${amount(x.denominator)} ${x.unit}`, ratioText(x), `${x.year} 年 · ${x.region}`, x.directionText]; });
  }
  function environmentalPanel(env, result) {
    const indicator = (key) => {
      const x = env[key];
      return U.el('article', { class: 'ext-indicator', 'data-ext-indicator': key }, [
        U.el('h4', { text: x.name }),
        U.el('strong', { class: 'ext-ratio', text: ratioText(x) }),
        U.el('p', { class: 'compare-note', text: x.directionText }),
        metaList([['分子', `${x.numeratorLabel} ${amount(x.numerator)} ${x.unit}`], ['分母', `${x.denominatorLabel} ${amount(x.denominator)} ${x.unit}`], ['年份与地域', `${x.year} 年 · ${x.region}`], ['方法', x.method], ['官方来源', sourceLink(x)]]),
        x.missing.length ? U.notice('warn', '缺测（未补值）', x.missing) : null,
        U.el('ul', { class: 'ext-limits', 'aria-label': x.name + '的限制' }, x.limits.map((text) => U.el('li', { text })))
      ]);
    };
    return [
      U.notice('info', '深圳市 2023 年官方独立示例', `不是${regionLabel(result)}或个人的值；两项比值各自单列，不与 gha 相加，也不合成评分。`),
      U.el('div', { class: 'ext-indicators' }, [indicator('water'), indicator('air')])
    ];
  }

  const SECTOR_MISSING_LABELS = { valueAdded_亿元: '增加值', capacity: '产能（同产品、同单位、同年）', footprint: '独立分产业 EF', sectors: '分产业增加值', evidence: '归属证据', conflicts: '归属冲突未解决', scope: '归属口径不一致', sectorId: '产业行不匹配', method: '归属方法不可用', io: '投入产出凭据不全', account: '经济账户不可用' };
  const CLASSIFICATION_LABELS = { 'three-sectors-2018': '三次产业（2018 划分）' };
  const sectorMissing = (keys) => [...new Set(keys.map((key) => SECTOR_MISSING_LABELS[key] || key))];
  const SECTOR_HEAD = [{ label: '产业' }, { label: '增加值（亿元）', num: true }, { label: '产出占比', num: true }, { label: '产业 EF（gha）', num: true }, { label: 'EF 强度（gha/万元）', num: true }, { label: '生产率（万元/gha）', num: true }, { label: '产能利用率', num: true }, { label: '缺项' }];
  const sectorRows = (sector) => sector.sectors.map((row) => [row.sectorName, amount(row.valueAdded_亿元), L.isNum(row.valueAddedShare) ? U.pct(row.valueAddedShare, 1) : '待补', pending(row.footprint_gha, 0), pending(row.intensity_ghaPer10kCny, 4), pending(row.productivity_10kCnyPerGha, 4), L.isNum(row.capacityUtilization) ? U.pct(row.capacityUtilization, 1) : '待补', sectorMissing(row.missing).join('、') || '无']);
  function sectorAccountText(sector) {
    const name = `${sector.regionName || '未命名地区'} ${sector.year || '年份未填'}`;
    return sector.accountSource === 'country-canonical' ? `${name}（国家官方经济账户）` : `${name}（本页城市经济输入）`;
  }
  function sectorMeta(sector) {
    return [['经济账户', sectorAccountText(sector)], ['产业分类', CLASSIFICATION_LABELS[sector.classification] || sector.classification || '缺失'], ['价格口径', sector.priceMode === 'current' ? '现价' : sector.priceMode === 'constant' ? '不变价' : '缺失'], ['发布版本', sector.releaseId || '缺失'],
      ['归属证据', sector.method ? sector.method : '缺：未提供独立分产业 EF 或经审计的投入产出归属'], ['覆盖率', L.isNum(sector.coverage) ? U.pct(sector.coverage, 1) : '—']];
  }
  function sectorPanel(sector) {
    const notes = ['不排名；不按增加值占比分配 EF，也不由占比反推强度、生产率或产能利用率。', '产出占比来自官方增加值，合计可能因修约不等于 100%。'];
    if (sector.status === 'missing-sectors') return [
      U.notice('warn', '当前账户没有分产业增加值', [`${sectorAccountText(sector)}没有 sectors 行，产出占比、EF 强度、生产率和产能利用率均待补。`, ...sector.evidenceRequired.map((text) => '缺件：' + text)]),
      metaList(sectorMeta(sector)),
      U.el('p', { class: 'compare-note', text: notes[0] })
    ];
    return [
      sector.method ? null : U.notice('warn', '缺独立分产业 EF 与产能证据', sector.evidenceRequired.map((text) => '缺件：' + text)),
      U.dataTable(SECTOR_HEAD, sectorRows(sector), { class: 'ext-table', label: '产业产出占比与足迹归属' }),
      metaList(sectorMeta(sector)),
      ...notes.map((text) => U.el('p', { class: 'compare-note', text }))
    ];
  }

  const PAYBACK_TEXT = { recovered: (years) => `第 ${years} 年`, noInitialOutlay: () => '无新增净投入', notRecovered: () => '期内未回本' };
  function rangeText(impact) {
    if (!impact || impact.status !== 'estimated' || !impact.change) return '未核验';
    const { low, high } = impact.change;
    return `${signedAmount(low)} 至 ${signedAmount(high)}${low < 0 && high > 0 ? '（方向未定）' : ''}`;
  }
  function transitionSummary(transition, print) {
    const e = transition.evaluation, input = transition.input, unit = input.baseline.currency, end = input.baseline.endYear, discounted = e.discountRate !== null;
    const flows = e.cashFlows, initial = flows[0];
    const kpis = [
      { k: '候选新增期初投资', v: signedAmount(-initial.net), u: unit },
      { k: discounted ? '期末净现值' : '期末累计净收益', v: signedAmount(e.netBenefit), u: `${unit}${discounted ? ' · 折现率 ' + U.fmt(e.discountRate * 100, 2) + '%' : ' · 不折现'}`, tone: e.netBenefit < 0 ? 'bad' : 'ok' },
      { k: '回收期', v: PAYBACK_TEXT[e.paybackStatus](e.paybackYears), u: e.paybackStatus === 'notRecovered' ? `到 ${end} 年累计仍为负，不外推` : '累计差额首次回正', tone: e.paybackStatus === 'notRecovered' ? 'bad' : 'ok' },
      { k: '投资上限', v: e.investmentExceeded === null ? '未设' : e.investmentExceeded ? '超出上限' : '未超上限', u: input.investmentLimit === null ? '不检查' : `上限 ${amount(input.investmentLimit)} ${unit}`, tone: e.investmentExceeded ? 'bad' : '' },
      { k: '就业变化', v: rangeText(e.employment), u: e.employment.status === 'estimated' ? e.employment.basis : '缺来源、口径或区间' },
      { k: '收入变化', v: rangeText(e.income), u: e.income.status === 'estimated' ? e.income.basis : '缺来源、口径或区间' }
    ];
    const unverified = LIVELIHOOD.filter(([key]) => e[key].status !== 'estimated').map(([, label]) => `${label}：缺来源、口径或区间，未按 0 计。`);
    const head = [{ label: '期' }, { label: '年份' }, { label: `基准流量（${unit}）`, num: true }, { label: `候选流量（${unit}）`, num: true }, { label: '差额', num: true }, ...(discounted ? [{ label: '折现差额', num: true }] : []), { label: '累计差额', num: true }];
    const rows = flows.map((row) => ({ cls: row.period === e.paybackYears && e.paybackStatus === 'recovered' ? 'is-total' : null, cells: [row.period === 0 ? '期初' : `第 ${row.period} 年`, row.period === 0 ? '—' : String(row.year), signedAmount(row.baseline), signedAmount(row.candidate), signedAmount(row.net), ...(discounted ? [signedAmount(row.present)] : []), signedAmount(row.cumulative)] }));
    const scope = `${input.baseline.entity} · ${input.baseline.region} · ${input.baseline.industry} · ${input.baseline.priceBasis} · ${input.baseline.startYear}–${end} 年`;
    return [
      U.el('p', { class: 'compare-note', 'data-ext': 'transition-scope', text: '两方案共用口径：' + scope }),
      U.kpiGrid(kpis),
      e.paybackStatus === 'notRecovered' ? U.notice('bad', '期内未回本', `到 ${end} 年累计差额为 ${signedAmount(e.netBenefit)} ${unit}，不外推回收期。`) : null,
      e.paybackStatus === 'recovered' && e.netBenefit < 0 ? U.notice('warn', '回本后累计又转负', `首次回本在第 ${e.paybackYears} 年，期末累计为 ${signedAmount(e.netBenefit)} ${unit}。`) : null,
      e.investmentExceeded ? U.notice('bad', '超出投资上限', `候选期初投资 ${amount(input.candidate.investment)} ${unit} 超过上限 ${amount(input.investmentLimit)} ${unit}。`) : null,
      unverified.length ? U.notice('warn', '民生影响未核验', unverified) : null,
      U.dataTable(head, rows, { class: 'ext-table', label: '合成现金流', focusable: print ? false : undefined }),
      U.el('p', { class: 'compare-note', text: '差额 = 候选 − 基准；年流量 = 节约 + 其他收益 − 运营支出变化 − 过渡成本，由转型核心计算。' }),
      ...transition.notes.map((text) => U.el('p', { class: 'compare-note', text }))
    ];
  }

  function report(ext, period) {
    const table = (head, rows) => U.dataTable(head, rows, { focusable: false });
    const env = ext.environmental, sector = ext.sector, transition = ext.transition;
    const box = U.el('section', { class: 'ext-print' }, [
      U.el('h2', { text: '区域扩展（年度独立口径）' }),
      U.el('p', { class: 'mini', text: ext.notes.join('') + (period === 'day' ? '当前为年平均日视图，扩展指标仍按年度显示。' : '') }),
      U.el('h3', { text: '独立环境指标：深圳市 2023 年官方示例（不是当前地区或个人的值）' }),
      table([{ label: '指标' }, { label: '分子' }, { label: '分母' }, { label: '比值', num: true }, { label: '年份与地域' }, { label: '方向' }], environmentalRows(env)),
      U.el('ul', null, ['water', 'air'].flatMap((key) => [U.el('li', { text: `${env[key].sourceTitle}：${env[key].source}` }), ...env[key].limits.map((text) => U.el('li', { text }))])),
      U.el('h3', { text: `产业归属：${sectorAccountText(sector)}` })
    ]);
    if (sector.status === 'missing-sectors') box.appendChild(U.notice('warn', '当前账户没有分产业增加值', sector.evidenceRequired.map((text) => '缺件：' + text)));
    else box.append(table(SECTOR_HEAD, sectorRows(sector)), U.el('p', { class: 'mini', text: '不排名；不按增加值占比分配 EF 或反推强度、生产率与产能利用率。' + (sector.method ? '' : '缺件：' + sector.evidenceRequired.join('；') + '。') }));
    box.appendChild(U.el('h3', { text: '转型现金流（合成示例）' }));
    if (transition.status === 'applied') box.append(...transitionSummary(transition, true).filter(Boolean));
    else box.appendChild(U.el('p', { class: 'mini', text: transition.notes.join('') }));
    return box;
  }

  const PANELS = [['environmental', '水与空气'], ['sector', '产业归属'], ['transition', '转型现金流']];
  function create() {
    const state = { panel: 'environmental', draft: { ...DEFAULT_DRAFT }, applied: null, attempt: null };
    function attach(result, input) {
      if (!result) return result;
      const ext = build(result, input, state.applied);
      if (ext) result.extensions = ext; else delete result.extensions;
      return result;
    }
    /* 只有通过校验且核心可计算的草稿才替换已应用方案；失败时保留上一次有效结果。 */
    function applyTransition(draft) {
      const parsed = parseTransitionDraft(draft);
      if (!parsed.ok) return { ok: false, errors: parsed.errors, messages: Object.values(parsed.errors) };
      const outcome = evaluateTransition(parsed.input);
      if (!outcome.ok) return { ok: false, errors: {}, messages: outcome.messages };
      state.applied = { input: parsed.input, evaluation: outcome.evaluation };
      return { ok: true, evaluation: outcome.evaluation };
    }
    function clearTransition() { state.applied = null; }
    function transitionPanel(republish) {
      const status = U.el('p', { class: 'scenario-status ext-status', 'data-ext': 'status', role: 'status' }), output = U.el('div', { class: 'ext-output', 'data-ext': 'output' }), controls = {};
      const livelihood = U.el('details', { class: 'disclosure ext-livelihood' });
      const fieldNode = (key, compact) => {
        const def = FIELD_BY_KEY[key];
        const control = U.numberField({ key: 'transition.' + key, label: def.label, unit: def.unit, value: state.draft[key], optional: !!def.optional, hint: def.hint || null, validate: def.validate, onChange: () => {} });
        if (compact) control.node.querySelector('.field-label').classList.add('sr-only');
        if (def.type === 'text') control.input.setAttribute('inputmode', 'text');
        if (def.type === 'year') control.input.setAttribute('inputmode', 'numeric');
        control.input.addEventListener('input', () => { state.draft[key] = control.input.value; if (state.attempt) { state.attempt = null; const stale = output.querySelector('.ext-attempt'); if (stale) stale.remove(); } syncStatus(); });
        controls[key] = control; return control.node;
      };
      const fieldset = (legend, children) => U.el('fieldset', { class: 'ext-fieldset' }, [U.el('legend', { text: legend }), ...children]);
      const fields = (keys) => U.el('div', { class: 'ext-fields' }, keys.map((key) => fieldNode(key)));
      /** 紧凑矩阵：首列为行名，其余列各放一个输入框；可见列头只作视觉提示，输入框保留完整的隐藏标签。 */
      const matrix = (columns, rows) => U.el('div', { class: 'ext-matrix', style: `--ext-cols:${columns.length}` }, [
        U.el('span', { class: 'ext-matrix-head', 'aria-hidden': 'true', text: '项目' }), ...columns.map((text) => U.el('span', { class: 'ext-matrix-head', 'aria-hidden': 'true', text })),
        ...rows.flatMap(([title, hint, keys]) => [U.el('span', { class: 'ext-matrix-row' }, [U.el('span', { text: title }), hint ? U.el('small', { class: 'field-hint', text: hint }) : null]), ...keys.map((key) => fieldNode(key, true))])
      ]);
      livelihood.append(U.el('summary', null, [U.icon('user'), U.el('span', { text: '就业与收入证据（缺来源或区间时标为未核验）' }), U.el('span', { class: 'section-chevron' }, [U.icon('down')])]),
        U.el('div', { class: 'disclosure-body ext-plans' }, LIVELIHOOD.map(([indicator, label]) => fieldset(label, [fields([`${indicator}.basis`, `${indicator}.source`]), matrix(BOUNDS.map(([, text]) => text), PLANS.map(([plan, planLabel]) => [planLabel, null, BOUNDS.map(([bound]) => `${indicator}.${plan}.${bound}`)]))]))));
      const sameAsApplied = (parsed) => !!state.applied && parsed.ok && JSON.stringify(parsed.input) === JSON.stringify(state.applied.input);
      function syncStatus() {
        const parsed = parseTransitionDraft(state.draft), applied = !!state.applied;
        let mode, text;
        if (!parsed.ok) { mode = 'invalid'; text = applied ? '输入无效，不能应用；快照、导出与打印仍是上次应用的现金流。' : '输入无效，不能应用；快照不含现金流。修正标红字段后再应用。'; }
        else if (sameAsApplied(parsed)) { mode = 'applied'; text = '已应用：区域快照、导出与打印包含这组合成假设。'; }
        else if (applied) { mode = 'pending'; text = '有未应用的修改：下方与导出仍是上次应用的结果，按“应用到快照”或 Enter 更新。'; }
        else { mode = 'idle'; text = '尚未应用：区域快照与导出不含现金流，按“应用到快照”或 Enter 计算这组合成示例。'; }
        status.setAttribute('data-state', mode); if (status.textContent !== text) status.textContent = text;
      }
      function renderOutput() {
        U.clear(output);
        if (state.attempt) output.appendChild(U.el('div', { class: 'ext-attempt' }, [U.notice('bad', '未应用：输入无效', [...state.attempt.messages, state.applied ? '下方保留上次应用的结果。' : '快照仍不含现金流。'])]));
        if (state.applied) output.append(...transitionSummary({ status: 'applied', input: state.applied.input, evaluation: state.applied.evaluation, notes: TRANSITION_NOTES }).filter(Boolean));
        syncStatus();
      }
      function showErrors(errors) {
        for (const [key, message] of Object.entries(errors)) controls[key].setError(message);
        const first = TRANSITION_FIELDS.find((field) => errors[field.key]);
        if (first) { if (livelihood.contains(controls[first.key].input)) livelihood.open = true; controls[first.key].input.focus(); }
      }
      function apply() {
        const outcome = applyTransition(state.draft);
        if (!outcome.ok) { state.attempt = { messages: outcome.messages }; renderOutput(); showErrors(outcome.errors); return; }
        state.attempt = null; republish(); renderOutput();
      }
      function clearApplied() { clearTransition(); state.attempt = null; republish(); renderOutput(); }
      function restoreExample() {
        state.draft = { ...DEFAULT_DRAFT }; state.attempt = null;
        for (const [key, control] of Object.entries(controls)) control.setValue(DEFAULT_DRAFT[key]);
        renderOutput();
      }
      const form = U.el('form', { class: 'ext-form', novalidate: true, 'aria-label': '转型现金流合成假设', onsubmit: (event) => { event.preventDefault(); apply(); } }, [
        fieldset('共同口径（两方案一致）', [fields(SHARED_FIELDS.map((field) => field.key))]),
        fieldset('两方案金额（单位同上；年值各年相同）', [matrix(PLANS.map(([, label]) => label), PLAN_FIELDS.map((field) => [field.label, field.hint || null, PLANS.map(([plan]) => `${plan}.${field.key}`)]))]),
        fieldset('选项', [fields(OPTION_FIELDS.map((field) => field.key))]),
        livelihood,
        U.el('div', { class: 'page-actions' }, [
          U.button({ text: '应用到快照', icon: 'check', kind: 'primary', attrs: { type: 'submit', 'data-ext': 'apply' } }),
          U.button({ text: '清除现金流', icon: 'reset', kind: 'ghost', attrs: { 'data-ext': 'clear' }, onClick: clearApplied }),
          U.button({ text: '恢复示例', icon: 'undo', kind: 'ghost', attrs: { 'data-ext': 'restore' }, onClick: restoreExample })
        ]),
        status
      ]);
      const initial = parseTransitionDraft(state.draft);
      if (!initial.ok) for (const [key, message] of Object.entries(initial.errors)) controls[key].setError(message);
      renderOutput();
      return [U.notice('warn', '合成示例，不是真实项目', TRANSITION_NOTES[0] + '未回本、缺民生证据或超投资上限会单独标出，不给现实政策结论。'), form, output];
    }
    function card(result, options = {}) {
      const ext = result && result.extensions;
      if (!ext) return U.el('span', { hidden: true });
      const republish = options.republish || (() => {});
      const content = { environmental: environmentalPanel(ext.environmental, result), sector: sectorPanel(ext.sector), transition: transitionPanel(republish) };
      const panels = PANELS.map(([key, label]) => U.el('div', { class: 'ext-panel', id: U.nextId('ext-panel'), role: 'group', 'aria-label': label, 'data-ext-panel': key, hidden: key !== state.panel }, content[key].filter(Boolean)));
      const control = U.segmented({ field: '扩展指标', value: state.panel, options: PANELS, onChange: (value) => { state.panel = value; for (const panel of panels) panel.hidden = panel.getAttribute('data-ext-panel') !== value; } });
      control.node.querySelectorAll('[role=radio]').forEach((button) => { const panel = panels.find((node) => node.getAttribute('data-ext-panel') === button.getAttribute('data-value')); button.setAttribute('aria-controls', panel.id); });
      return U.card({ title: '区域扩展（年度独立口径）', sub: '水与空气、产业归属、转型现金流各自单列，不与 gha 相加', icon: 'layers', class: 'ext-card' }, [
        options.period === 'day' ? U.notice('info', '仍按年度显示', '当前为年平均日视图；扩展指标是年度独立口径，不做 ÷365 换算。') : null,
        U.el('div', { class: 'ext-controls' }, [control.node]),
        ...panels
      ]);
    }
    return { attach, card, applyTransition, clearTransition };
  }

  return { create, build, report, parseTransitionDraft, evaluateTransition, environmentalExample, sectorAttribution, DEFAULT_DRAFT };
}));
