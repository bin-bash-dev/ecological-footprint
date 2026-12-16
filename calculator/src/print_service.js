/* 打印服务：只消费结果中心提供的快照，并复用其展示周期。 */
(function (root) {
  'use strict';
  function create({ P, C, Cases, Classroom, U, Scale }) {
    const { el, fmt, pct } = U, scale = Scale || root.EF.core.scale;
    const labels = { classroom: '高中课堂版', personal: '个人研究版', regional: '区域', case: '算例复现' };
    const table = (head, rows) => U.dataTable(head, rows, { focusable: false });
    const landName = (land) => (C.LAND_DISPLAY_NAMES || C.LAND_NAMES)[land];
    function caseBiocapacity(res) {
      const bc = res.biocapacity;
      return el('div', { class: 'stack-col' }, [el('h4', { text: '生物承载力（2026 版参数）' }), table([{ label: '地类' }, { label: 'gha', num: true }], C.LANDS.map((land) => [C.LAND_NAMES[land], fmt(bc.gha_by_land[land], 4)])), el('p', { text: `已知地类承载力小计 ${fmt(bc.known_gha, 2)} gha。` }), U.notice('warn', null, res.note)]);
    }
    function appendRegionalNotices(area, res, period) {
      if (res.bc.missing && res.bc.missing.length) { const subtotal = res.bc.known_gha === null ? '' : `已知地类小计 ${fmt(scale.valueForPeriod(res.bc.known_gha, period), period === 'day' ? 8 : 2)} gha/${period === 'day' ? '日' : '年'}。`; area.appendChild(U.notice('warn', '土地面积不完整', `缺少${res.bc.missing.join('、')}面积。${subtotal}暂不计算总承载力和赤字。无该地类请填 0。`)); }
      if (res.ef_production.missing && res.ef_production.missing.length) area.appendChild(U.notice('warn', '生产足迹仅为已知项小计', `缺少 ${res.ef_production.missing.join('、')}，暂不判断赤字或盈余。`));
    }
    function appendPressure(area, pressure, period, unit) {
      if (!pressure) return;
      area.append(el('h2', { text: '环境压力（可追溯指标）' }), U.kpiGrid([{ k: '压力倍数（EF/BC）', v: fmt(pressure.pressure_ratio, 2), u: '需求 ÷ 承载力' }, { k: pressure.deficit_per_capita === null ? '供需差额（待补数据）' : '生态赤字/盈余', v: fmt(scale.valueForPeriod(pressure.deficit_per_capita, period), period === 'day' ? 8 : 4), u: unit }, { k: '碳足迹占比', v: pct(pressure.carbon_share), u: pressure.reference || '' }]), el('p', { class: 'mini', text: pressure.note || '' }));
    }
    function printPersonal(area, r, period) {
      const view = scale.present(r, period), display = view.display || {}, unit = period === 'day' ? 'gha/人·日' : 'gha/人·年', digits = period === 'day' ? 8 : 4;
      const total = display.total_gha === undefined ? r.total_gha : display.total_gha;
      area.append(U.kpiGrid([{ k: period === 'day' ? '人均生态足迹（年平均日）' : '人均生态足迹', v: fmt(total, period === 'day' ? 8 : 2), u: unit }, { k: '几个地球', v: fmt(r.planets, 2), u: '' }, { k: '覆盖率', v: pct(r.coverage), u: '' }]), table([{ label: '模块' }, { label: unit, num: true }], [['食物', fmt(scale.valueForPeriod(r.by_module.food.gha, period), digits)], ['居住能源', fmt(scale.valueForPeriod(r.by_module.housing.gha, period), digits)], ['交通', fmt(scale.valueForPeriod(r.by_module.transport.gha, period), digits)], ['建设用地', fmt(scale.valueForPeriod(r.by_module.built.gha, period), digits)], ['林产品', fmt(scale.valueForPeriod(r.by_module.forest.gha, period), digits)], ['校准分摊（缩放）', fmt(scale.valueForPeriod(r.allocation.scaled_gha, period), digits)], ['校准分摊（固定）', fmt(scale.valueForPeriod(r.allocation.fixed_gha, period), digits)], ['合计', fmt(total, period === 'day' ? 8 : 2)]]));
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
      area.append(el('h2', { text: `区域：${r.name || ''} ${r.year || ''}` }), U.kpiGrid([...(country ? [{ k: '人均消费足迹', v: fmt(consumption && consumption.per_capita, digits), u: unit }] : []), { k: r.ef_production.missing.length ? '人均足迹（已知项小计）' : '人均生产足迹', v: fmt(production.per_capita, digits), u: unit }, { k: '承载力扣 12%', v: fmt(display.bc ? display.bc.per_capita_deducted : value(r.bc.per_capita_deducted), digits), u: unit }, { k: country ? '消费口径赤字/盈余' : '赤字', v: fmt(deficit, digits), u: unit }, { k: country ? '消费口径碳占比' : '碳占比', v: pct(carbonShare), u: '' }]));
      if (country) {
        area.append(el('h2', { text: '六类供需（人均，生产 / 消费 / 承载力）' }), table([{ label: '地类' }, { label: '生产足迹（' + unit + '）', num: true }, { label: '消费足迹（' + unit + '）', num: true }, { label: '承载力（' + unit + '）', num: true }], C.LANDS.map((land) => [landName(land), fmt(perLand(production, r.ef_production, land), digits), consumption ? fmt(perLand(consumption, r.ef_consumption, land), digits) : '—', land === 'carbon' ? '不适用' : fmt(bcPerPerson(land), digits)])));
      } else {
        area.append(table([{ label: '地类' }, { label: '足迹（' + unit + '）', num: true }, { label: '承载力（' + unit + '）', num: true }], C.LANDS.map((land) => [landName(land), fmt(perLand(production, r.ef_production, land), digits), land === 'carbon' ? '不适用' : fmt(bcPerPerson(land), digits)])));
      }
      appendPressure(area, pressure, period, unit);
      appendEconomic(area, display.economic || r.economic);
      appendDecoupling(area, (display.economic || r.economic || {}).decoupling);
      if (country && r.economic) appendScenario(area, r.economic.scenario);
      appendRegionalNotices(area, r, period);
    }
    function clear() { const area = document.getElementById('print-area'); if (area) U.clear(area); }
    function print(target) {
      const area = document.getElementById('print-area'); clear();
      if (!target.entry) return false;
      const r = target.entry.result, period = r.presentation && r.presentation.period === 'day' ? 'day' : 'year';
      area.append(el('h1', { text: '生态足迹计算结果 · ' + labels[target.kind] }), el('p', { class: 'mini', text: `界面版本 ${target.appVersion} · 参数版本 ${P.VERSION} · 生成时间 ${new Date().toISOString()} · 账户来源：${P.ACCOUNTS.meta.source} · 展示周期：${period === 'day' ? '年平均日（年值 ÷ 365）' : '年度'}` }));
      if (target.kind === 'classroom') {
        const scenarios = Classroom.scenarios(target.entry.input);
        area.append(el('h2', { text: '高中课堂版：可核算足迹' }), U.kpiGrid([{ k: '可核算足迹', v: fmt(r.direct_gha, 3), u: 'gha/年' }, { k: '地球当量', v: fmt(r.planets, 2), u: '按世界人均生物承载力' }, { k: '全国人均参照（非本人）', v: fmt(r.national_reference.gha, 3), u: 'gha/年' }]), table([{ label: '可核算模块' }, { label: 'gha', num: true }, { label: '占可核算足迹', num: true }], r.modules.map((m) => [m.name, fmt(m.gha, 3), pct(m.share)])), el('p', { class: 'mini', text: '只含你填的食物、家庭能源和出行；未计入项不按全国平均补。全国人均 3.570 gha 只作背景参照。' }));
        if (scenarios.actions.length) area.append(el('h2', { text: '方案情景对比' }), table([{ label: '方案' }, { label: '可核算足迹', num: true }, { label: '变化', num: true }], [['当前方案', fmt(scenarios.current.direct_gha, 3), '—'], ...[...scenarios.actions, ...(scenarios.actions.length > 1 ? [scenarios.combined] : [])].map((a) => [a.label, fmt(a.result.direct_gha, 3), U.signed(-a.directSaved, 3)])]));
        area.append(el('h2', { text: '数据来源与适用边界' }), table([{ label: '来源类型' }, { label: '发布者 / 资料' }, { label: '数据期' }, { label: '适用边界' }], r.sources.map((s) => [s.kind, `${s.publisher}：${s.table}`, s.dataYear, s.scope])));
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
