/* 应用外壳：路由、偏好、主题、详细版 / 简略版切换和页面生命周期，不含页面公式。 */
(function (root) {
  'use strict';
  function create(deps) {
    const { P, U, store, resultCenter, pages, classroom, prefs, savePrefs, appVersion } = deps;
    const { el, icon } = U, html = document.documentElement;
    // 简略版显示“课堂”、“个人”、“区域”和“经济”；详细版将个人显示为个人研究版，并显示研究工具。
    const TABS = [['classroom', '课堂', 'school', false], ['personal', '个人', 'user', false], ['regional', '区域', 'map', false], ['economy', '经济', 'compass', false], ['cases', '算例复现', 'book', true], ['params', '参数库', 'database', true], ['about', '说明', 'info', true]].map(([id, label, ic, detailed]) => ({ id, label, icon: ic, detailed }));
    const TAB_IDS = TABS.map((tab) => tab.id), TAB_KIND = { classroom: 'classroom', personal: 'personal', regional: 'regional', cases: 'case' };
    const EDITIONS = [['detailed', '详细版'], ['simple', '简略版']];
    const THEMES = [['auto', '跟随系统', 'auto'], ['light', '浅色', 'sun'], ['dark', '深色', 'moon']];
    const state = { tab: null, rendered: { classroom: true } }, tabButtons = {}, tb = {};
    let saveStatus = { kind: 'idle', savedAt: null, persistent: true };
    const tabFromHash = () => { const match = /^#\/([a-z]+)$/.exec(window.location.hash || ''); return match && TAB_IDS.includes(match[1]) ? match[1] : null; };
    const isDetailed = (id) => TABS.some((tab) => tab.id === id && tab.detailed);
    const visibleTabs = () => TABS.filter((tab) => prefs.edition === 'detailed' || !tab.detailed);
    const exportTarget = () => {
      const kind = state.tab === 'personal' && prefs.edition === 'simple' ? 'simplePersonal' : state.tab === 'classroom' && prefs.edition === 'simple' ? 'classroomLab' : TAB_KIND[state.tab];
      if (kind) return { kind, entry: resultCenter.get(kind), fromActive: true };
      return resultCenter.target(null);
    };
    const updateHeaderHeight = () => { const header = document.getElementById('app-header'); if (header) html.style.setProperty('--header-h', header.offsetHeight + 'px'); };
    const themeIndex = () => Math.max(0, THEMES.findIndex((item) => item[0] === prefs.theme));
    /** 主题只改根节点属性和按钮文案，不重新挂载页面，问卷进度与滑杆状态保持不变 */
    function applyTheme() {
      const [id, label, ic] = THEMES[themeIndex()], next = THEMES[(themeIndex() + 1) % THEMES.length][1];
      html.setAttribute('data-theme', id);
      if (!tb.theme) return;
      const old = tb.theme.querySelector('.icon');
      if (old) tb.theme.replaceChild(icon(ic), old);
      tb.theme.querySelector('.btn-text').textContent = label;
      tb.theme.setAttribute('title', `主题：${label}（点击切换为${next}）`);
      tb.theme.setAttribute('aria-label', `主题：${label}，点击切换为${next}`);
    }
    function cycleTheme() {
      prefs.theme = THEMES[(themeIndex() + 1) % THEMES.length][0];
      applyTheme(); savePrefs();
      U.toast('主题：' + THEMES[themeIndex()][1], { id: 'theme' });
    }
    function applyEdition() {
      html.setAttribute('data-edition', prefs.edition);
      document.querySelectorAll('[data-edition-view]').forEach((node) => { node.hidden = node.dataset.editionView !== prefs.edition; });
      if (tabButtons.personal) tabButtons.personal.querySelector('span:last-child').textContent = prefs.edition === 'detailed' ? '个人研究版' : '个人';
      TABS.forEach((tab) => { if (tabButtons[tab.id]) tabButtons[tab.id].hidden = tab.detailed && prefs.edition !== 'detailed'; });
      if (tb.edition) tb.edition.setValue(prefs.edition);
    }
    /** 切到简略版时若正停在详细版页面，回到“个人” */
    function setEdition(edition) {
      if (!EDITIONS.some((item) => item[0] === edition) || prefs.edition === edition) return;
      prefs.edition = edition; applyEdition(); savePrefs(); updateHeaderHeight();
      if (edition === 'simple' && isDetailed(state.tab)) go('classroom');
      else if (state.tab) activate(state.tab);
    }
    function activate(tab) {
      if (!TAB_IDS.includes(tab)) tab = 'classroom';
      // 直接打开详细版页面的链接时自动切到详细版，六个 hash 路由都保持可用
      if (isDetailed(tab) && prefs.edition !== 'detailed') { prefs.edition = 'detailed'; applyEdition(); updateHeaderHeight(); }
      const changed = state.tab !== tab; state.tab = tab;
      TABS.forEach((item) => { const on = item.id === tab; tabButtons[item.id].setAttribute('aria-selected', on ? 'true' : 'false'); tabButtons[item.id].tabIndex = on ? 0 : -1; document.getElementById('tab-' + item.id).hidden = !on; });
      if (!state.rendered[tab]) { state.rendered[tab] = true; pages[tab].mount(document.getElementById('tab-' + tab)); }
      document.querySelectorAll('[data-edition-view]').forEach((node) => { node.hidden = node.dataset.editionView !== prefs.edition; });
      if (tab === 'classroom' && classroom) classroom.publish();
      else if (pages[tab] && pages[tab].refresh) pages[tab].refresh();
      if (prefs.tab !== tab) prefs.tab = tab;
      savePrefs();
      if (changed && window.scrollY > 0) window.scrollTo(0, 0);
    }
    const go = (tab) => { if (tabFromHash() !== tab) window.location.hash = '#/' + tab; else activate(tab); };
    function init() {
      document.getElementById('brand-mark').appendChild(icon('leaf')); document.getElementById('app-version').textContent = appVersion;
      const nav = document.getElementById('app-nav'), bar = document.getElementById('toolbar');
      TABS.forEach((tab) => { tabButtons[tab.id] = nav.appendChild(el('button', { type: 'button', class: 'nav-tab', role: 'tab', id: 'tab-btn-' + tab.id, 'aria-controls': 'tab-' + tab.id, 'aria-selected': 'false', tabindex: '-1', 'data-tab': tab.id, onclick: () => go(tab.id), onkeydown: (event) => { const list = visibleTabs(), index = list.findIndex((item) => item.id === tab.id), next = event.key === 'ArrowRight' ? (index + 1) % list.length : event.key === 'ArrowLeft' ? (index - 1 + list.length) % list.length : event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : null; if (next !== null) { event.preventDefault(); go(list[next].id); tabButtons[list[next].id].focus(); } } }, [icon(tab.icon), el('span', { text: tab.label })])); });
      const FONT_PRESETS = [50, 75, 100, 150, 200], FONT_DEF = 100;
      const snapFont = (v) => { const n = Number(v); return Number.isFinite(n) ? FONT_PRESETS.reduce((best, p) => (Math.abs(p - n) < Math.abs(best - n) ? p : best)) : FONT_DEF; };
      const fontSelect = el('select', { id: 'font-scale-select', class: 'input select font-scale-select' }, FONT_PRESETS.map((p) => el('option', { value: String(p), text: p + '%' })));
      const applyFontScale = (v, persist) => {
        const pct = snapFont(v);
        html.style.setProperty('--font-scale', (pct / 100).toFixed(2));
        fontSelect.value = String(pct);
        prefs.fontScale = pct;
        if (persist) savePrefs();
        updateHeaderHeight();
      };
      fontSelect.addEventListener('change', () => applyFontScale(fontSelect.value, true));
      const fontCtrl = el('div', { class: 'font-scale-ctrl', 'data-role': 'font-scale' }, [
        el('label', { class: 'font-scale-lbl', for: 'font-scale-select', text: '字号' }),
        fontSelect
      ]);
      tb.theme = U.button({ icon: 'auto', text: '跟随系统', kind: 'ghost', class: 'theme-toggle', attrs: { id: 'btn-theme', 'data-role': 'theme' }, onClick: cycleTheme });
      tb.edition = U.segmented({ label: '界面模式', value: prefs.edition, options: EDITIONS, onChange: setEdition });
      tb.edition.node.classList.add('edition-switch'); tb.edition.node.setAttribute('data-role', 'edition');
      bar.append(fontCtrl, tb.theme, tb.edition.node); applyTheme(); applyEdition(); applyFontScale(prefs.fontScale, false);
      const skip = document.querySelector('.skip-link'); if (skip) skip.addEventListener('click', (event) => { event.preventDefault(); document.getElementById('main').focus(); });
      window.addEventListener('hashchange', () => { const tab = tabFromHash(); if (tab) activate(tab); });
      const saved = prefs.tab && !(isDetailed(prefs.tab) && prefs.edition !== 'detailed') ? prefs.tab : 'classroom';
      const initial = tabFromHash() || saved;
      if (!tabFromHash()) try { window.history.replaceState(null, '', '#/' + initial); } catch {}
      activate(initial); updateHeaderHeight(); window.addEventListener('resize', U.debounce(updateHeaderHeight, 100));
      const flushSave = () => { if (store.pending()) store.flush(); };
      window.addEventListener('pagehide', flushSave); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
      store.notices.forEach((notice) => U.toast(notice, { kind: 'warn', timeout: 8000 }));
    }
    return { init, go, activate, setEdition, cycleTheme, updateExportState() {}, setSaveStatus(status) { saveStatus = status; }, getSaveStatus: () => ({ ...saveStatus }), getTarget: exportTarget, getTab: () => state.tab };
  }
  root.EF = root.EF || {}; root.EF.appShell = { create };
}(typeof window !== 'undefined' ? window : this));
