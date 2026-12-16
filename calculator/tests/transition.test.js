const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { evaluate } = require('../src/core/transition.js');

test('独立加载传统脚本时创建 EF.core 并导出转型服务', () => {
  const source = readFileSync(require.resolve('../src/core/transition.js'), 'utf8');
  const self = {};
  runInNewContext(source, { self });
  assert.equal(typeof self.EF.core.transition.evaluate, 'function');
  assert.equal(self.EF.core.transition.evaluate(example()).paybackYears, 2);
});

function example() {
  function plan(investment, otherBenefits, jobs, income) {
    return { entity: '甲厂', region: '甲地', industry: '制造业', currency: '元', priceBasis: '2025 年不变价',
      startYear: 2026, endYear: 2027, investment,
      annual: [2026, 2027].map(year => ({ year, savings: 0, otherBenefits, operatingCostChange: 2, transitionCost: 1 })),
      employment: { low: jobs, high: jobs + 2, basis: '期末在岗人数', source: '合成名册' },
      income: { low: income, high: income + 100, basis: '居民年人均可支配收入（元）', source: '合成调查' } };
  }
  return { baseline: plan(80, 5, 10, 30000), candidate: plan(110, 20, 6, 29500) };
}

test('零节约时仍计入其他收益，累计恰好归零即回本', () => {
  const data = example();
  const before = structuredClone(data);
  const result = evaluate(data);
  assert.deepEqual(data, before);
  assert.equal(result.status, 'calculated');
  assert.deepEqual(result.cashFlows.map(row => row.cumulative), [-30, -15, 0]);
  assert.equal(result.cashFlows[1].baseline, 2);
  assert.equal(result.cashFlows[1].candidate, 17);
  assert.equal(result.netBenefit, 0);
  assert.equal(result.paybackYears, 2);
  assert.equal(result.paybackStatus, 'recovered');
  assert.equal(result.investmentExceeded, null);
});

test('折现后期内未回本，零折现率与不折现等价', () => {
  const data = example();
  const result = evaluate({ ...data, discountRate: 0.1 });
  assert.ok(Math.abs(result.netBenefit - (-30 + 15 / 1.1 + 15 / 1.21)) < 1e-10);
  assert.equal(result.paybackStatus, 'notRecovered');
  assert.equal(result.paybackYears, null);
  assert.deepEqual(evaluate({ ...data, discountRate: 0 }).cashFlows, evaluate(data).cashFlows);
});

test('折现舍入误差不推迟回本，真实分币差额保留', () => {
  const data = example();
  data.discountRate = 0.1;
  data.candidate.investment = 180;
  data.candidate.annual[0].otherBenefits = 115;
  data.candidate.annual[1].otherBenefits = 5;
  const result = evaluate(data);
  assert.equal(result.paybackYears, 1);
  assert.equal(result.netBenefit, 0);
  data.candidate.annual[0].otherBenefits -= 0.01;
  assert.equal(evaluate(data).paybackStatus, 'notRecovered');
});

test('首次回正后再发生过渡支出，期末净收益仍可为负', () => {
  const data = example();
  data.candidate.annual[0].savings = 12;
  data.candidate.annual[0].operatingCostChange = -1;
  data.candidate.annual[1].transitionCost = 21;
  const result = evaluate(data);
  assert.equal(result.paybackYears, 1);
  assert.equal(result.netBenefit, -5);
});

test('相同方案无增量投入，按候选总投资核对上限', () => {
  const data = example();
  assert.equal(evaluate({ ...data, investmentLimit: 100 }).investmentExceeded, true);
  assert.equal(evaluate({ ...data, investmentLimit: 110 }).investmentExceeded, false);
  const same = evaluate({ ...data, candidate: data.baseline });
  assert.equal(same.paybackStatus, 'noInitialOutlay');
  assert.equal(same.paybackYears, 0);
  assert.equal(same.netBenefit, 0);
});

test('就业减少和居民收入下降分别报告保守差额区间', () => {
  const result = evaluate(example());
  assert.deepEqual(result.employment.change, { low: -6, high: -2 });
  assert.deepEqual(result.income.change, { low: -600, high: -400 });
});

test('来源缺失、口径不同或区间无效时仅相应民生指标未核验', () => {
  for (const field of [null, { source: '' }, { source: 'missing' }, { basis: '工资总额' }, { high: 1 }, { low: null }]) {
    const data = example();
    data.candidate.income = field && { ...data.candidate.income, ...field };
    const result = evaluate(data);
    assert.equal(result.status, 'partial');
    assert.deepEqual(result.income, { status: 'unverified', change: null });
    assert.equal(result.employment.status, 'estimated');
    assert.equal(result.paybackYears, 2);
  }
  const data = example();
  delete data.baseline.employment;
  assert.equal(evaluate(data).employment.change, null);
});

test('主体、地区、行业、币种、价格、期间不匹配拒绝合算', () => {
  for (const key of ['entity', 'region', 'industry', 'currency', 'priceBasis', 'startYear', 'endYear']) {
    const data = example();
    data.candidate[key] = typeof data.candidate[key] === 'number' ? 2028 : '其他';
    assert.ok(evaluate(data).missing.includes(key));
  }
});

test('不补缺项，不接受重复年度、负投资和无效参数', () => {
  for (const change of [d => delete d.baseline.annual[0].savings, d => d.candidate.annual.pop(),
    d => d.candidate.annual[1].year--, d => { d.baseline.investment = -1; },
    d => { d.candidate.annual[0].operatingCostChange = null; }, d => { d.discountRate = -1; },
    d => { d.investmentLimit = NaN; }]) {
    const data = example();
    change(data);
    const result = evaluate(data);
    assert.equal(result.cashFlows, null);
    assert.equal(result.netBenefit, null);
    assert.equal(result.paybackYears, null);
    assert.equal(result.paybackStatus, 'unverified');
  }
});
