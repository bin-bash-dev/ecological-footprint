/* 生态足迹计算器 · 简略版课堂界面（classroom_lab_ui.js）：高中课堂探究（饮食预测与揭晓 → 人均用电 → 合起来看）；数值全部来自 EF.core.classroomLab */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(null, require('./core/classroom_lab.js'));
  else { root.EF = root.EF || {}; root.EF.classroomLabUI = factory(root, null); }
}(typeof self !== 'undefined' ? self : this, function (root, LabLib) {
  'use strict';
  const SAVE_KEY = 'classroomLab';
  const LEGACY_NOTICE = '原来的个人问卷已改为课堂探究，旧记录不再使用。从第 1 步开始即可。';
  const UPGRADE_NOTICE = '课堂已改用不区分男女的高中生教学参考能量，旧男女生情景已统一升级。';
  const METHOD_STEPS = Object.freeze([
    { title: '定能量，列食物', description: '用高中生每日教学参考能量，换算三种吃法的食物量。' },
    { title: '折算土地与水域', description: '食物年消费量 ÷ 全球平均单产，分别计算耕地、草地和渔场面积。' },
    { title: '加总足迹，直观比较', description: '生产面积 × 均衡因子得到 gha，再把分类面积换算成足球场。' }
  ]);
  const STEPS = Object.freeze([
    { id: 'diet', label: '饮食', title: '能量相同，哪种吃法的足迹最大？' },
    { id: 'power', label: '用电', title: '一个人一年的生活用电，要多少森林来吸收？' },
    { id: 'combined', label: '合起来看', title: '饮食和用电，哪一块更大？' }
  ]);
  /** 三种面积口径不同，界面始终分开标注，不互相换算 */
  const MEASURES = Object.freeze({
    gha: { label: '生态足迹', unit: '全球公顷 gha' },
    land: { label: '生产土地与水域', unit: '全球单产折算面积' },
    forest: { label: '森林吸收面积', unit: '亩·年' }
  });
  const LAND_CLASS = Object.freeze({ crop: 'c-crop', grazing: 'c-grazing', fishing: 'c-fishing', forest: 'c-forest', built: 'c-built', carbon: 'c-carbon' });
  /** 仅供教师阅读的文字说明，计算由核心完成；其余边界由核心 warnings 给出 */
  const FORMULAS = Object.freeze([
    ['米饭、猪肉的重量', '每日教学参考能量 ÷ 每千克食物的能量；均衡搭配采用 2022 年 14～17 岁宝塔 2000—2400 千卡的算术中点结构（2200 千卡），自定义标尺时三种饮食仍保持相同能量'],
    ['生产土地与水域', '食物年消费量 ÷ 世界平均单产，按耕地、草地、渔场/内陆水域分别列出'],
    ['饮食足迹（gha）', '各类生产土地 × 对应的均衡因子，再相加'],
    ['足球场类比', '分类年度生产面积（平方米）÷ 7140；7140 m² 取 105 m×68 m 的常用推荐场地规格作约数，只用生产面积，不用 gha 换算'],
    ['用电碳排放', '用电量 × 电力二氧化碳排放因子'],
    ['森林吸收面积', '碳排放 × 12/44 × (1 − 海洋吸收比例) ÷ 森林年固碳率'],
    ['用电足迹（gha）', '森林吸收面积（公顷·年）× 林地均衡因子']
  ]);
  const BOUNDARIES = Object.freeze([
    '高中生每天 2200 千卡是 14～17 岁能量需要区间（2000—2400 千卡）的教学算术中点，不区分男女；它不是统计调查均值，也不代表任何一位同学的个体需要。',
    '森林吸收面积指这片森林持续吸收一年的服务量，不是永久占用的土地。'
  ]);

  const lib = () => LabLib || root.EF.core.classroomLab;
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  /** 按有效数字显示，使 1 度电与一整年的数值都可读 */
  function num(x, significant = 3) {
    if (!isNum(x)) return '—';
    if (x === 0) return '0';
    const digits = significant - 1 - Math.floor(Math.log10(Math.abs(x)));
    return x.toFixed(Math.min(8, Math.max(0, digits)));
  }
  const kwhText = (x) => (isNum(x) ? String(Number(x.toFixed(1))) : '—');
  const areaParts = (area) => (isNum(area.mu) && area.mu >= 0.1 ? [num(area.mu, 2), '亩'] : [num(area.m2, 2), '平方米']);
  const areaText = (area) => areaParts(area).join(' ');
  function footballText(area) {
    if (!isNum(area.footballFields) || area.footballFields < 0) return '—';
    if (area.footballFields === 0) return '0 个足球场';
    if (area.footballFields < 0.01) return '<0.01 个足球场';
    return `约 ${area.footballFields.toFixed(2)} 个足球场`;
  }
  const forestArea = (item) => ({ m2: item.forestM2, mu: item.forestMu });

  /** saved 可以是输入本身或 { input }；旧问卷存档回到默认值并给出提示 */
  function restore(saved) {
    const Lab = lib();
    const raw = saved && typeof saved === 'object' ? (saved.input && typeof saved.input === 'object' ? saved.input : saved) : null;
    if (!raw || !Object.keys(raw).length) return { input: Lab.normalizeInput({}), hasSaved: false };
    let input;
    try { input = Lab.normalizeInput(raw); }
    catch (error) { return { input: Lab.normalizeInput({}), hasSaved: false, notice: `本机保存的课堂探究设置无效（${error.message}），已恢复默认值。` }; }
    if (raw.schema !== 2 && raw.schema !== Lab.DEFAULT_INPUT.schema) return { input, hasSaved: false, notice: LEGACY_NOTICE };
    const upgraded = raw.schema !== Lab.DEFAULT_INPUT.schema || raw.profileId !== input.profileId;
    return { input, hasSaved: true, upgraded, notice: upgraded ? UPGRADE_NOTICE : null };
  }
  /** 预测与结果对照：最大、最小情景及两者倍数 */
  function verdict(diets, predictionId) {
    const ranked = diets.filter((diet) => isNum(diet.annualGha)).sort((a, b) => b.annualGha - a.annualGha);
    if (!ranked.length) return null;
    const top = ranked[0], lowest = ranked[ranked.length - 1];
    return { top, lowest, predicted: diets.find((diet) => diet.id === predictionId) || null, correct: top.id === predictionId, ratio: lowest.annualGha > 0 ? top.annualGha / lowest.annualGha : null };
  }
  /** 各情景共有的说明只列一次，其余注明所属情景 */
  function dietNotes(diets) {
    const shared = new Set(diets[0].notes.filter((note) => diets.every((diet) => diet.notes.includes(note))));
    return [...diets.flatMap((diet) => diet.notes.filter((note) => !shared.has(note)).map((note) => `${diet.label}：${note}`)), ...shared];
  }
  /** 地块边长（占图宽的百分比）：边长取面积平方根，所有情景共用一个比例尺 */
  function plotSides(diets, fullWidth = 92) {
    const sides = diets.map((diet) => diet.landAreas.map((area) => (isNum(area.m2) && area.m2 > 0 ? Math.sqrt(area.m2) : 0)));
    const widest = Math.max(0, ...sides.map((row) => row.reduce((sum, side) => sum + side, 0)));
    return sides.map((row) => row.map((side) => (widest > 0 ? side / widest * fullWidth : 0)));
  }

  function mount(container, hooks = {}) {
    const EF = root && root.EF, U = EF && EF.ui;
    if (!root || !root.document || !U) throw new Error('classroomLabUI.mount() 需要浏览器 DOM 和 EF.ui');
    const Lab = lib(), { el, icon, pct } = U;
    const first = restore(hooks.saved);
    let input = first.input, legacyNotice = first.notice || null;
    let result = null, computeError = null, saveWarned = false;
    let started = false, step = 'diet', period = 'year', justRevealed = false;
    const notify = (message, options) => (hooks.notify ? hooks.notify(message, options) : U.toast(message, options));

    const live = el('p', { class: 'sr-only', 'aria-live': 'polite', 'data-role': 'classroom-lab-live' });
    const actions = el('div', { class: 'page-actions' });
    const bar = el('div', { class: 'cr-bar' }, [
      el('div', { class: 'cr-bar-title' }, [el('span', { class: 'card-icon' }, [icon('school')]), el('div', null, [el('h2', { text: '课堂' }), el('p', { text: '探究一日三餐与生活用电的生态足迹' })])]),
      actions
    ]);
    const body = el('div', { class: 'clab', id: 'classroom-lab-body' });
    const teacherBody = el('div', { class: 'disclosure-body' });
    const teacher = el('details', { class: 'disclosure clab-teacher', 'data-role': 'classroom-lab-teacher' }, [
      el('summary', null, [icon('book'), el('span', { text: '教师说明：公式、来源与边界' }), el('span', { class: 'section-chevron' }, [icon('down')])]),
      teacherBody
    ]);
    U.clear(container); container.append(bar, body, teacher, live);

    const revealed = () => !!(input.revealed && result);
    function compute() {
      result = null; computeError = null;
      try { result = Lab.calculate(input); } catch (error) { computeError = error.message; }
    }
    const referenceResult = () => result || Lab.calculate(input);
    function persist() {
      if (!hooks.store) return;
      try { hooks.store.save(SAVE_KEY, input); }
      catch (error) { if (!saveWarned) { saveWarned = true; notify(`课堂探究的选择未能保存到本机（${error.message}），本次结果不受影响。`, { kind: 'warn' }); } }
    }
    if (first.upgraded) persist();
    function publish() {
      if (!hooks.onResult) return;
      if (revealed()) hooks.onResult(result, { ...input }); else hooks.onResult(null, null);
    }
    function update(changes, message) {
      input = Lab.normalizeInput({ ...input, ...changes });
      legacyNotice = null;
      compute(); persist(); render(); publish();
      live.textContent = message || '';
    }
    function goTo(next) {
      started = true; step = next;
      render(); focusOn('[data-role="classroom-lab-heading"]');
    }
    function focusOn(selector) {
      const target = body.querySelector(selector);
      if (!target) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'nearest', behavior: U.reducedMotion() ? 'auto' : 'smooth' });
    }
    function reveal() {
      justRevealed = true;
      update({ revealed: true });
      justRevealed = false;
      if (!revealed()) return;
      const outcome = verdict(result.diets, input.prediction);
      if (outcome) live.textContent = verdictText(outcome);
      focusOn('[data-role="classroom-lab-verdict"]');
    }
    function predictAgain() {
      update({ prediction: null, revealed: false }, '已收起结果，请重新预测。');
      focusOn('[data-field="prediction"] button');
    }
    function reset() {
      period = 'year';
      update({ ...Lab.DEFAULT_INPUT }, '已清空全部选择。');
      goTo('diet');
    }

    const verdictText = (outcome) => (outcome.correct ? `预测正确：${outcome.top.label}的足迹最大。` : `${outcome.predicted ? `你预测的是${outcome.predicted.label}，` : ''}实际足迹最大的是${outcome.top.label}。`);
    const hypotheticalTag = (item) => (item.hypothetical && !item.label.includes('假想') ? el('span', { class: 'clab-tag', text: '假想' }) : null);
    const measureTag = (key) => el('span', { class: 'clab-measure', 'data-measure': key }, [el('strong', { text: MEASURES[key].label }), el('span', { text: MEASURES[key].unit })]);
    const cardHead = (title, measure) => el('div', { class: 'clab-card-head' }, [el('h4', { text: title }), measure ? measureTag(measure) : null]);

    function optionGroup({ field, label, options, value, onPick, compact }) {
      const labelId = U.nextId('clab-label');
      return el('div', { class: 'clab-field', 'data-field': field, role: 'group', 'aria-labelledby': labelId }, [
        el('span', { class: 'clab-label', id: labelId, text: label }),
        el('div', { class: 'clab-options' + (compact ? ' is-compact' : '') }, options.map((option) => el('button', {
          type: 'button', class: 'clab-option', 'aria-pressed': option.value === value ? 'true' : 'false',
          'data-focus-key': `${field}:${option.value}`, 'data-option-value': String(option.value),
          onclick: () => { if (option.value !== value) onPick(option.value); }
        }, [el('strong', null, [option.title, option.tag || null]), option.desc ? el('small', { text: option.desc }) : null])))
      ]);
    }
    function referenceCard() {
      const profile = result ? result.profile : Lab.PROFILES[0];
      return el('div', { class: 'clab-reference', 'data-role': 'classroom-lab-reference' }, [
        el('span', { class: 'clab-label', text: '高中生每日教学参考能量' }),
        el('div', { class: 'clab-reference-value' }, [el('strong', { text: `${num(profile.energyKcal, 4)} 千卡/人·天` }), el('span', { text: '不区分男女' })]),
        el('p', { text: profile.custom ? '当前为教师自定义标尺；三种饮食仍保持相同能量。' : '教学取 14～17 岁能量需要 2000—2400 千卡的算术中点，不是统计调查均值或个体饮食处方。' })
      ]);
    }
    const dietOptions = (field, label, value, onPick, compact) => optionGroup({
      field, label, value, onPick, compact,
      options: Lab.DIETS.map((diet) => ({ value: diet.id, title: diet.label, tag: hypotheticalTag(diet), desc: compact ? null : diet.description }))
    });
    const scaleOptions = () => optionGroup({
      field: 'electricityScale', label: '用电量（全国人均的倍数）', value: input.electricityScale, compact: true,
      options: Lab.POWER_SCALES.map((scale) => ({ value: scale, title: `${scale} 倍`, desc: `${kwhText(Lab.electricityExperiment(scale).annualKwh)} 度/年` })),
      onPick: (scale) => {
        const { year } = Lab.electricityExperiment(scale);
        update({ electricityScale: scale }, `一年 ${kwhText(year.kwh)} 度，排放约 ${num(year.co2Kg)} 千克二氧化碳，约需 ${areaText(forestArea(year))}森林吸收一年。`);
      }
    });

    function renderIntro() {
      const resume = first.hasSaved && input.profileId;
      body.appendChild(el('section', { class: 'card clab-intro', 'data-role': 'classroom-lab-intro' }, [
        legacyNotice ? U.notice('info', '', legacyNotice) : null,
        el('h3', { text: '同样的能量，吃法不同，需要的地球一样大吗？' }),
        el('p', { class: 'clab-lead', text: '先用三个步骤看懂计算，再预测、揭晓，用数据检验一日三餐和生活用电背后的土地与森林。' }),
        el('h4', { class: 'clab-method-title', text: '生态足迹怎么算？以食物为例' }),
        el('ol', { class: 'clab-plan', 'data-role': 'classroom-lab-method' }, METHOD_STEPS.map((item) => el('li', null, [el('strong', { text: item.title }), el('span', { text: item.description })]))),
        el('button', { type: 'button', class: 'btn btn-primary clab-start', 'data-role': 'classroom-lab-start', onclick: () => goTo('diet') }, [el('span', { text: resume ? '继续探究' : '开始探究' }), icon('right')])
      ]));
    }
    function stepNav() {
      return el('nav', { 'aria-label': '探究步骤' }, [el('ol', { class: 'clab-steps' }, STEPS.map((item, index) => el('li', null, [
        el('button', { type: 'button', class: 'clab-step', 'aria-current': item.id === step ? 'step' : null, 'data-step': item.id, onclick: () => goTo(item.id) }, [el('span', { class: 'clab-step-num', text: String(index + 1) }), el('span', { text: item.label })])
      ])))]);
    }
    function stepFooter() {
      const index = STEPS.findIndex((item) => item.id === step), previous = STEPS[index - 1], next = STEPS[index + 1];
      return el('div', { class: 'clab-footer' }, [
        previous ? U.button({ text: `上一步：${previous.label}`, icon: 'left', kind: 'ghost', onClick: () => goTo(previous.id), attrs: { 'data-role': 'classroom-lab-prev' } }) : null,
        next ? U.button({ text: `下一步：${next.label}`, iconAfter: 'right', kind: step === 'diet' && !revealed() ? 'ghost' : 'primary', class: 'clab-next', onClick: () => goTo(next.id), attrs: { 'data-role': 'classroom-lab-next' } }) : null
      ]);
    }

    function renderDiet() {
      if (revealed()) return [el('section', { class: 'card clab-setup' }, [referenceCard()]), ...dietResults()];
      const missing = [input.prediction ? null : '作出预测'].filter(Boolean), hintId = U.nextId('clab-hint');
      return [el('section', { class: 'card clab-setup' }, [
        referenceCard(),
        dietOptions('prediction', '三种吃法能量相同，你预测哪种的生态足迹最大？', input.prediction, (id) => update({ prediction: id })),
        el('div', { class: 'clab-reveal' }, [
          U.button({ text: '揭晓结果', kind: 'primary', size: 'lg', disabled: missing.length > 0, onClick: reveal, attrs: { 'data-role': 'classroom-lab-reveal', 'data-focus-key': 'reveal', 'aria-describedby': hintId } }),
          el('p', { id: hintId, text: missing.length ? `还需要：${missing.join('、')}` : '预测已记录，可以揭晓。' })
        ])
      ])];
    }
    function dietResults() {
      const outcome = verdict(result.diets, input.prediction), sides = plotSides(result.diets);
      const roundedSides = sides.map((row) => row.map((side) => Number(side.toFixed(2)))), maxSide = Math.max(0, ...roundedSides.map((row) => Math.max(0, ...row))), plotAspectRatio = maxSide > 0 ? 100 / maxSide : 1;
      const largest = outcome ? outcome.top.annualGha : 0;
      return [
        outcome ? el('section', { class: 'clab-verdict' + (outcome.correct ? ' is-correct' : ''), tabindex: '-1', 'data-role': 'classroom-lab-verdict' }, [
          el('p', { class: 'clab-verdict-main', text: verdictText(outcome) }),
          el('p', { text: `每天同样是 ${num(result.energyKcalPerDay, 4)} 千卡${isNum(outcome.ratio) ? `，${outcome.top.label}的足迹是${outcome.lowest.label}的 ${num(outcome.ratio, 2)} 倍` : ''}。` }),
          U.button({ text: '重新预测', icon: 'undo', size: 'sm', onClick: predictAgain, attrs: { 'data-role': 'classroom-lab-predict-again' } })
        ]) : null,
        el('section', { class: 'card clab-result' + (justRevealed ? ' is-fresh' : ''), 'data-role': 'classroom-lab-diet-gha' }, [
          cardHead('照这样吃一年的生态足迹', 'gha'),
          el('ul', { class: 'clab-bars' }, result.diets.map((diet) => el('li', { 'data-diet': diet.id }, [
            el('div', { class: 'clab-bar-name' }, [el('strong', null, [diet.label, hypotheticalTag(diet)]), el('span', { text: diet.dailyAmountLabel })]),
            el('div', { class: 'clab-bar-track', 'aria-hidden': 'true' }, [el('span', { style: `width:${(largest > 0 && isNum(diet.annualGha) ? diet.annualGha / largest * 100 : 0).toFixed(2)}%` })]),
            el('div', { class: 'clab-value' }, [el('strong', { 'data-metric': 'diet-annual', text: num(diet.annualGha) }), ' gha/人·年'])
          ])))
        ]),
        el('section', { class: 'card clab-result', 'data-role': 'classroom-lab-diet-land' }, [
          cardHead('每人一年食物需要的土地与水域', 'land'),
          el('ul', { class: 'clab-plots' }, result.diets.map((diet, dietIndex) => el('li', { 'data-diet': diet.id }, [
            el('div', { class: 'clab-plot', 'aria-hidden': 'true', style: `aspect-ratio:${plotAspectRatio.toFixed(6)}` }, diet.landAreas.map((area, areaIndex) => el('span', { class: LAND_CLASS[area.land] || 'c-scaled', style: `width:${roundedSides[dietIndex][areaIndex].toFixed(2)}%` }))),
            el('strong', { text: diet.label }),
            el('ul', { class: 'clab-land-list' }, diet.landAreas.map((area) => el('li', null, [el('span', { class: 'dot ' + (LAND_CLASS[area.land] || 'c-scaled') }), el('span', { text: area.label }), el('strong', { text: areaText(area) }), el('small', { class: 'clab-football', text: footballText(area) })])))
          ]))),
          el('p', { class: 'clab-note', text: '面积按全球平均单产折算，足球场按常用 105 m×68 m 推荐场地（7140 平方米/个）仅作面积类比。米饭和猪肉两组是假想极端情景，不是饮食建议。' })
        ])
      ];
    }

    function renderPower() {
      const electricity = Lab.electricityExperiment(input.electricityScale);
      const largestForest = Math.max(...Lab.POWER_SCALES.map((scale) => Lab.electricityExperiment(scale).year.forestM2));
      const periods = [
        { id: 'one', title: '用 1 度电', data: electricity.oneKwh, kwh: null },
        { id: 'day', title: '用 1 天', data: electricity.day, kwh: electricity.day.kwh },
        { id: 'year', title: '用 1 年', data: electricity.year, kwh: electricity.year.kwh }
      ];
      const fact = (metric, label, value, unit) => el('div', null, [el('dt', { text: label }), el('dd', null, [el('strong', { 'data-metric': metric, text: value }), ` ${unit}`])]);
      return [
        el('section', { class: 'card clab-setup' }, [scaleOptions()]),
        el('div', { class: 'clab-power', 'data-role': 'classroom-lab-power' }, periods.map(({ id, title, data, kwh }) => {
          const [forestValue, forestUnit] = areaParts(forestArea(data));
          return el('section', { class: 'card clab-power-card', 'data-period': id }, [
          el('h4', { text: title }),
          el('div', { class: 'clab-forest', 'aria-hidden': 'true' }, [el('span', { style: `--side:${(largestForest > 0 && isNum(data.forestM2) ? Math.sqrt(data.forestM2 / largestForest) : 0).toFixed(4)}` })]),
          el('dl', { class: 'clab-facts' }, [
            kwh === null ? null : fact('kwh', '用电', kwhText(kwh), '度'),
            fact('co2', '排放二氧化碳', num(data.co2Kg), '千克'),
            fact('forest', '森林吸收一年', `约 ${forestValue}`, forestUnit),
            fact('gha', '生态足迹', num(data.gha), 'gha')
          ]),
          id === 'year' && isNum(data.forestMuLow) && isNum(data.forestMuHigh) ? el('p', { class: 'clab-note', text: `森林吸收快慢不同，大约在 ${num(data.forestMuLow, 2)}—${num(data.forestMuHigh, 2)} 亩之间。` }) : null
          ]);
        })),
        el('div', { class: 'clab-key' }, [measureTag('forest'), el('p', { class: 'clab-note', text: '绿色方块按同一比例尺绘制，表示这片森林要持续吸收一整年，不是永久占用的土地。' })])
      ];
    }

    function renderCombined() {
      if (!revealed()) return [el('section', { class: 'card clab-locked', 'data-role': 'classroom-lab-locked' }, [
        el('h4', { text: '先完成第 1 步的预测' }),
        el('p', { text: '揭晓饮食结果后，就能把饮食和用电放在一起比较。' }),
        U.button({ text: '去做预测', iconAfter: 'right', kind: 'primary', onClick: () => goTo('diet') })
      ])];
      const { combined, electricity } = result, diet = result.diets.find((item) => item.id === combined.dietId);
      const daily = period === 'day', unit = daily ? 'gha/人·日' : 'gha/人·年';
      const total = daily ? combined.dailyGha : combined.annualGha;
      const parts = [
        { id: 'diet', label: '饮食', cls: 'c-food', gha: daily ? diet.dailyGha : combined.dietAnnualGha, share: combined.dietShare },
        { id: 'electricity', label: '生活用电', cls: 'c-housing', gha: daily ? electricity.day.gha : combined.electricityAnnualGha, share: combined.electricityShare }
      ];
      const bigger = parts[0].share >= parts[1].share ? parts[0] : parts[1];
      return [
        el('section', { class: 'card clab-setup' }, [
          dietOptions('selectedDiet', '饮食', input.selectedDiet, (id) => update({ selectedDiet: id }, combinedMessage(id)), true),
          scaleOptions()
        ]),
        el('section', { class: 'card clab-result', 'data-role': 'classroom-lab-combined' }, [
          cardHead(daily ? '一天的足迹' : '一年的足迹', 'gha'),
          el('div', { class: 'clab-period', role: 'group', 'aria-label': '时间范围' }, [['year', '一年'], ['day', '一天']].map(([id, label]) => el('button', { type: 'button', 'aria-pressed': period === id ? 'true' : 'false', 'data-focus-key': `period:${id}`, 'data-period': id, text: label, onclick: () => { period = id; render(); } }))),
          el('p', { class: 'clab-total' }, [el('strong', { 'data-metric': 'combined-total', text: num(total) }), ` ${unit}`]),
          el('div', { class: 'clab-stack', 'aria-hidden': 'true' }, parts.map((part) => el('span', { class: part.cls, style: `width:${((part.share || 0) * 100).toFixed(2)}%` }))),
          el('ul', { class: 'clab-parts' }, parts.map((part) => el('li', { 'data-part': part.id }, [
            el('span', { class: 'dot ' + part.cls }), el('span', { text: part.label }),
            el('strong', { text: pct(part.share, 0) }), el('span', { class: 'clab-value', text: `${num(part.gha)} ${unit}` })
          ]))),
          el('p', { class: 'clab-conclusion', text: `${diet.label}加上 ${input.electricityScale} 倍人均用电，${bigger.label}占了更大的一块（${pct(bigger.share, 0)}）。` }),
          el('p', { class: 'clab-note', text: '饮食和用电都折算成 gha，才能相加。生产土地与水域、森林吸收面积是另外两种量，不能加进来。' })
        ])
      ];
    }
    function combinedMessage(dietId) {
      const { combined } = Lab.calculate({ ...input, selectedDiet: dietId });
      return `合计 ${num(combined.annualGha)} gha/人·年，饮食占 ${pct(combined.dietShare, 0)}，用电占 ${pct(combined.electricityShare, 0)}。`;
    }

    const list = (items) => el('ul', { class: 'clab-list' }, items.map((text) => el('li', { text })));
    function sourceCard(source) {
      const title = source.title || source.table || source.publisher;
      const origin = [...new Set([source.publisher, source.table])].filter((text) => text && text !== title).join(' · ');
      return el('article', { class: 'source-card' }, [
        el('div', { class: 'source-card-head' }, [el('span', { text: source.kind }), el('span', { text: source.dataYear ? `数据年 ${source.dataYear}` : '数据年未注明' })]),
        el('h4', null, [source.url ? el('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer', text: title }) : title]),
        origin ? el('p', { text: origin }) : null,
        source.scope ? el('small', { text: source.scope }) : null
      ]);
    }
    function teacherEnergySetting() {
      if (!result) return el('p', { class: 'clab-note', text: '暂时无法读取高中生教学参考能量。' });
      const inputId = U.nextId('clab-custom-energy'), control = el('input', { class: 'input', id: inputId, name: 'customEnergy', type: 'number', min: '500', max: '5000', step: '50', value: String(result.energyKcalPerDay), required: true, 'data-focus-key': 'custom-energy' });
      const restoreDefault = () => update({ customEnergyKcal: null }, `已恢复${result.profile.label}的默认参考能量。`);
      return el('form', { class: 'clab-custom-energy', 'data-role': 'classroom-lab-custom-energy', onsubmit: (event) => {
        event.preventDefault();
        try { update({ customEnergyKcal: Number(control.value) }, `已应用自定义每日参考能量 ${control.value} 千卡。`); }
        catch (error) { notify(error.message, { kind: 'warn' }); control.focus(); }
      } }, [
        el('label', { for: inputId, text: '自定义每日参考能量（500—5000 千卡）' }),
        el('div', { class: 'clab-custom-controls' }, [
          control,
          el('button', { type: 'submit', class: 'btn btn-primary', text: '应用能量标尺' }),
          U.button({ text: '恢复默认能量', kind: 'ghost', disabled: input.customEnergyKcal === null, onClick: restoreDefault })
        ]),
        el('p', { class: 'clab-note', text: result.profile.custom ? '当前为自定义情景；三种饮食仍保持相同能量，均衡餐盘按比例缩放。' : '当前使用默认参考情景；修改后标记为自定义，不改变三种饮食的等能量条件。' })
      ]);
    }
    function renderTeacher() {
      U.clear(teacherBody);
      let details;
      try { details = referenceResult(); }
      catch (error) { teacherBody.appendChild(U.notice('bad', '无法读取说明', error.message)); return; }
      const foodRows = revealed() ? result.diets.flatMap((diet) => diet.foods.map((food) => [diet.label, food.label, num(food.dailyGrams), num(food.energyKcal)])) : [];
      const params = details.params || [];
      const notes = revealed() ? dietNotes(result.diets) : [];
      U.append(teacherBody, [
        el('h4', { text: '教学设置' }), teacherEnergySetting(),
        el('h4', { text: '适用边界' }), list([...BOUNDARIES, ...(details.warnings || []), ...notes]),
        el('h4', { text: '计算公式' }), el('dl', { class: 'clab-formulas' }, FORMULAS.map(([name, formula]) => el('div', null, [el('dt', { text: name }), el('dd', { text: formula })]))),
        foodRows.length ? U.dataTable([{ label: '情景' }, { label: '食物' }, { label: '克/天', num: true }, { label: '千卡/天', num: true }], foodRows, { caption: '每天的食物与能量' }) : null,
        params.length ? U.dataTable([{ label: '参数' }, { label: '数值', num: true }, { label: '单位' }, { label: '数据年' }], params.map((param) => [param.label || param.name || param.note || param.id, isNum(param.value) ? String(Number(param.value.toPrecision(6))) : null, param.unit, param.dataYear]), { caption: '计算参数', class: 'clab-params', wrapClass: 'table-tall' }) : null,
        el('h4', { text: '数据来源' }), el('div', { class: 'source-list' }, (details.sources || []).map(sourceCard))
      ]);
    }

    function render() {
      const active = root.document.activeElement;
      const focusKey = active && body.contains(active) ? active.getAttribute('data-focus-key') : null;
      U.clear(actions); U.clear(body);
      if (!started) renderIntro();
      else {
        actions.appendChild(U.button({ text: '重新开始', icon: 'reset', kind: 'ghost', onClick: reset, attrs: { 'data-role': 'classroom-lab-retake' } }));
        const current = STEPS.find((item) => item.id === step);
        let content;
        try { content = computeError ? [U.notice('bad', '无法计算', computeError)] : { diet: renderDiet, power: renderPower, combined: renderCombined }[step](); }
        catch (error) { content = [U.notice('bad', '无法计算', error.message)]; }
        U.append(body, [
          stepNav(),
          el('h3', { class: 'clab-heading', tabindex: '-1', 'data-role': 'classroom-lab-heading', text: current.title }),
          content, stepFooter()
        ]);
      }
      renderTeacher();
      const restored = focusKey && [...body.querySelectorAll('[data-focus-key]')].find((node) => node.getAttribute('data-focus-key') === focusKey);
      if (restored) restored.focus({ preventScroll: true });
    }
    function refresh() { render(); publish(); }

    compute(); render(); publish();
    return { publish, refresh, getState: () => ({ input: { ...input }, started, step, period }), getResult: () => (revealed() ? result : null) };
  }

  return { SAVE_KEY, STEPS, METHOD_STEPS, MEASURES, FORMULAS, BOUNDARIES, restore, num, areaText, footballText, verdict, plotSides, mount };
}));
