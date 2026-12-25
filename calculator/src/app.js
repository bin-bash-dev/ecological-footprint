/* 应用组合根：只装配服务、页面和外壳，不保存页面业务公式。 */
(function () {
  'use strict';
  const EF = window.EF, P = EF.params, U = EF.ui, ST = EF.store;
  const APP_VERSION = EF.version.APP_VERSION;
  const KIND_LABEL = { classroom: '课堂', classroomLab: '课堂', personal: '个人研究版', simplePersonal: '个人', regional: '区域', case: '算例复现' };
  const oneOf = (value, list, fallback) => list.includes(value) ? value : fallback;
  function safeStorage() {
    try { const storage = window.localStorage; storage.setItem('__ef_probe__', '1'); storage.removeItem('__ef_probe__'); return storage; }
    catch (error) { const fail = () => { throw error; }; return { getItem: fail, setItem: fail, removeItem: fail }; }
  }
  let shell = null;
  const store = ST.createStore({ storage: safeStorage(), onStatus: (status) => { if (shell) shell.setSaveStatus(status); } });
  const saved = store.load();
  const savedSimplePersonal = saved.simplePersonal;
  const legacyLab = savedSimplePersonal && (savedSimplePersonal.schema === 2 ? savedSimplePersonal : savedSimplePersonal.input && savedSimplePersonal.input.schema === 2 ? savedSimplePersonal.input : null);
  if (legacyLab) {
    if (!saved.classroomLab || !Object.keys(saved.classroomLab).length) { saved.classroomLab = legacyLab; store.save('classroomLab', saved.classroomLab); }
    saved.simplePersonal = {}; store.save('simplePersonal', {});
  }
  const prefs = ST.mergeKnown({ theme: 'auto', edition: 'simple', tab: 'classroom', fontScale: 100, caseId: 'sanming2020', caseYears: { fujian2006_2010: 2010, changting2000_2005: 2003 }, regionalScale: 'city', period: 'year', personalObserved: false, regionalObserved: false }, saved.prefs);
  prefs.theme = oneOf(prefs.theme, ['auto', 'light', 'dark'], 'auto');
  prefs.edition = oneOf(prefs.edition, ['simple', 'detailed'], 'simple');
  prefs.tab = oneOf(prefs.tab, ['classroom', 'personal', 'regional', 'economy', 'cases', 'params', 'about'], 'classroom');
  prefs.regionalScale = oneOf(prefs.regionalScale, ['person', 'city', 'country'], 'city');
  prefs.period = oneOf(prefs.period, ['year', 'day'], 'year');
  prefs.fontScale = Number.isFinite(Number(prefs.fontScale)) ? [50, 75, 100, 150, 200].reduce((best, v) => (Math.abs(v - prefs.fontScale) < Math.abs(best - prefs.fontScale) ? v : best)) : 100;
  const savePrefs = () => store.save('prefs', prefs);
  const resultCenter = EF.resultCenter.createResultCenter();
  const exporter = EF.exportService;
  const printer = EF.printService.create({ P, C: EF.calc, Cases: EF.cases, Classroom: EF.classroom, U, Scale: EF.core.scale, observationReport: EF.pages.personal.observationReport, extensionsReport: EF.pages.regionalExtensions.report });
  const draftOptions = (draft) => {
    if (!draft || typeof draft !== 'object') return null;
    try { return EF.pages.personal.restorePersonal(draft).opts; } catch (error) { return null; }
  };
  /* 个人页先保存有效草稿再发布，发布时的草稿参数即该快照所用的参数。 */
  const publishedPersonalOptions = { value: null };
  const publish = (kind, result, input) => {
    resultCenter.publish(kind, result, input);
    if (kind === 'personal') publishedPersonalOptions.value = result ? draftOptions(store.get('personal')) : null;
    if (!result) printer.clear(); if (shell) shell.updateExportState();
  };
  const savedPersonal = { key: null, snapshot: null };
  /* 本次尚未打开个人页时，用本机保存的最近有效问卷（个人页只保存有效草稿）复算同一快照。 */
  function savedPersonalSnapshot() {
    const draft = store.get('personal');
    if (!draft || typeof draft !== 'object') return null;
    const key = JSON.stringify(draft);
    if (savedPersonal.key !== key) {
      savedPersonal.key = key; savedPersonal.snapshot = null;
      try {
        const values = EF.pages.personal.restorePersonal(draft), input = EF.pages.personal.personalInput(values), result = EF.calc.personalFootprint(input, values.opts);
        result.pressure = EF.core.pressure.forPersonal(result);
        savedPersonal.snapshot = { result, input, options: values.opts, sequence: null, publishedAt: store.savedAt, source: 'saved-draft' };
      } catch (error) { savedPersonal.snapshot = null; }
    }
    return savedPersonal.snapshot ? ST.clone(savedPersonal.snapshot) : null;
  }
  const personalSnapshot = () => {
    const entry = resultCenter.get('personal');
    return entry && entry.result.period !== 'observed'
      ? { ...entry, options: ST.clone(entry.result.options || publishedPersonalOptions.value), source: 'personal-page' }
      : savedPersonalSnapshot();
  };
  const pageDeps = { saved, store, publish, prefs, savePrefs, personalSnapshot, observationEditor: EF.pages.personal.observationEditor, goTo: (tab) => { if (shell) shell.go(tab); } };
  const editionViews = (host) => {
    const detailed = document.createElement('div'), simple = document.createElement('div');
    detailed.dataset.editionView = 'detailed'; simple.dataset.editionView = 'simple';
    host.append(detailed, simple);
    return { detailed, simple };
  };
  // 隐藏视图的动画帧和防抖回调仍可能在切版后到达。
  const publishFor = (edition) => (kind, result, input) => {
    if (prefs.edition === edition && (!shell || shell.getTab() === kind)) publish(kind, result, input);
  };
  const publishDetailed = publishFor('detailed');
  const publishSimple = (tab, slot, result, input) => { if (prefs.edition === 'simple' && (!shell || shell.getTab() === tab)) publish(slot, result, input); };
  const simpleHooks = (tab, savedSection, resultKind) => ({ store, saved: saved[savedSection], onResult: (result, input) => publishSimple(tab, resultKind, result, input), notify: (message, options) => U.toast(message, options) });
  const detailedRegional = EF.pages.regional.create({ ...pageDeps, publish: publishDetailed });
  let simpleRegional = null;
  const regionalPage = {
    mount(host) {
      const views = editionViews(host);
      detailedRegional.mount(views.detailed);
      simpleRegional = EF.simpleRegionalUI.mount(views.simple, simpleHooks('regional', 'simpleRegional', 'regional'));
    },
    refresh() {
      if (prefs.edition === 'simple' && simpleRegional) simpleRegional.refresh();
      else detailedRegional.refresh();
    }
  };
  const detailedPersonal = EF.pages.personal.create(pageDeps);
  let simplePersonal = null;
  const personalPage = {
    mount(host) {
      const views = editionViews(host);
      detailedPersonal.mount(views.detailed);
      simplePersonal = EF.simplePersonalUI.mount(views.simple, simpleHooks('personal', 'simplePersonal', 'simplePersonal'));
    },
    refresh() {
      if (prefs.edition === 'simple' && simplePersonal) simplePersonal.refresh();
      else detailedPersonal.refresh();
    }
  };
  const pages = {
    personal: personalPage,
    regional: regionalPage,
    economy: EF.pages.economy.create(pageDeps),
    cases: EF.pages.cases.create(pageDeps),
    params: EF.pages.params.create(pageDeps),
    about: EF.pages.about.create(pageDeps)
  };
  const classroomViews = editionViews(document.getElementById('tab-classroom'));
  const detailedClassroom = EF.classroomUI.mount(classroomViews.detailed, { store, saved: saved.classroom, onResult: (result, input) => publishDetailed('classroom', result, input), notify: (message, options) => U.toast(message, options) });
  const simpleClassroom = EF.classroomLabUI.mount(classroomViews.simple, simpleHooks('classroom', 'classroomLab', 'classroomLab'));
  const classroom = { publish: () => prefs.edition === 'simple' ? simpleClassroom.publish() : detailedClassroom.publish() };
  function noResult(target, action) {
    U.toast(`还没有可${action}的结果。`, { kind: 'warn' });
  }
  function onExport(target) {
    if (!target.entry) { noResult(target, '导出'); return; }
    const name = exporter.downloadJson(target, APP_VERSION);
    U.toast(`已导出${target.fromActive ? '' : '最近一次'}「${KIND_LABEL[target.kind]}」结果：${name}`, { kind: 'ok' });
  }
  function onPrint(target) {
    if (!target.entry) { printer.clear(); noResult(target, '打印'); return; }
    printer.print({ ...target, appVersion: APP_VERSION });
  }
  shell = EF.appShell.create({ P, U, ST, store, resultCenter, pages: { ...pages, classroom: { mount() {} } }, classroom, prefs, savePrefs, onExport, onPrint, appVersion: APP_VERSION });
  shell.init();
  /* 顶栏不再提供导出和打印按钮；保留脚本接口，供浏览器检查核对同一结果快照的导出与打印 */
  window.EF.app = { version: APP_VERSION, store, go: shell.go, results: () => resultCenter.all(), exportResult: () => onExport(shell.getTarget()), printResult: () => onPrint(shell.getTarget()), setEdition: shell.setEdition, cycleTheme: shell.cycleTheme };
}());
