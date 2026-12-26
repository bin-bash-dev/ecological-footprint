/* 打印服务：只消费结果中心提供的快照，并复用其展示周期。 */
(function (root) {
  'use strict';
  function create({ P, C, Cases, Classroom, U, Scale, observationReport, extensionsReport }) {
    const { el, fmt, pct } = U, scale = Scale || root.EF.core.scale;
    const extensionReport = extensionsReport || (root.EF && root.EF.pages && root.EF.pages.regionalExtensions ? root.EF.pages.regionalExtensions.report : null);
    const labels = { classroom: '个人', classroomLab: '课堂', personal: '个人研究版', simplePersonal: '个人', regional: '区域', case: '算例复现' };
    const table = (head, rows) => U.dataTable(head, rows, { focusable: false });
    const landName = (land) => (C.LAND_DISPLAY_NAMES || C.LAND_NAMES)[land];
    function caseBiocapacity(res) {
      const bc = res.biocapacity;
      return el('div', { class: 'stack-col' }, [el('h4', { text: '生物承载力（2026 版参数）' }), table([{ label: '地类' }, { label: 'gha', num: true }], C.LANDS.map((land) => [C.LAND_NAMES[land], fmt(bc.gha_by_land[land], 4)])), el('p', { text: `已知地类承载力小计 ${fmt(bc.known_gha, 2)} gha。` }), U.notice('warn', null, res.note)]);
    }
    const missingLabel = (key) => key.startsWith('bio.') && C.LAND_NAMES[key.slice(4)] ? C.LAND_NAMES[key.slice(4)] + '产品（没有数据行）' : key;
    function appendRegionalNotices(area, res, period) {
      if (res.bc.missing && res.bc.missing.length) { const subtotal = res.bc.known_gha === null ? '' : `已知地类小计 ${fmt(scale.valueForPeriod(res.bc.known_gha, period), period === 'day' ? 8 : 2)} gha/${period === 'day' ? '日' : '年'}。`; area.appendChild(U.notice('warn', '土地面积不完整', `缺少${res.bc.missing.join('、')}面积。${subtotal}暂不计算总承载力和赤字。无该地类请填 0。`)); }
      if (res.ef_production.missing && res.ef_production.missing.length) area.appendChild(U.notice('warn', '生产足迹仅为已知项小计', `缺少 ${res.ef_production.missing.map(missingLabel).join('、')}，暂不判断赤字或盈余。`));
    }
    const totalText = (value) => typeof value !== 'number' || !isFinite(value) ? '—' : Math.abs(value) >= 1000 ? Math.round(value).toLocaleString('zh-CN') : fmt(value, 2);
    function appendCityTotals(area, r, period, unit, digits) {
      const value = (x) => scale.valueForPeriod(x, period), flow = period === 'day' ? 'gha/日' : 'gha/年', bc = r.bc, efc = r.ef_consumption;
      const productionPartial = r.ef_production.missing.length > 0, mixed = r.trade_adjusted, productionLabel = r.ef_production.scope === 'terminal-demand-mixed' ? '终端能源需求' : '生产口径';
      const rows = [[productionPartial ? `生态足迹（${productionLabel}已知项小计）` : `生态足迹（${productionLabel}）`, productionPartial ? r.ef_production.known_gha : r.ef_production.gha, productionPartial ? r.ef_production.known_per_capita : r.ef_production.per_capita], efc ? ['生态足迹（完整消费）', efc.gha, efc.per_capita] : null, mixed ? [mixed.missing.length ? '生物贸易调整已知项（非完整合计）' : '生物贸易调整后合计（混合口径）', mixed.missing.length ? mixed.known_gha : mixed.gha, mixed.missing.length ? mixed.known_per_capita : mixed.per_capita] : null, ['承载力（不扣 12%）', bc.gha, bc.per_capita], ['承载力（扣 12%）', bc.gha_deducted, bc.per_capita_deducted], ['赤字/盈余（扣 12%）', r.deficit_gha_deducted, r.deficit_per_capita_deducted], ['赤字/盈余（不扣 12%）', r.deficit_gha, r.deficit_per_capita], efc ? ['消费口径赤字/盈余（扣 12%）', r.consumption_deficit_gha_deducted, r.consumption_deficit_per_capita_deducted] : null].filter(Boolean);
      area.append(el('h2', { text: '全市总量与城市人均' }), el('p', { class: 'mini', text: `核算年份 ${r.year || '未填'} · 人口分母 ${r.population.toLocaleString('zh-CN')} 人，城市人均 = 全市总量 ÷ 人口（只换算一次）· 承载力扣 12% 与不扣分列` }),
        table([{ label: '指标' }, { label: '全市总量（' + flow + '）', num: true }, { label: '城市人均（' + unit + '）', num: true }], rows.map(([label, total, perCapita]) => [label, totalText(value(total)), fmt(value(perCapita), digits)])));
    }
    function sixClassCell(side, value) { return !side ? '—' : side.status === 'not_applicable' ? '不适用' : side.status === 'known' ? totalText(value(side.total_gha)) : side.known_gha === null ? '待补' : '已知 ' + totalText(value(side.known_gha)); }
    function appendSixClasses(area, r, period) {
      const six = r.six_classes; if (!six) return;
      const value = (x) => scale.valueForPeriod(x, period), trade = !!six.totals.consumption, completeConsumption = !!(six.totals.consumption && six.totals.consumption.completeConsumption), productionLabel = six.totals.production.scope === 'terminal-demand-mixed' ? '终端需求' : '生产需求', sides = { production: '生产', bioImports: '调入', bioExports: '调出', electricityImports: '电力调入', electricityExports: '电力调出', fuelUpstreamCarbonImports: '燃料上游调入', fuelUpstreamCarbonExports: '燃料上游调出', embodiedCarbonImports: '隐含碳调入', embodiedCarbonExports: '隐含碳调出', eeioCarbonImports: 'EEIO 调入', eeioCarbonExports: 'EEIO 调出', supply: '供给' };
      area.append(el('h2', { text: `六类需求与五类供给（全市总量 ${period === 'day' ? 'gha/日' : 'gha/年'}）` }), table([{ label: '地类' }, { label: productionLabel, num: true }, ...(trade ? [{ label: completeConsumption ? '完整消费需求' : '贸易调整混合结果', num: true }] : []), { label: '供给', num: true }, { label: '缺项' }, { label: '系数来源' }],
        six.rows.map((row) => [landName(row.land), sixClassCell(row.production, value), ...(trade ? [sixClassCell(row.consumption, value)] : []), row.supply_applicable ? sixClassCell(row.supply, value) : '不适用', row.missing.map((item) => `${sides[item.side]}：${item.question}`).join('；') || '无', row.sources.map((item) => item.label + (item.years.length ? `（${item.years.join('、')}）` : '')).join('；') || '—'])),
        el('p', { class: 'mini', text: '碳足迹只有需求，碳吸收地供给不适用；林地承载力只计一次。' + (trade ? completeConsumption ? '完整消费需求 = 生产 + 各类调入 − 调出。' : '当前列为生物贸易调整混合结果，不是完整消费。' : '') }));
    }
    function appendComparison(area, r, period, unit, digits) {
      const cmp = r.comparison; if (!cmp) return;
      const value = (x) => scale.valueForPeriod(x, period), { person, city, country } = cmp.columns, none = person.status === 'missing';
      const per = (column, x) => column.status === 'missing' ? '未填写' : fmt(value(x), digits);
      const labelled = (text, column) => column.status === 'partial' ? text + '（待补）' : text;
      const snap = person.snapshot;
      area.append(el('h2', { text: '跨尺度对照（人均，' + unit + '）' }),
        el('p', { class: 'mini', text: none ? '本人列：尚无个人研究版有效问卷。' : `本人列：${snap && snap.source === 'saved-draft' ? '本机保存的最近有效问卷' : '个人研究版最近有效快照 #' + (snap ? snap.sequence : '')}${snap && snap.published_at ? '（' + snap.published_at + '）' : ''}；城市与国家列来自本次区域快照。` }),
        table([{ label: '项目' }, { label: '本人问卷', num: true }, { label: '城市人均', num: true }, { label: `${country.name} ${country.year}`, num: true }], [
          ...C.LANDS.map((land) => [landName(land), per(person, person.percapita_by_land[land]), labelled(fmt(value(city.percapita_by_land[land]), digits), city), fmt(value(country.percapita_by_land[land]), digits)]),
          ['合计', labelled(per(person, person.per_capita), person), labelled(fmt(value(city.per_capita), digits), city), fmt(value(country.per_capita), digits)],
          ['压力倍数 EF/BC', none ? '未填写' : fmt(person.pressure_ratio, 2), `${fmt(city.pressure_ratio, 2)}（扣 12%：${fmt(city.pressure_ratio_deducted, 2)}）`, fmt(country.pressure_ratio, 2)]
        ]),
        table([{ label: '项目' }, { label: '本人问卷' }, { label: '城市人均' }, { label: `${country.name} ${country.year}` }], [
          ['年份', person.year_note, city.year ? city.year + ' 年' : '未填', country.year + ' 年'], ['人口分母', person.denominator, city.denominator, country.denominator],
          ['核算范围', person.boundary, city.boundary, country.boundary], ['参数选择', person.parameters || '未记录', city.parameters || '未记录', country.parameters || '—'], ['压力参照', person.pressure_reference, city.pressure_reference + '（扣与不扣 12% 分列）', country.pressure_reference], ['12% 扣除', person.deduction, city.deduction, country.deduction]
        ]),
        el('ul', null, cmp.differences.map((diff) => el('li', { text: `${diff.label}：${diff.status === 'reference' ? U.signed(value(diff.value), digits) + ' ' + unit : diff.status === 'blocked' ? diff.reason : '不相减，只解释差别'}。${diff.cautions.join('')}` }))),
        ...cmp.notes.map((text) => el('p', { class: 'mini', text })));
    }
    function appendPressure(area, pressure, period, unit) {
      if (!pressure) return;
      area.append(el('h2', { text: '环境压力（可追溯指标）' }), U.kpiGrid([{ k: '压力倍数（EF/BC）', v: fmt(pressure.pressure_ratio, 2), u: '需求 ÷ 承载力' }, { k: pressure.deficit_per_capita === null ? '供需差额（待补数据）' : '生态赤字/盈余', v: fmt(scale.valueForPeriod(pressure.deficit_per_capita, period), period === 'day' ? 8 : 4), u: unit }, { k: '碳足迹占比', v: pct(pressure.carbon_share), u: pressure.reference || '' }]), el('p', { class: 'mini', text: pressure.note || '' }));
    }
    function printPersonal(area, r, period) {
      const view = scale.present(r, period), display = view.display || {}, unit = period === 'day' ? 'gha/人·日' : 'gha/人·年', digits = period === 'day' ? 8 : 4;
      const total = display.total_gha === undefined ? r.total_gha : display.total_gha;
      area.append(U.kpiGrid([{ k: period === 'day' ? '人均生态足迹（年平均日）' : '人均生态足迹', v: fmt(total, period === 'day' ? 8 : 2), u: unit }, { k: '几个地球', v: fmt(r.planets, 2), u: '' }, { k: '清单法覆盖率', v: pct(r.coverage), u: '含固定基线和估算用量' }, { k: '本人可追溯覆盖率', v: pct(r.traceable_coverage), u: '仅实填贡献 ÷ 研究估计' }]), table([{ label: '模块' }, { label: unit, num: true }], [['食物', fmt(scale.valueForPeriod(r.by_module.food.gha, period), digits)], ['居住能源', fmt(scale.valueForPeriod(r.by_module.housing.gha, period), digits)], ['交通', fmt(scale.valueForPeriod(r.by_module.transport.gha, period), digits)], ['建设用地', fmt(scale.valueForPeriod(r.by_module.built.gha, period), digits)], ['林产品', fmt(scale.valueForPeriod(r.by_module.forest.gha, period), digits)], ['校准分摊（缩放）', fmt(scale.valueForPeriod(r.allocation.scaled_gha, period), digits)], ['校准分摊（固定）', fmt(scale.valueForPeriod(r.allocation.fixed_gha, period), digits)], ['合计', fmt(total, period === 'day' ? 8 : 2)]]));
      if (r.by_land) {
        const rows = display.by_land || r.by_land;
        area.append(el('h2', { text: '六类地类（含显式校准分摊）' }), table([{ label: '地类' }, { label: '清单/固定基线（' + unit + '）', num: true }, { label: '估算分摊（' + unit + '）', num: true }, { label: '合计（' + unit + '）', num: true }], C.LANDS.map((land) => [landName(land), fmt(rows[land].direct_gha, digits), fmt(rows[land].allocation_gha, digits), fmt(rows[land].total_gha, digits)])));
      }
      appendPressure(area, r.pressure, period, unit);
      if (r.missing.length) area.appendChild(U.notice('bad', '缺项：', r.missing));
    }
    const decouplingLabels = {
      'absolute-decoupling': '绝对脱钩', 'relative-decoupling': '相对脱钩', 'strong-decoupling': '强脱钩', 'weak-decoupling': '弱脱钩',
      'expansive-coupling': '扩张耦合', 'expansive-negative-decoupling': '扩张负脱钩', 'strong-negative-decoupling': '强负脱钩',
      'weak-negative-decoupling': '弱负脱钩', 'recessive-coupling': '衰退耦合', 'recessive-decoupling': '衰退脱钩', 'stable-pressure': '压力零增长'
    };
    function appendScenario(area, entry) {
      if (!entry || !entry.result) return;
      const { baseline: base, scenario: next, result: delta, changes, constraints, violations } = entry;
      const status = { deficit: '赤字', balance: '平衡', surplus: '盈余' };
      const limit = constraints.maxTotalEfIncreasePct;
      const percent = (value) => value === null ? '—' : fmt(value, 2) + '%';
      area.appendChild(el('h2', { text: `国家总量情景（${entry.year} 年度 · 消费口径）` }));
      if (violations.length) area.appendChild(U.notice('bad', '超出用户设定上限', violations));
      area.append(
        el('p', { text: `用户假设，未独立验证。现价 GDP 变化 ${changes.gdpDeltaPct}%，消费足迹变化 ${changes.efDeltaPct}%，足迹变化上限${limit === null ? '未设置' : '为 ' + limit + '%'}。承载力保持 ${fmt(base.bc_gha, 2)} gha。` }),
        table([{ label: '年度指标' }, { label: '基准', num: true }, { label: '情景', num: true }, { label: '变化量', num: true }, { label: '相对变化', num: true }], [
          ['GDP（亿元）', fmt(base.gdp_亿元, 2), fmt(next.gdp_亿元, 2), fmt(delta.gdpDelta_亿元, 2), percent(delta.gdpDeltaPct)],
          ['消费足迹（gha）', fmt(base.ef_gha, 2), fmt(next.ef_gha, 2), fmt(delta.efDelta_gha, 2), percent(delta.efDeltaPct)],
          ['足迹强度（gha/万元）', fmt(base.intensity_ghaPer10kCNY, 4), fmt(next.intensity_ghaPer10kCNY, 4), fmt(delta.intensityDelta_ghaPer10kCNY, 4), percent(delta.intensityDeltaPct)],
          ['供需差额（gha）', `${fmt(base.deficit_gha, 2)} · ${status[base.deficitStatus]}`, `${fmt(next.deficit_gha, 2)} · ${status[next.deficitStatus]}`, fmt(delta.deficitDelta_gha, 2), '—']
        ]),
        U.notice('warn', '适用范围', entry.warnings)
      );
    }
    function appendDecoupling(area, dec) {
      if (!dec) return;
      area.appendChild(el('h2', { text: `时间序列脱钩（${dec.config.seriesStart}–${dec.config.seriesEnd}，方向方案）` }));
      for (const basis of ['consumption', 'production']) {
        const result = dec.directional && dec.directional[basis]; if (!result) continue;
        area.appendChild(el('h3', { text: basis === 'consumption' ? '消费口径' : '生产口径' }));
        area.appendChild(table([{ label: '期间' }, { label: 'ΔEF（gha）', num: true }, { label: 'EF 增长率', num: true }, { label: '实际 GDP 增长率', num: true }, { label: '弹性', num: true }, { label: '方向分类' }], result.pairs.map((pair) => [`${pair.fromYear}→${pair.toYear}`, fmt(pair.deltaEF_gha, 2), pct(pair.gEF), pct(pair.gGDP), fmt(pair.elasticity, 3), decouplingLabels[pair.classification] || '—'])));
        area.appendChild(el('p', { class: 'mini', text: '实际 GDP 使用逐年官方实际增速链，是实量指数而非不变价金额；脱钩只描述方向与弹性，不代表政策因果。' }));
        for (const warning of result.warnings || []) area.appendChild(U.notice('warn', null, warning));
      }
    }
    function appendEconomic(area, economic) {
      if (!economic) return;
      area.appendChild(el('h2', { text: '经济协同（强度与差额）' }));
      for (const basis of ['production', 'consumption']) {
        const side = economic[basis]; if (!side) continue;
        const metrics = side.metrics, source = side.sources && side.sources.gdp;
        const cutoff = side.dataCutoffAt || (side.accountEdition === 'regional-inventory' ? '不适用（用户提供数据）' : 'missing');
        area.appendChild(U.card({ title: basis === 'production' ? '生产口径' : '消费口径', sub: `${side.gdpReleaseId || 'GDP 待补'} · 截止日 ${cutoff}` }, [
          U.kpiGrid([
            { k: '万元 GDP 生态足迹', v: fmt(metrics.footprintIntensity.value, 8), u: metrics.footprintIntensity.unit },
            { k: side.deficitLabel, v: fmt(metrics.deficitIntensity.value, 8), u: metrics.deficitIntensity.unit },
            { k: '每 gha 经济产出', v: fmt(metrics.economicOutputPerGha.value, 4), u: metrics.economicOutputPerGha.unit }
          ]),
          el('p', { class: 'mini', text: `${side.inputs.gdp_亿元 === null ? 'GDP 缺失' : `GDP ${side.inputs.gdp_亿元} 亿元`}；比率不随年/日展示换算。${side.estimated ? ' 含估计值。' : ''}` }),
          source && source.regionName && Number.isInteger(source.dataYear) ? el('p', { class: 'mini', text: `GDP 来源地区：${source.regionName}；来源数据年：${source.dataYear} 年。` }) : null,
          source && source.url ? el('a', { href: source.url, target: '_blank', rel: 'noopener', text: `GDP 来源：${source.title || side.gdpReleaseId} ↗` }) : null,
          side.missing.length ? U.notice('warn', '经济缺项（未填零）', side.missing) : null,
          ...(side.warnings || []).map((warning) => U.notice('info', null, warning))
        ]));
      }
    }
    function printRegional(area, r, period) {
      const view = scale.present(r, period), display = view.display || {}, unit = period === 'day' ? 'gha/人·日' : 'gha/人·年', digits = period === 'day' ? 8 : 4, country = r.scale === 'country';
      const production = display.ef_production || r.ef_production, consumption = display.ef_consumption || r.ef_consumption;
      const value = (x) => scale.valueForPeriod(x, period);
      const perLand = (side, original, land) => {
        if (side && side.percapita_by_land) return side.percapita_by_land[land];
        if (original && original.percapita_by_land) return value(original.percapita_by_land[land]);
        return original && original.gha_by_land && original.gha_by_land[land] !== null ? value(original.gha_by_land[land] / r.population) : null;
      };
      const bcPerPerson = (land) => {
        if (display.bc && display.bc.percapita_by_land) return display.bc.percapita_by_land[land];
        if (r.bc.percapita_by_land) return value(r.bc.percapita_by_land[land]);
        return r.bc.gha_by_land[land] === null ? null : value(r.bc.gha_by_land[land] / r.population);
      };
      const pressure = r.pressure, deficit = country && pressure ? value(pressure.deficit_per_capita) : (display.deficit_per_capita_deducted === undefined ? value(r.deficit_per_capita_deducted) : display.deficit_per_capita_deducted), carbonShare = country && pressure ? pressure.carbon_share : r.carbon_share;
      area.append(el('h2', { text: `区域：${r.name || ''} ${r.year || ''}` }), U.kpiGrid([...(country ? [{ k: '人均消费足迹', v: fmt(consumption && consumption.per_capita, digits), u: unit }, { k: '人均承载力（不扣 12%）', v: fmt(display.bc ? display.bc.per_capita : value(r.bc.per_capita), digits), u: unit }] : []), { k: r.ef_production.missing.length ? '人均足迹（已知项小计）' : '人均生产足迹', v: fmt(r.ef_production.missing.length ? value(r.ef_production.known_per_capita) : production.per_capita, digits), u: unit }, { k: '承载力扣 12%', v: fmt(display.bc ? display.bc.per_capita_deducted : value(r.bc.per_capita_deducted), digits), u: unit }, { k: country ? '消费口径赤字/盈余（未扣 12%）' : '赤字', v: fmt(deficit, digits), u: unit }, { k: country ? '消费口径碳占比' : '碳占比', v: pct(carbonShare), u: '' }]));
      if (country) {
        area.append(el('h2', { text: '六类供需（人均，生产 / 消费 / 承载力）' }), table([{ label: '地类' }, { label: '生产足迹（' + unit + '）', num: true }, { label: '消费足迹（' + unit + '）', num: true }, { label: '承载力（' + unit + '）', num: true }], C.LANDS.map((land) => [landName(land), fmt(perLand(production, r.ef_production, land), digits), consumption ? fmt(perLand(consumption, r.ef_consumption, land), digits) : '—', land === 'carbon' ? '不适用' : fmt(bcPerPerson(land), digits)])));
      } else {
        appendCityTotals(area, r, period, unit, digits);
        appendComparison(area, r, period, unit, digits);
        appendSixClasses(area, r, period);
        area.append(el('h2', { text: '分地类（人均）' }), table([{ label: '地类' }, { label: '足迹（' + unit + '）', num: true }, { label: '承载力（' + unit + '）', num: true }], C.LANDS.map((land) => [landName(land), fmt(perLand(production, r.ef_production, land), digits), land === 'carbon' ? '不适用' : fmt(bcPerPerson(land), digits)])));
      }
      appendPressure(area, pressure, period, unit);
      appendEconomic(area, display.economic || r.economic);
      appendDecoupling(area, (display.economic || r.economic || {}).decoupling);
      if (country && r.economic) appendScenario(area, r.economic.scenario);
      if (r.extensions && extensionReport) area.appendChild(extensionReport(r.extensions, period));
      appendRegionalNotices(area, r, period);
    }
    function clear() { const area = document.getElementById('print-area'); if (area) U.clear(area); }
    function print(target) {
      const area = document.getElementById('print-area'); clear();
      if (!target.entry) return false;
      const r = target.entry.result, period = r.presentation && r.presentation.period === 'day' ? 'day' : 'year';
      area.append(el('h1', { text: '生态足迹计算结果 · ' + labels[target.kind] }), el('p', { class: 'mini', text: `版本 ${target.appVersion} · 生成时间 ${new Date().toISOString()} · 账户来源：${P.ACCOUNTS.meta.source} · 展示周期：${r.period === 'observed' ? r.presentation.label : period === 'day' ? '年平均日（年值 ÷ 365）' : '年度'}` }));
      if (r.period === 'observed') area.appendChild(observationReport(r));
      else if (r.kind === 'simple-classroom-lab') {
        const selected = r.diets.find((diet) => diet.id === r.combined.dietId), electricity = r.electricity.year;
        area.append(el('h2', { text: '高中课堂探究：等能量饮食与生活用电' }), U.kpiGrid([
          { k: '综合足迹（所选饮食＋用电）', v: fmt(r.combined.annualGha, 3), u: 'gha/人·年' },
          { k: `${r.profile.label}能量`, v: fmt(r.energyKcalPerDay, 0), u: 'kcal/人·天' },
          { k: '人均生活用电', v: fmt(electricity.kwh, 0), u: 'kWh/年' },
          { k: '用电森林吸收服务', v: fmt(electricity.forestMu, 2), u: '亩森林·年' }
        ]));
        area.append(el('h2', { text: '三种等能量饮食' }), table([{ label: '情景' }, { label: '每日参考能量（kcal）', num: true }, { label: '年度生态足迹（gha/人·年）', num: true }], r.diets.map((diet) => [diet.label, fmt(diet.dailyEnergyKcal, 0), fmt(diet.annualGha, 3)])));
        area.append(el('h2', { text: `所选饮食：${selected.label}` }), el('p', { text: selected.dailyAmountLabel }), table([{ label: '生产土地与水域（不含碳吸收地）' }, { label: '平方米/人·年', num: true }, { label: '亩/人·年', num: true }, { label: '足球场（7140 m²/个）', num: true }], selected.landAreas.map((land) => [land.label, fmt(land.m2, 0), fmt(land.mu, 2), land.footballFields > 0 && land.footballFields < 0.01 ? '<0.01' : fmt(land.footballFields, 2)])));
        area.append(el('h2', { text: '独立生活用电实验' }), table([{ label: '尺度' }, { label: '用电（kWh）', num: true }, { label: '直接 CO₂（kg）', num: true }, { label: '生态足迹（gha）', num: true }, { label: '森林吸收面积（亩·年）', num: true }], [
          ['1 度电', fmt(r.electricity.oneKwh.kwh, 0), fmt(r.electricity.oneKwh.co2Kg, 4), fmt(r.electricity.oneKwh.gha, 6), fmt(r.electricity.oneKwh.forestMu, 5)],
          ['人均一天', fmt(r.electricity.day.kwh, 2), fmt(r.electricity.day.co2Kg, 2), fmt(r.electricity.day.gha, 6), fmt(r.electricity.day.forestMu, 5)],
          ['人均一年', fmt(electricity.kwh, 0), fmt(electricity.co2Kg, 0), fmt(electricity.gha, 3), `${fmt(electricity.forestMu, 2)}（区间 ${fmt(electricity.forestMuLow, 2)}—${fmt(electricity.forestMuHigh, 2)}）`]
        ]));
        area.append(el('p', { class: 'mini', text: '生产土地与水域按全球平均单产折算，足球场仅按分类年度 m²÷7140 作面积类比（7140 m² 取 105 m×68 m 常用推荐比赛场地规格的约数）；它们与森林碳吸收服务面积、全球公顷是不同指标，不能互相改名或合并成“总良田亩数”。极端饮食仅作等能量思想实验，不是饮食建议。' }));
        area.append(el('h2', { text: '数据来源与适用边界' }), table([{ label: '来源类型' }, { label: '发布者 / 资料' }, { label: '数据期' }, { label: '适用边界' }], r.sources.map((source) => [source.kind, `${source.publisher}：${source.table}`, source.dataYear, source.scope])));
      } else if (r.kind === 'simple-personal') {
        area.append(el('h2', { text: '个人（简略版）：生态足迹估算' }), U.kpiGrid([{ k: '生态足迹（含估算）', v: fmt(r.total_gha, 3), u: 'gha/年' }, { k: '地球当量', v: fmt(r.planets, 2), u: '按世界人均生物承载力' }, { k: '全国人均消费参照', v: fmt(r.national_reference.per_capita, 3), u: 'gha/年' }]), table([{ label: '按活动看' }, { label: 'gha', num: true }, { label: '占总足迹', num: true }], r.modules.map((m) => [m.label, fmt(m.gha, 3), pct(m.share)])));
      } else if (target.kind === 'classroom') {
        const scenarios = Classroom.scenarios(target.entry.input);
        const six = r.six, ghaText = (x) => (x.gha === null ? '待补' : fmt(x.gha, 3) + (x.status === 'missing' ? '（另有待补）' : ''));
        area.append(el('h2', { text: '个人（高中课堂）：可核算足迹' }), U.kpiGrid([{ k: '可核算足迹', v: fmt(r.direct_gha, 3), u: 'gha/年' }, { k: '地球当量', v: fmt(r.planets, 2), u: '按世界人均生物承载力' }, { k: '全国人均参照（非本人）', v: fmt(r.national_reference.gha, 3), u: 'gha/年' }]), table([{ label: '按活动看' }, { label: 'gha', num: true }, { label: '占可核算足迹', num: true }], r.modules.map((m) => [m.name, ghaText(m), m.gha === null ? '—' : pct(m.share)])));
        if (six) area.append(el('h2', { text: '按教材六类看（与上表同一批贡献，不能相加）' }), table([{ label: '地类' }, { label: 'gha', num: true }, { label: '来自哪些答案' }, { label: '简单公式' }], six.lands.map((l) => [l.name, ghaText(l), l.answers.map((a) => `${a.label}：${a.text}`).join('；') || '—', [l.formula, ...l.items.filter((i) => i.status !== 'known' || i.gha > 0).map((i) => `${i.label}：${i.formula}`)].join('；')])), el('p', { class: 'mini', text: six.complete ? '完整六类目标：已完成。' : `完整六类目标：未完成。待补：${six.missing.map((m) => `${m.landName}·${m.label}（${m.reasonLabel}）`).join('、')}。待补项不填 0，也不按全国平均补。` }), el('p', { class: 'mini', text: six.note }));
        area.append(el('p', { class: 'mini', text: `只含页面设置和固定默认值中能按公式复算的项目；木材纸品和住房占地课堂版不询问，保持待补；未计入项不按全国平均补。${r.comparable_gha != null ? `原三项（食物、家庭能源、出行）${fmt(r.comparable_gha, 3)} gha，与旧版同口径。` : ''}全国人均 ${fmt(r.national_reference.gha, 3)} gha 只作背景参照。` }));
        if (scenarios.actions.length) area.append(el('h2', { text: '方案情景对比' }), table([{ label: '方案' }, { label: '可核算足迹', num: true }, { label: '变化', num: true }], [['当前方案', fmt(scenarios.current.direct_gha, 3), '—'], ...[...scenarios.actions, ...(scenarios.actions.length > 1 ? [scenarios.combined] : [])].map((a) => [a.label, fmt(a.result.direct_gha, 3), U.signed(-a.directSaved, 3)])]));
        area.append(el('h2', { text: '数据来源与适用边界' }), table([{ label: '来源类型' }, { label: '发布者 / 资料' }, { label: '数据期' }, { label: '适用边界' }], r.sources.map((s) => [s.kind, `${s.publisher}：${s.table}`, s.dataYear, s.scope])));
      } else if (target.kind === 'regional' && r.kind === 'simple-regional-paper') {
        area.append(el('h2', { text: `区域（简略版 · 论文原表）：${r.name} ${r.year} 年人均生态足迹` }), U.kpiGrid([{ k: '论文原表人均生态足迹', v: fmt(r.total, 3), u: 'gha/人·年' }]), table([{ label: '地类' }, { label: '人均生态足迹（gha/人·年）', num: true }, { label: '占比', num: true }], r.items.map((item) => [item.label, fmt(item.value, 3), pct(item.share)])), U.notice('warn', '论文原表 · 独立口径（人均）', `${r.citation}；原表已做表内算术校验，未用当前模型重算，也不等于完整底层复现。本值不随核算人数或个人、政策参数变化，与互动估算不可直接相减。`));
      } else if (target.kind === 'regional' && r.kind === 'simple-regional') {
        area.append(el('h2', { text: `区域（简略版）：${r.name} ${r.year} 年度估算` }), U.kpiGrid([{ k: r.ef.label, v: fmt(r.ef.gha, 0), u: 'gha/年' }, { k: r.bc.areaEstimates.orchard ? '承载力（扣 12%，含估算园地）' : '承载力（扣 12%）', v: fmt(r.bc.gha_deducted, 0), u: 'gha/年' }, { k: '人均生态足迹', v: fmt(r.ef.per_capita, 4), u: 'gha/人·年' }, { k: r.bc.areaEstimates.orchard ? '人均承载力（扣 12%，含估算园地）' : '人均承载力（扣 12%）', v: fmt(r.bc.per_capita_deducted, 4), u: 'gha/人·年' }, { k: r.labels[r.balance.status], v: fmt(r.balance.absolute_gha, 0), u: 'gha/年' }]), table([{ label: '构成' }, { label: '总量（gha/年）', num: true }, { label: '人均（gha/人·年）', num: true }], [[r.base.label, fmt(r.base.gha, 0), fmt(r.base.per_capita, 4)], [r.personal.label, fmt(r.personal.gha, 0), fmt(r.personal.per_capita, 4)]]));
      } else if (target.kind === 'personal') printPersonal(area, r, period);
      else if (target.kind === 'regional') printRegional(area, r, period);
      else {
        area.appendChild(el('h2', { text: '算例：' + r.meta.title }));
        if (r.evidence) area.appendChild(U.notice('info', '证据范围', r.evidence));
        if (r.biocapacity) area.appendChild(caseBiocapacity(r));
        else area.appendChild(table([{ label: '步骤' }, { label: '足迹', num: true }, { label: '承载力扣 12%', num: true }, { label: '赤字', num: true }], r.steps.map((s) => [s.label, fmt(s.ef_per_capita, 4), fmt(s.bc_deducted, 4), fmt(s.deficit_deducted, 4)])));
      }
      if (r.warnings && r.warnings.length) area.appendChild(U.notice('warn', '提示：', r.warnings));
      window.print(); return true;
    }
    return { print, clear };
  }
  root.EF = root.EF || {}; root.EF.printService = { create };
}(typeof window !== 'undefined' ? window : this));
