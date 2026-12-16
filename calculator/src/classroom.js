/* 生态足迹计算器 · 高中课堂版（classroom.js，无 DOM 依赖） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./params.js'), require('./calc.js'), require('./core/land.js'), require('./core/contributions.js'));
  else { root.EF = root.EF || {}; root.EF.classroom = factory(root.EF.params, root.EF.calc, root.EF.core.land, root.EF.core.contributions); }
}(typeof self !== 'undefined' ? self : this, function (P, C, L, Contrib) {
  'use strict';

  const ACCESS_DATE = '2026-12-15';
  const isNum = (x) => typeof x === 'number' && isFinite(x);
  const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const parseNum = (v) => (typeof v === 'number' ? (isFinite(v) ? v : NaN) : (typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN));
  const numOr = (v, fb) => { const x = parseNum(v); return isFinite(x) ? x : fb; };
  const r4 = (x) => Math.round(x * 1e4) / 1e4;
  const fx = (x, d) => (isNum(x) ? String(Number(x.toFixed(d))) : '—');
  const clone = (x) => (Array.isArray(x) ? x.map(clone) : (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, clone(v)])) : x));
  const percapMonthly = (id, sz) => P.value(id) * sz / 12;
  const EV_KWH_PER_KM = 0.16;

  const DEFAULTS = {
    area: 'national', commute: 'walk', longMode: 'hsr', meat: 1, animal: 1, fish: 1, plant: 1, distanceKm: 3, schoolDays: 200, occupants: 2,
    monthlyKWh: percapMonthly('base.residential_electricity_percapita', 3), householdSize: 3, homeNights: 7,
    monthlyGasM3: percapMonthly('base.residential_naturalgas_percapita', 3), annualLpgKg: P.value('base.residential_lpg_percapita') * 3, annualCoalKg: P.value('base.residential_coal_percapita') * 3, longTrips: 0, longRoundTripKm: 600,
    paperKg: null, timberM3: null, builtLandM2: null, landUsers: null
  };

  const LIMITS = Object.fromEntries([["meat",0,3,0,"畜肉食用频率","倍","畜肉消费倍数应在 0—3 之间"],["animal",0,3,0,"禽、蛋、奶合计","倍","禽蛋奶消费倍数应在 0—3 之间"],["fish",0,3,0,"水产品","倍","水产品消费倍数应在 0—3 之间"],["plant",0,3,0,"主食、蔬果和油糖合计","倍","主食蔬果消费倍数应在 0—3 之间"],["distanceKm",0,100,0,"单程距离","公里","单程距离应在 0—100 公里之间"],["schoolDays",0,366,0,"每年上学天数","天","上学天数应在 0—366 天之间"],["occupants",1,8,1,"小汽车同乘人数","人","小汽车同乘人数应为 1—8 的整数"],["monthlyKWh",0,100000,0,"家庭月用电量","kWh","家庭月用电量应在 0—100000 千瓦时之间"],["householdSize",1,30,1,"共同居住人数","人","共同居住人数应为 1—30 的整数"],["homeNights",0,7,0,"每周在家住几晚","晚","每周在家住的晚数应在 0—7 之间"],["monthlyGasM3",0,10000,0,"每月管道天然气","m³","家庭月用气量应在 0—10000 立方米之间"],["annualLpgKg",0,10000,0,"每年液化石油气","kg","家庭年液化石油气量应在 0—10000 千克之间"],["annualCoalKg",0,100000,0,"每年生活用煤","kg","家庭年生活用煤应在 0—100000 千克之间"],["longTrips",0,100,0,"每年长途出行次数","次","每年长途出行次数应在 0—100 次之间"],["longRoundTripKm",0,50000,0,"每次往返距离","公里","每次长途往返距离应在 0—50000 公里之间"]].map(([k, min, max, integer, label, unit, message]) => [k, { min, max, ...(integer ? { integer: true } : {}), label, unit, message }]));
  // 以下字段可留空：留空表示未填写，进入待补，不按 0 或全国平均补。
  const OPTIONAL_LIMITS = Object.fromEntries([["paperKg",0,1000,0,"每年用纸量","kg","每年用纸量应在 0—1000 千克之间"],["timberM3",0,100,0,"每年新增木制品（原木当量）","m³","原木当量应在 0—100 立方米之间"],["builtLandM2",0,100000,0,"住房实际占地","m²","住房实际占地应在 0—100000 平方米之间"],["landUsers",1,100000,1,"共同使用这块地的人数","人","共享人数应为 1—100000 的整数"]].map(([k, min, max, integer, label, unit, message]) => [k, { min, max, ...(integer ? { integer: true } : {}), label, unit, message, optional: true }]));
  const limitOf = (k) => LIMITS[k] || OPTIONAL_LIMITS[k];
  const AREAS = new Set(['national', 'urban', 'rural']), COMMUTES = new Set(['walk', 'bus', 'rail', 'gasoline', 'ev']), LONGS = new Set(['hsr', 'air', 'bus']);
  const outOfLimit = (k, x) => { const l = limitOf(k); return x < l.min || x > l.max || (l.integer && Math.floor(x) !== x); };
  const chk = (k, v) => { const x = numOr(v, DEFAULTS[k]); if (x === null) return null; if (outOfLimit(k, x)) throw new Error(limitOf(k).message); return x; };

  /** 旧存档的“禽鱼蛋奶”是一个倍数；拆出水产品后，缺 fish 时沿用 animal，使同一份旧答案的结果不变。 */
  function migrateInput(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || hasOwn(raw, 'fish') || !hasOwn(raw, 'animal')) return raw;
    return { ...raw, fish: raw.animal };
  }
  function normalize(i = {}) {
    i = i || {};
    return {
      area: AREAS.has(i.area) ? i.area : 'national', commute: COMMUTES.has(i.commute) ? i.commute : 'walk', longMode: LONGS.has(i.longMode) ? i.longMode : 'hsr',
      meat: chk('meat', i.meat), animal: chk('animal', i.animal), fish: chk('fish', i.fish === undefined ? i.animal : i.fish), plant: chk('plant', i.plant), distanceKm: chk('distanceKm', i.distanceKm), schoolDays: chk('schoolDays', i.schoolDays), occupants: chk('occupants', i.occupants),
      monthlyKWh: chk('monthlyKWh', i.monthlyKWh), householdSize: chk('householdSize', i.householdSize), homeNights: chk('homeNights', i.homeNights),
      monthlyGasM3: chk('monthlyGasM3', i.monthlyGasM3), annualLpgKg: chk('annualLpgKg', i.annualLpgKg), annualCoalKg: chk('annualCoalKg', i.annualCoalKg), longTrips: chk('longTrips', i.longTrips), longRoundTripKm: chk('longRoundTripKm', i.longRoundTripKm),
      paperKg: chk('paperKg', i.paperKg), timberM3: chk('timberM3', i.timberM3), builtLandM2: chk('builtLandM2', i.builtLandM2), landUsers: chk('landUsers', i.landUsers)
    };
  }
  function toPersonalInput(input, pre) {
    const s = pre ? input : normalize(input), hf = s.homeNights / 7, km = s.distanceKm * 2 * s.schoolDays;
    const tr = { car_km: null, car_type: 'gasoline', car_l_per100km: 7.5, ev_kWh: null, bus_pkm: null, rail_pkm: null, hsr_pkm: null, air_pkm: null };
    if (s.commute === 'bus') tr.bus_pkm = km; else if (s.commute === 'rail') tr.rail_pkm = km; else if (s.commute === 'gasoline' || s.commute === 'ev') { tr.car_type = s.commute; tr.car_km = km / s.occupants; }
    const lp = s.longTrips * s.longRoundTripKm;
    if (lp > 0) { if (s.longMode === 'air') tr.air_pkm = lp; else if (s.longMode === 'hsr') tr.hsr_pkm = lp; else tr.bus_pkm = (tr.bus_pkm || 0) + lp; }
    return { area: s.area, householdSize: s.householdSize, food: { mode: 'quick', answers: { meat: s.meat, animal: s.animal, fish: s.fish, plant: s.plant }, amounts: {} }, quick: { electricity: 1 }, housing: { electricity_kWh: s.monthlyKWh * 12 * hf, naturalGas_m3: s.monthlyGasM3 * 12 * hf, lpg_kg: s.annualLpgKg * hf, coal_kg: s.annualCoalKg * hf }, transport: tr };
  }
  /** 与教师端、个人版共用 EF.core.contributions：没用到的出行方式写成实际的 0，新增木纸与占地留空时保持待补。 */
  function contributionInput(input, pre) {
    const s = pre ? input : normalize(input), base = toPersonalInput(s, true), car = s.commute === 'gasoline' || s.commute === 'ev';
    const transport = { ...base.transport, car_km: car ? base.transport.car_km : 0, ev_kWh: s.commute === 'ev' ? base.transport.car_km * EV_KWH_PER_KM : null };
    for (const k of ['bus_pkm', 'rail_pkm', 'hsr_pkm', 'air_pkm']) if (transport[k] === null) transport[k] = 0;
    return { ...base, transport, electricityMode: 'actual', timber_m3: s.timberM3, paper_kg: s.paperKg, builtUp_m2: s.builtLandM2, builtUsers: s.landUsers };
  }

  const YIELD = (id) => P.yieldOf('fao-2024', id).value;
  const SHARED_SRC = [
    ['household-energy', '官方统计', '国家统计局', '人均生活能源：电力 997 kWh、天然气 43.4 m³、液化石油气 17.3 kg、煤炭 31 kg', '《中国统计年鉴2025》表 9-13', 2023, P.SRC.nbsElectricity2023.url, '全国居民人均生活消费量，分母为平均人口数。电力若含取暖，不要再用其他燃料重复填写同一用途；集中供暖没有直接用量时不计入。'],
    ['grid', '官方公告', '生态环境部、国家统计局', '全国电力二氧化碳排放因子 0.5306 kgCO₂/kWh', '2023 年电力二氧化碳排放因子公告附件', 2023, P.SRC.meeElec2023.url, '全国平均电力直接 CO₂ 排放因子，不是电力全生命周期碳足迹因子。'],
    ['transport', '研究参数', '毛保华团队；田佩宁等', '公交、轨道与民航人公里直接 CO₂ 系数', '高铁 30.48、民航 95.3、公交 42.47 gCO₂/人公里', '2019；公交样本年未查到', P.SRC.transportPkm.url, '仅直接 CO₂；民航不含高空非 CO₂ 效应，公交系数样本年未查到、可信度低；不同方式只作数量级比较。'],
    ['account', '研究账户', 'York University & University of Iceland for FoDaFo', '国家生态足迹与生物承载力账户 2026 版', 'NEFBA 2026 公开工作簿', '2023 完整账户；2025 世界承载力估计', P.SRC.nefba2026.url, '用其 2023 年全国人均消费足迹 3.570 gha 作背景参照、世界人均生物承载力 1.48 gha 换算当量，并用由工作簿反推的中国建设用地产量因子换算你填写的住房占地；不用于个人结果补差。'],
    ['yield', '研究参数', 'FAOSTAT 与历史文献', '世界平均单产与均衡因子', '2024 年作物统计，食糖按精炼糖当量估算，畜产、水产和原木沿用文献旧值', '1993 / 2024', P.SRC.faoQcl.url, `以实物量除以对应产品单产，再乘均衡因子。水产品 ${YIELD('fish')} kg/公顷、原木 ${YIELD('timber')} m³/公顷是 1990 年代文献旧值。糖料按甘蔗 12%、甜菜 11%、精炼 92% 估算，系数见 FAO 中国大陆技术表第 359 页。`],
    ['assumption', '教学假设', '本计算器', '通勤、住校、家庭分摊与统计边界', '课堂模型设置', '课堂设定', '', '每天往返按 2 倍单程；小汽车按同乘人数分摊；家庭能源按同住人数分摊，再乘“每周在家住几晚 ÷ 7”（学校宿舍能耗没有调查，未计入）；住房占地按你填写的实际占地 ÷ 共享人数。只把可核算项相加，不把日常消费、公共服务和学校道路等公共用地按全国平均补到个人；纸品到原木的换算系数未查到时标为待补，不用 0 或全国平均代替。']
  ].map(([id, kind, publisher, title, table, dataYear, url, scope]) => ({ id, kind, publisher, title, table, dataYear, url, accessedAt: ACCESS_DATE, scope }));
  const SOURCES_CACHE = Object.fromEntries([['national', '《中国统计年鉴2025》表 6-4', '全国居民', P.SRC.nbsFoodNational2024.url], ['urban', '《中国统计年鉴2025》表 6-9', '城镇居民', P.SRC.nbsFoodUrban2024.url], ['rural', '《中国统计年鉴2025》表 6-14', '农村居民', P.SRC.nbsFoodRural2024.url]].map(([a, table, g, url]) => [a, [{ id: 'food', kind: '官方统计', publisher: '国家统计局', title: g + '人均主要食品消费量（食物分组的换算基线）', table, dataYear: 2024, url, accessedAt: ACCESS_DATE, scope: g + '购买或自产自食量；分组倍数会同时作用到组内食品，不是精确的个体膳食调查。不含在外饮食，也不是高中生专属均值。' }, ...SHARED_SRC]]));
  const sourceEntries = (input) => clone(SOURCES_CACHE[normalize(input).area]);

  const FOOD_GROUP_DEFS = {
    meat: { label: '肉类', ids: ['meat'] },
    animal: { label: '禽、蛋、奶合计', ids: ['poultry', 'eggs', 'milk'] },
    fish: { label: '水产品', ids: ['fish'] },
    plant: { label: '主食、蔬果和油糖合计', ids: ['grain', 'oil', 'vegetables', 'fruit', 'sugar'] }
  };
  const FOOD_KEY = Object.fromEntries(Object.entries(FOOD_GROUP_DEFS).flatMap(([k, d]) => d.ids.map((id) => [id, k])));
  const FOOD_AREA_NAMES = { national: '全国居民', urban: '城镇居民', rural: '农村居民' };
  function foodReferenceValue(k, area = 'national') {
    let total = 0; for (const id of FOOD_GROUP_DEFS[k].ids) total += P.product(id).baseline[area];
    return total.toFixed(1);
  }
  function foodReference(k, area = 'national') {
    return `2024 年${FOOD_AREA_NAMES[area]}人均${FOOD_GROUP_DEFS[k].label} ${foodReferenceValue(k, area)} 千克/年`;
  }
  function foodReferenceAll(k) {
    return ['national', 'urban', 'rural'].map((a) => `${FOOD_AREA_NAMES[a]} ${foodReferenceValue(k, a)}`).join('、') + ' 千克/年';
  }
  function foodScale(k, m, area = 'national') {
    return `${m} 倍，约 ${(Number(foodReferenceValue(k, area)) * m).toFixed(1)} 千克/年`;
  }
  const NEUTRAL_FOOD = new Set(['plant', 'fish']);
  function foodOptionLabel(k, v, area = 'national') {
    const h = (OPTIONS[k] || []).find((o) => String(o[0]) === String(v));
    if (!h) return isNum(v) ? '×' + v : String(v);
    const n = Number(v), base = NEUTRAL_FOOD.has(k) && n === 1 ? `接近${FOOD_AREA_NAMES[area]}平均` : h[1].split('（')[0];
    if (n === 0) return base + '（0 倍）';
    if (n === 1) return `${base}（1 倍，${foodReference(k, area)}）`;
    return `${base}（${n} 倍，约 ${(Number(foodReferenceValue(k, area)) * n).toFixed(1)} 千克/年）`;
  }

  /** 每道题会落入哪些教材地类，界面在题目旁提示；食物按产品表的地类自动汇总 */
  const FIELD_LANDS = (() => {
    const out = {}, byLands = (ids) => L.LANDS.filter((land) => ids.some((id) => P.product(id).land === land));
    for (const [k, d] of Object.entries(FOOD_GROUP_DEFS)) out[k] = byLands(d.ids);
    out.area = byLands(Object.values(FOOD_GROUP_DEFS).flatMap((d) => d.ids));
    for (const k of ['commute', 'distanceKm', 'schoolDays', 'occupants', 'monthlyKWh', 'householdSize', 'homeNights', 'monthlyGasM3', 'annualLpgKg', 'annualCoalKg', 'longTrips', 'longMode', 'longRoundTripKm']) out[k] = ['carbon'];
    out.paperKg = out.timberM3 = ['forest']; out.builtLandM2 = out.landUsers = ['built'];
    return out;
  })();
  const landsOf = (k) => (FIELD_LANDS[k] || []).slice();
  const landHint = (k) => (FIELD_LANDS[k] ? '计入：' + FIELD_LANDS[k].map((land) => L.LAND_META[land].name).join('、') : '');

  const CLASSROOM_OPTS = { eqfSet: 'nfa-2026-derived', yieldSet: 'fao-2024', oceanMode: 'account' };
  const DEFAULT_MODEL = C.personalFootprint(toPersonalInput(DEFAULTS), CLASSROOM_OPTS);
  const WORLD_BC = DEFAULT_MODEL.world_biocapacity_per_capita, NAT_EFC = P.value('acct.china.2023.efc_percapita'), NAT_REF_PLANETS = r4(NAT_EFC / WORLD_BC);
  const EXTRA_PARAMS = P.snapshot([P.yieldOf('fao-2024', 'timber').entry.id, 'conversion.paper_timber', 'yf.china-2026-derived.built']);
  const SCOPE_WARN = '本页是“可核算足迹”：只汇总你自己填写、能按公式复算的项目——食物、家庭能源、出行，以及填写了的木材纸品和住房占地；不含日常消费、公共服务和学校道路等公共用地，不是完整生态足迹。';
  const REF_WARN = `全国人均消费足迹 ${NAT_EFC.toFixed(3)} gha 是全体居民平均的账户结果，只作背景参照，不参与你的结果，也不拿来补齐。`;
  const FOOD_WARN = DEFAULT_MODEL.warnings.filter((w) => w.includes('单产'));
  const WARN_BASE = [SCOPE_WARN, ...FOOD_WARN, '食物按全国平均消费量和组倍数估算，不是你的实测食谱；家庭能源按同住人数和每周在家晚数分摊，学校宿舍能耗未计入。'];
  const WARN_LONG = [...WARN_BASE, '假期长途出行按人公里乘交通排放系数计算，只含直接 CO₂。'];
  const COAL_WARNING = '终端口径下化石燃料不应含发电供热用煤；若已含，会与外购电重复计算。';
  const VIEW_NOTE = '按活动看和按教材六类看是同一批贡献的两种分法，合计相同，不能相加；各项分别四舍五入，显示值相加可能与合计差末位。';
  const COVERAGE_NOTE = '原三项（食物含水产品、家庭能源、出行）与旧版同口径：答案相同则数值相同，可直接比较。木材纸品和住房占地是新增项，旧版结果没有这两项；比较新旧结果时请看“原三项”。';
  const NOTE = '可核算足迹只含你填写、能按公式复算的项目；日常消费、公共服务和学校道路等公共用地没有个人可核实的数据，不按全国平均补。按活动看和按六类看是同一批贡献的两种分法，不能相加。它不等于你的完整生态足迹。';
  const UNACCOUNTED = [
    { id: 'consumption', name: '日常消费', note: '衣物、日用品、手机、娱乐等购买没有个人可核实的用量和系数，未计入。' },
    { id: 'public', name: '公共服务', note: '教育、医疗、治安等公共支出无法摊到个人，未计入。' },
    { id: 'forest', name: '没有填写的木材纸品', note: '只计你填写的原木当量和用纸量；家具、包装等没有填写的部分不按全国平均补。' },
    { id: 'built', name: '学校、道路等公共用地', note: '只计你填写的住房实际占地；学校与道路没有个人分摊依据，不由出行公里或建筑面积推算。' }
  ];

  const MODULE_DEFS = [['food', '食物'], ['housing', '家庭能源'], ['transport', '出行'], ['wood', '木材纸品'], ['land', '住房占地']];
  const FIELD_LABELS = { meat: '畜肉', animal: '禽蛋奶', fish: '水产品', plant: '主食蔬果', area: '食物参照人群', commute: '上学通勤', distanceKm: '单程距离', schoolDays: '上学天数', occupants: '同乘人数', monthlyKWh: '家庭用电', householdSize: '同住人数', homeNights: '每周在家晚数', monthlyGasM3: '管道天然气', annualLpgKg: '液化石油气', annualCoalKg: '生活用煤', longTrips: '假期长途', longMode: '长途方式', longRoundTripKm: '往返距离', paperKg: '纸品', timberM3: '木制品（原木当量）', builtLandM2: '住房实际占地', landUsers: '共享人数' };
  const UNIT_ZH = { kg: '千克', m3: '立方米', m2: '平方米' };
  const HOME = ['householdSize', 'homeNights'], COMMUTE_KEYS = ['commute', 'distanceKm', 'schoolDays'], LONG_KEYS = ['longTrips', 'longMode', 'longRoundTripKm'];
  const REASON_LABEL = { unanswered: '未填写', 'factor-missing': '缺换算系数', 'denominator-missing': '缺共享人数' };
  function recordPlace(id, s) {
    if (id.startsWith('food.')) { const product = id.slice(5); return { module: 'food', keys: [FOOD_KEY[product]], label: P.product(product).name }; }
    const longBus = s.longMode === 'bus' && s.longTrips * s.longRoundTripKm > 0, commuteBus = s.commute === 'bus';
    const places = {
      'housing.electricity_kWh': ['housing', ['monthlyKWh', ...HOME], '家庭用电'], 'housing.naturalGas_m3': ['housing', ['monthlyGasM3', ...HOME], '管道天然气'],
      'housing.lpg_kg': ['housing', ['annualLpgKg', ...HOME], '液化石油气'], 'housing.coal_kg': ['housing', ['annualCoalKg', ...HOME], '生活用煤'],
      'transport.car_km': ['transport', [...COMMUTE_KEYS, 'occupants'], '小汽车通勤'],
      'transport.bus_pkm': ['transport', [...(commuteBus || !longBus ? COMMUTE_KEYS : []), ...(longBus ? LONG_KEYS : [])], commuteBus && longBus ? '公交（通勤与长途）' : longBus ? '长途公交' : '公交通勤'],
      'transport.rail_pkm': ['transport', COMMUTE_KEYS, '轨道交通通勤'], 'transport.hsr_pkm': ['transport', LONG_KEYS, '高铁长途'], 'transport.air_pkm': ['transport', LONG_KEYS, '飞机长途'],
      timber_m3: ['wood', ['timberM3'], '木制品（原木当量）'], paper_kg: ['wood', ['paperKg'], '纸品'], builtUp_m2: ['land', ['builtLandM2', 'landUsers'], '住房实际占地']
    };
    if (!places[id]) throw new Error('课堂没有登记这项贡献：' + id);
    const [module, keys, label] = places[id];
    return { module, keys, label };
  }
  function reasonOf(rec) {
    if (rec.status !== 'missing') return null;
    if (rec.value === null) return 'unanswered';
    if (rec.factors.some((f) => f.value === null)) return 'factor-missing';
    return rec.denominator === null ? 'denominator-missing' : 'unanswered';
  }
  function reasonNote(reason, label, rec) {
    if (reason === 'factor-missing') { const f = rec.factors.find((x) => x.value === null); return `${label}缺换算系数，待补：${f.note || f.id}不按全国平均或 0 代替。`; }
    if (reason === 'denominator-missing') return `${label}缺共享人数，待补：请填写共同使用这块地的人数。`;
    return `${label}未填写，待补。`;
  }
  const factorOf = (rec, prefix) => rec.factors.find((f) => f.id.startsWith(prefix)) || { value: null };
  function activityCO2(rec) {
    const v = rec.value;
    if (rec.id === 'housing.electricity_kWh') return `${fx(v, 1)} kWh × ${factorOf(rec, 'elec.').value} kgCO₂/kWh ÷ 1000`;
    if (rec.id.startsWith('housing.')) return `${rec.question} ${fx(v, 1)} ${UNIT_ZH[rec.unit] || rec.unit} ÷ 1000 × 低位热值 ÷ 1000 × 含碳量 × 氧化率 × 44/12`;
    if (rec.id === 'transport.car_km') return factorOf(rec, 'ev_kWh').value !== null ? `${fx(v, 1)} 公里 × ${EV_KWH_PER_KM} kWh/公里 × 电力因子 ÷ 1000` : `${fx(v, 1)} 公里 × ${factorOf(rec, 'car_l_per100km').value} L/100km ÷ 100 × ${factorOf(rec, 'density.').value} kg/L × 汽油排放系数`;
    return `${fx(v, 0)} 人公里 × ${rec.factors[0].value} gCO₂/人公里 ÷ 1000000`;
  }
  function formulaOf(rec, place) {
    const g = `${fx(rec.gha, 4)} gha`, den = rec.denominator;
    if (rec.status === 'not_applicable') return `${place.label}：不适用`;
    if (rec.land === 'carbon') { const co2 = `${fx(rec.co2_t, 4)} tCO₂`; return `${activityCO2(rec)} = ${co2}；${co2} × K ${fx(rec.K, 4)}${den !== 1 ? ` ÷ ${fx(den, 0)} 人` : ''} = ${g}`; }
    if (rec.id === 'builtUp_m2') return `${fx(rec.value, 1)} 平方米 ÷ ${fx(den, 0)} 人 ÷ 10000 × 产量因子 ${fx(factorOf(rec, 'yf.').value, 4)} × 均衡因子 ${fx(factorOf(rec, 'eqf.').value, 4)} = ${g}`;
    if (rec.id === 'paper_kg') return `用纸 ${fx(rec.value, 1)} 千克，无需换算 = ${g}`;
    const unit = UNIT_ZH[rec.amount_unit] || rec.amount_unit;
    const qty = rec.multiplierBase ? `${fx(rec.value, 2)} 倍 × ${fx(rec.multiplierBase.value, 1)} ${unit}` : `${fx(rec.amount, 3)} ${unit}`;
    return `${qty} ÷ 世界单产 ${fx(factorOf(rec, 'yield.').value, 2)} ${unit}/公顷 × 均衡因子 ${fx(factorOf(rec, 'eqf.').value, 4)} = ${g}`;
  }
  function itemOf(rec, s, fieldOverride) {
    const place = fieldOverride ? { module: 'transport', keys: [fieldOverride], label: FIELD_LABELS[fieldOverride] } : recordPlace(rec.id, s), reason = reasonOf(rec), field = fieldOverride || place.keys[0];
    return { id: rec.id, land: rec.land, module: place.module, label: place.label, fields: place.keys, field, step: stepOfField(field), value: rec.value, unit: rec.unit, amount: isNum(rec.amount) ? rec.amount : null, method: rec.method, status: rec.status, gha: rec.gha,
      reason, note: reason ? reasonNote(reason, place.label, rec) : null, formula: reason ? reasonNote(reason, place.label, rec) : formulaOf(rec, place), yieldFallback: !!rec.yieldFallback,
      factors: rec.factors.map((f) => ({ id: f.id, value: f.value, unit: f.unit, dataYear: f.dataYear, source: f.source, confidence: f.confidence })) };
  }
  function tally(items) {
    const known = items.filter((i) => i.status === 'known'), missing = items.filter((i) => i.status === 'missing');
    const raw = known.length ? known.reduce((sum, i) => sum + i.gha, 0) : null, gha = raw === null ? null : r4(raw);
    return { gha, total_gha: missing.length ? null : gha, status: missing.length ? 'missing' : known.length ? 'known' : 'not_applicable',
      missing: missing.map((i) => ({ id: i.id, label: i.label, field: i.field, step: i.step, reason: i.reason, reasonLabel: REASON_LABEL[i.reason], note: i.note })) };
  }
  function answerText(k, s) {
    const v = s[k], hf = `× 12 × ${fx(s.homeNights, 2)}/7 ÷ ${s.householdSize} 人`;
    if (FOOD_GROUP_DEFS[k]) return `${fx(v, 2)} 倍（约 ${(Number(foodReferenceValue(k, s.area)) * v).toFixed(1)} 千克/年）`;
    if (k === 'commute') return s.commute === 'walk' ? '步行 / 骑行' : `${optionLabel('commute', s.commute)}，单程 ${fx(s.distanceKm, 1)} 公里 × 2 × ${fx(s.schoolDays, 0)} 天${s.commute === 'gasoline' || s.commute === 'ev' ? ` ÷ ${s.occupants} 人` : ''}`;
    if (k === 'longTrips') return s.longTrips > 0 && s.longRoundTripKm > 0 ? `${optionLabel('longMode', s.longMode)} ${fx(s.longTrips, 1)} 次 × ${fx(s.longRoundTripKm, 1)} 公里` : '无长途出行';
    if (k === 'monthlyKWh') return `${fx(v, 1)} kWh/月 ${hf}`;
    if (k === 'monthlyGasM3') return `${fx(v, 1)} m³/月 ${hf}`;
    if (k === 'annualLpgKg' || k === 'annualCoalKg') return `${fx(v, 1)} 千克/年 × ${fx(s.homeNights, 2)}/7 ÷ ${s.householdSize} 人`;
    if (k === 'builtLandM2') return v === null ? '未填写' : `${fx(v, 1)} 平方米 ÷ ${s.landUsers === null ? '？' : s.landUsers} 人`;
    if (v === null) return '未填写';
    return `${fx(v, 3)} ${k === 'paperKg' ? '千克/年' : k === 'timberM3' ? '立方米/年' : limitOf(k) ? limitOf(k).unit : ''}`;
  }
  function landOf(land, items, s, dir) {
    const own = items.filter((i) => i.land === land), t = tally(own), answers = [];
    for (const it of own) {
      let a = answers.find((x) => x.field === it.field);
      if (!a) answers.push(a = { field: it.field, label: FIELD_LABELS[it.field], text: answerText(it.field, s), step: it.step, items: [] });
      a.items.push(it.id);
    }
    for (const a of answers) {
      const mine = own.filter((i) => a.items.includes(i.id));
      Object.assign(a, (({ gha, status }) => ({ gha, status }))(tally(mine)));
      // 同一食物组可能分落两类（如禽蛋奶的蛋类计入耕地），只写出落在本类的那部分实物量
      if (FOOD_GROUP_DEFS[a.field] && mine.length < FOOD_GROUP_DEFS[a.field].ids.length) a.text = `${fx(s[a.field], 2)} 倍，本类只含${mine.map((i) => `${i.label} ${(i.amount || 0).toFixed(1)} 千克`).join('、')}`;
    }
    const parts = answers.filter((a) => a.status === 'missing' || a.gha > 0).map((a) => a.status === 'missing' ? `${a.label}待补` : `${a.label} ${fx(a.gha, 4)}`);
    const name = L.LAND_META[land].name, known = fx(t.gha === null ? 0 : t.gha, 4);
    const tail = t.status !== 'missing' ? ` = ${known} gha` : t.gha === null ? ' → 完整值待补' : ` → 已知 ${known} gha，完整值待补`;
    const formula = `${name} = ${parts.length ? parts.join(' + ') : '0'}${tail}`;
    return { id: land, name, aliases: L.LAND_META[land].aliases.slice(), ...t, share: t.gha === null ? null : dir > 0 ? t.gha / dir : 0, answers, items: own, formula };
  }
  function sixOf(items, s, dir) {
    const lands = L.LANDS.map((land) => landOf(land, items, s, dir));
    const missing = lands.flatMap((l) => l.missing.map((m) => ({ ...m, land: l.id, landName: l.name })));
    const knownItems = items.filter((i) => i.status === 'known'), known = knownItems.length, complete = missing.length === 0;
    // 六类总量按未修约贡献直接求和，不沿用活动组先修约再相加的 dir，因此可能与可核算足迹差末位
    const exactKnown = r4(knownItems.reduce((acc, i) => acc + i.gha, 0));
    return { lands, known_gha: exactKnown, total_gha: complete ? exactKnown : null, complete, status: complete ? 'known' : 'missing', missing,
      coverage: known + missing.length ? known / (known + missing.length) : null, note: VIEW_NOTE };
  }
  const landValueText = (l) => (l.status === 'missing' ? (l.gha === null ? '待补' : `已知 ${fx(l.gha, 3)} gha，另有待补`) : `${(l.gha || 0).toFixed(3)} gha`);
  function classroomWarnings(s, lP, six) {
    const w = [...(lP > 0 ? WARN_LONG : WARN_BASE)];
    if (s.monthlyKWh > 0 && s.homeNights > 0 && s.annualCoalKg > 0) w.push(COAL_WARNING);
    w.push(`按教材六类（与活动分组是同一批贡献，不能相加）：${six.lands.map((l) => `${l.name} ${landValueText(l)}`).join('、')}。`);
    if (!six.complete) w.push(`完整六类目标尚未完成：${six.missing.map((m) => `${m.landName}·${m.label}${m.reasonLabel}`).join('、')}。待补项不填 0，也不按全国平均补。`);
    w.push(REF_WARN);
    return w;
  }

  function ClassroomResult(d) {
    const s = d.s;
    this.kind = 'classroom'; this.input = s; this.direct_gha = d.dir; this.accounted_gha = d.dir; this.other_gha = null; this.total_gha = d.dir; this.planets = d.pl;
    this.comparable_gha = d.comparable; this.coverage_note = COVERAGE_NOTE;
    this.world_biocapacity_per_capita = WORLD_BC;
    this.national_reference = { id: 'national', name: '全国人均消费足迹', gha: NAT_EFC, planets: NAT_REF_PLANETS, dataYear: 2023, note: '全体居民平均的账户结果，只作背景参照，不是你的结果，也不参与你的足迹加总。' };
    this.unaccounted = clone(UNACCOUNTED);
    this.modules = d.modules; this.largest = d.modules.reduce((best, m) => (m.gha !== null && m.gha > best.gha ? m : best), d.modules[0]);
    this.six = d.six;
    this.activity = { annualRoundTripKm: d.km, allocatedCarKm: s.commute === 'gasoline' || s.commute === 'ev' ? d.km / s.occupants : null, annualHouseholdKWh: s.monthlyKWh * 12, personalKWh: d.eP, annualGasM3: s.monthlyGasM3 * 12, longPkm: d.lP, homeNights: s.homeNights,
      paperKg: s.paperKg, timberM3: s.timberM3, builtLandM2: s.builtLandM2, landUsers: s.landUsers, personalLandM2: s.builtLandM2 !== null && s.landUsers !== null ? s.builtLandM2 / s.landUsers : null };
    this.sources = sourceEntries(s); this.params = clone([...DEFAULT_MODEL.params.filter((p) => p.id !== 'service.scalable_share'), ...EXTRA_PARAMS]); this.warnings = classroomWarnings(s, d.lP, d.six); this.missing = DEFAULT_MODEL.missing.slice(); this.note = NOTE;
  }
  ClassroomResult.prototype.toJSON = function () { return { kind: this.kind, input: this.input, direct_gha: this.direct_gha, accounted_gha: this.accounted_gha, other_gha: this.other_gha, total_gha: this.total_gha, comparable_gha: this.comparable_gha, coverage_note: this.coverage_note, planets: this.planets, world_biocapacity_per_capita: this.world_biocapacity_per_capita, national_reference: this.national_reference, unaccounted: this.unaccounted, modules: this.modules, largest: this.largest, six: this.six, activity: this.activity, sources: this.sources, params: this.params, warnings: this.warnings, missing: this.missing, note: this.note }; };

  function splitBus(records, s) {
    const lp = s.longTrips * s.longRoundTripKm, km = s.distanceKm * 2 * s.schoolDays;
    if (s.commute !== 'bus' || s.longMode !== 'bus' || !(lp > 0) || !(km > 0)) return records;
    const i = records.findIndex((rec) => rec.id === 'transport.bus_pkm'), rec = records[i];
    if (i < 0 || rec.status !== 'known' || Math.abs(rec.value - km - lp) > 1e-6) return records;
    const part = (value, id, field) => ({ ...rec, id: rec.id + id, value, amount: value, co2_t: rec.co2_t * value / rec.value, gha: rec.gha * value / rec.value, _classroomField: field });
    return [...records.slice(0, i), part(km, '', 'commute'), part(lp, '.long', 'longTrips'), ...records.slice(i + 1)];
  }
  function calcNorm(s) {
    const records = splitBus(Contrib.personalContributions(contributionInput(s, true), CLASSROOM_OPTS).activity.records, s), items = records.map((rec) => itemOf(rec, s, rec._classroomField));
    const modules = MODULE_DEFS.map(([id, name]) => { const own = items.filter((i) => i.module === id); return { id, name, ...tally(own), lands: L.LANDS.filter((land) => own.some((i) => i.land === land)) }; });
    // 先把各活动组修约到 4 位再相加，与旧版“三项相加”的末位保持一致。
    const sum = (list) => r4(list.reduce((acc, m) => acc + (m.gha === null ? 0 : m.gha), 0)), dir = sum(modules);
    modules.forEach((m) => { m.share = m.gha === null ? null : dir > 0 ? m.gha / dir : 0; });
    const hS = (s.homeNights / 7) / s.householdSize, eP = s.monthlyKWh * 12 * hS, km = s.distanceKm * 2 * s.schoolDays, lP = s.longTrips * s.longRoundTripKm;
    return new ClassroomResult({ s, modules, dir, comparable: sum(modules.slice(0, 3)), six: sixOf(items, s, dir), pl: r4(dir / WORLD_BC), km, eP, lP });
  }
  const calculate = (input) => calcNorm(normalize(input));
  const copyInput = (s) => Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k]]));

  function buildActions(cur) {
    const s = cur.input, list = [];
    const add = (id, label, detail, k, v) => {
      const alt = copyInput(s); alt[k] = v;
      const res = calcNorm(alt), dS = cur.direct_gha - res.direct_gha;
      if (dS <= 1e-6) return;
      const item = { id, label, detail, input: alt, result: res, directSaved: r4(dS), totalSaved: r4(dS) };
      Object.defineProperty(item, '_k', { value: k }); Object.defineProperty(item, '_v', { value: v });
      list.push(item);
    };
    if (s.commute === 'gasoline' || s.commute === 'ev') add('commute', '上学改乘公交', '同样的单程距离、天数和同乘人数，只把主要通勤方式改成公交。', 'commute', 'bus');
    else if ((s.commute === 'bus' || s.commute === 'rail') && s.distanceKm <= 3) add('commute', '在安全且距离合适时改步行或骑行', '单程不超过 3 公里时给出该选项，不把步行当作所有距离的替代。', 'commute', 'walk');
    if (s.meat > 0.4) add('meat', '畜肉降到每周 1—2 次', '只改畜肉档位，禽蛋奶、水产品和主食蔬果保持不变。', 'meat', 0.4);
    const eRef = percapMonthly('base.residential_electricity_percapita', s.householdSize);
    if (s.monthlyKWh > eRef * 1.01) add('electricity', '家庭月用电降到全国居民人均参考水平', `目标约 ${eRef.toFixed(1)} kWh/月（同住 ${s.householdSize} 人，按 2023 年全国居民人均生活用电 ${P.value('base.residential_electricity_percapita')} kWh/年折算）；这是全国居民参考，不是达标标准。`, 'monthlyKWh', eRef);
    const gRef = percapMonthly('base.residential_naturalgas_percapita', s.householdSize);
    if (s.monthlyGasM3 > gRef * 1.01) add('gas', '家庭月用气降到全国居民人均参考水平', `目标约 ${gRef.toFixed(1)} m³/月（同住 ${s.householdSize} 人，按 2023 年全国居民人均生活天然气 ${P.value('base.residential_naturalgas_percapita')} m³/年折算）；只比较管道天然气，参考值不是要求。`, 'monthlyGasM3', gRef);
    if (s.longMode === 'air' && s.longTrips > 0 && s.longRoundTripKm > 0) add('long-travel', '长途出行在适合铁路时改乘高铁', '保持次数和往返距离不变，只替换交通方式；不适合铁路的行程不应强行替换。', 'longMode', 'hsr');
    return list;
  }
  const actionList = (input) => buildActions(calculate(input));
  function applyActionIds(input, ids) {
    let st = normalize(input);
    for (let i = 0, n = ids ? ids.length : 0; i < n; i++) {
      const action = buildActions(calcNorm(st)).find((a) => a.id === ids[i]);
      if (action) st[action._k] = action._v;
    }
    return normalize(st);
  }
  function scenarios(input) {
    const current = calculate(input), actions = buildActions(current);
    const combinedInput = applyActionIds(current.input, actions.map((a) => a.id));
    const combinedResult = calcNorm(combinedInput), dS = current.direct_gha - combinedResult.direct_gha;
    return { current, actions, combined: { id: 'combined', label: '全部行动与情景一起尝试', detail: '仅用于观察组合效果，不代表推荐把所有选项都做到；各项变化都可以自己复算，也可直接相加。', input: combinedInput, result: combinedResult, directSaved: r4(dS), totalSaved: r4(dS) } };
  }
  const challenge = (input) => actionList(input)[0] || null;

  const OPTIONS = {
    area: [['national', '全国居民参考'], ['urban', '城镇居民参考'], ['rural', '农村居民参考']],
    meat: [[0, '不吃畜肉（0 倍）'], [0.4, `每周 1—2 次（${foodScale('meat', 0.4)}）`], [0.8, `每周 3—4 次（${foodScale('meat', 0.8)}）`], [1, `每周 5—6 次（1 倍，${foodReference('meat')}）`], [1.8, `每天 2 次以上（${foodScale('meat', 1.8)}）`]],
    animal: [[0, '基本不吃（0 倍）'], [0.4, `每周 1—2 次（${foodScale('animal', 0.4)}）`], [0.8, `每周 3—4 次（${foodScale('animal', 0.8)}）`], [1, `每周 5—6 次（1 倍，${foodReference('animal')}）`], [1.8, `每天 2 次以上（${foodScale('animal', 1.8)}）`]],
    fish: [[0, '基本不吃（0 倍）'], [0.4, `很少（${foodScale('fish', 0.4)}）`], [0.8, `偏少（${foodScale('fish', 0.8)}）`], [1, `接近全国居民平均（1 倍，${foodReference('fish')}）`], [1.8, `明显偏多（${foodScale('fish', 1.8)}）`]],
    plant: [[0.6, `明显偏少（${foodScale('plant', 0.6)}）`], [0.8, `偏少（${foodScale('plant', 0.8)}）`], [1, `接近全国居民平均（1 倍，${foodReference('plant')}）`], [1.2, `偏多（${foodScale('plant', 1.2)}）`], [1.5, `明显偏多（${foodScale('plant', 1.5)}）`]],
    commute: [['walk', '步行 / 骑行'], ['bus', '公交车'], ['rail', '地铁 / 轨道交通'], ['gasoline', '汽油小汽车'], ['ev', '纯电小汽车']],
    longMode: [['hsr', '高铁'], ['air', '飞机'], ['bus', '长途公交']]
  };
  const STEPS = [
    { id: 'food', title: '食堂怎么吃？', lead: '先选畜肉频率，再调整禽蛋奶、水产品和主食蔬果；“1 倍”默认是 2024 年全国居民人均消费量。', fields: ['meat', 'animal', 'fish', 'plant', 'area'], optional: false },
    { id: 'commute', title: '上学怎么去，用多少纸？', lead: '通勤按一年上学估算，不代表全年全部出行；用纸包括课本、作业本、试卷和打印纸，不知道可以留空。', fields: ['commute', 'distanceKm', 'schoolDays', 'occupants', 'paperKg'], optional: false },
    { id: 'energy', title: '家里用多少能源、木材和土地？', lead: '从电费单或用电 App 找月电量；住校生填每周在家住几晚。燃气、液化气和煤默认按全国人均量折算，不用就填 0。木材和住房占地不知道可以留空，结果会标为待补。', fields: ['monthlyKWh', 'householdSize', 'homeNights', 'monthlyGasM3', 'annualLpgKg', 'annualCoalKg', 'timberM3', 'builtLandM2', 'landUsers'], optional: false },
    { id: 'travel', title: '寒暑假会出远门吗？', lead: '没有长途出行就填 0 次，或直接跳过。', fields: ['longTrips', 'longMode', 'longRoundTripKm'], optional: true },
  ];
  function stepOfField(key) { const i = STEPS.findIndex((s) => s.fields.includes(key)); return i < 0 ? null : STEPS[i].id; }
  function validateField(key, raw) {
    const l = limitOf(key); if (!l) return { ok: true, value: raw, message: '' };
    if (raw === '' || raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return l.optional ? { ok: true, value: null, message: '' } : { ok: false, value: null, message: '请填写' + l.label };
    const x = parseNum(raw); if (!isFinite(x)) return { ok: false, value: null, message: l.label + '需要填写数字' };
    return outOfLimit(key, x) ? { ok: false, value: x, message: l.message } : { ok: true, value: x, message: '' };
  }
  const FOOD_OPTION_KEYS = new Set(['meat', 'animal', 'fish', 'plant']);
  const optionLabel = (k, v, area = 'national') => (FOOD_OPTION_KEYS.has(k) ? foodOptionLabel(k, v, area) : ((OPTIONS[k] || []).find((o) => String(o[0]) === String(v)) || [null, isNum(v) ? '×' + v : String(v)])[1]);
  const shortNum = (x) => (isNum(x) ? String(Math.round(x * 10) / 10) : '—');
  function answerSummary(input) {
    const s = normalize(input), car = s.commute === 'gasoline' || s.commute === 'ev';
    const food = [['animal', '禽蛋奶'], ['fish', '水产品'], ['plant', '主食蔬果']].filter(([k]) => s[k] !== 1).map(([k, name]) => `；${name} ${optionLabel(k, s[k], s.area)}`).join('');
    const wood = s.timberM3 === null ? '' : ` · 木材 ${fx(s.timberM3, 3)} m³/年`;
    const land = s.builtLandM2 === null ? ' · 住房占地未填' : ` · 住房占地 ${shortNum(s.builtLandM2)} m² ÷ ${s.landUsers === null ? '？' : s.landUsers} 人`;
    return [
      { step: 'food', title: '饮食', text: `畜肉 ${optionLabel('meat', s.meat, s.area)}${food}` },
      { step: 'commute', title: '上学', text: `${optionLabel('commute', s.commute)} · 单程 ${shortNum(s.distanceKm)} 公里 · ${shortNum(s.schoolDays)} 天${car ? ` · ${s.occupants} 人同乘` : ''}${s.paperKg === null ? ' · 用纸未填' : ` · 用纸 ${shortNum(s.paperKg)} kg/年`}` },
      { step: 'energy', title: '家庭能源与占地', text: `月用电 ${shortNum(s.monthlyKWh)} kWh · ${s.householdSize} 人同住${s.homeNights !== 7 ? ` · 每周在家 ${s.homeNights} 晚` : ''}${s.monthlyGasM3 > 0 ? ` · 天然气 ${shortNum(s.monthlyGasM3)} m³/月` : ''}${wood}${land}` },
      { step: 'travel', title: '假期出行', text: s.longTrips > 0 && s.longRoundTripKm > 0 ? `${optionLabel('longMode', s.longMode)} · ${shortNum(s.longTrips)} 次 × ${shortNum(s.longRoundTripKm)} 公里` : '无长途出行' }
    ];
  }

  return { DEFAULTS: clone(DEFAULTS), LIMITS: clone(LIMITS), OPTIONAL_LIMITS: clone(OPTIONAL_LIMITS), OPTIONS: clone(OPTIONS), STEPS: clone(STEPS), FIELD_LABELS: clone(FIELD_LABELS), VIEW_NOTE, COVERAGE_NOTE, normalize, migrateInput, validateField, optionLabel, answerSummary, foodReference, foodReferenceAll, landHint, landsOf, toPersonalInput, contributionInput, calculate, actionList, applyActionIds, scenarios, challenge, sourceEntries };
}));
