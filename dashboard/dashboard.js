import {
  CATEGORY_SWATCHES,
  computeFocusMetrics,
  getAllCategories,
  getCategoryForDomain,
  getCategoryMap,
  slugifyCategoryId,
} from '../shared/categories.js';
import { normalizeDomain, normalizePathRule } from '../shared/constants.js';
import {
  formatDateKey,
  formatDisplayDate,
  formatDuration,
  formatMinutesDecimal,
  formatPercent,
  formatShortDay,
  getDomainStyle,
  getRecentDateKeys,
} from '../shared/format.js';
import { getDailyLogs, getSettings, saveSettings } from '../shared/storage.js';
import {
  ACCENT_PRESETS,
  applyDocumentTheme,
  normalizeAccent,
  normalizeThemeMode,
  watchSystemTheme,
} from '../shared/theme.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const state = {
  logs: {},
  settings: {},
  selectedDayKey: null,
  selectedCategoryId: null,
  selectedSwatchIdx: 0,
  searchQuery: '',
  sortBy: 'time-desc',
  toastTimer: null,
};

const els = {
  navTabs: Array.from(document.querySelectorAll('.nav-tab')),
  tabOverview: document.getElementById('tab-overview'),
  tabSettings: document.getElementById('tab-settings'),
  kpiToday: document.getElementById('kpiToday'),
  kpiTodayMeta: document.getElementById('kpiTodayMeta'),
  kpiWeek: document.getElementById('kpiWeek'),
  kpiWeekMeta: document.getElementById('kpiWeekMeta'),
  kpiAvg: document.getElementById('kpiAvg'),
  kpiTopSite: document.getElementById('kpiTopSite'),
  kpiTopTime: document.getElementById('kpiTopTime'),
  chartTooltip: document.getElementById('chartTooltip'),
  chartContainer: document.getElementById('chartContainer'),
  dashFocusTag: document.getElementById('dashFocusTag'),
  dashSegProd: document.getElementById('dashSegProd'),
  dashSegLeisure: document.getElementById('dashSegLeisure'),
  dashSegNeutral: document.getElementById('dashSegNeutral'),
  dashFocusProd: document.getElementById('dashFocusProd'),
  dashFocusLeisure: document.getElementById('dashFocusLeisure'),
  dashFocusNeutral: document.getElementById('dashFocusNeutral'),
  dashCategoryChips: document.getElementById('dashCategoryChips'),
  tableTitle: document.getElementById('tableTitle'),
  clearDayFilterBtn: document.getElementById('clearDayFilterBtn'),
  clearCatFilterBtn: document.getElementById('clearCatFilterBtn'),
  searchInput: document.getElementById('searchInput'),
  sortSelect: document.getElementById('sortSelect'),
  sitesTableBody: document.getElementById('sitesTableBody'),
  tableEmpty: document.getElementById('tableEmpty'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  themeOpts: Array.from(document.querySelectorAll('.theme-opt')),
  accentPicker: document.getElementById('accentPicker'),
  idleTimeoutSelect: document.getElementById('idleTimeoutSelect'),
  badgeModeSelect: document.getElementById('badgeModeSelect'),
  rollupToggle: document.getElementById('rollupToggle'),
  pathRuleForm: document.getElementById('pathRuleForm'),
  pathRuleInput: document.getElementById('pathRuleInput'),
  pathRulesList: document.getElementById('pathRulesList'),
  catRuleForm: document.getElementById('catRuleForm'),
  catRuleDomainInput: document.getElementById('catRuleDomainInput'),
  catRuleSelect: document.getElementById('catRuleSelect'),
  catRulesList: document.getElementById('catRulesList'),
  customCatForm: document.getElementById('customCatForm'),
  customCatNameInput: document.getElementById('customCatNameInput'),
  customCatKindSelect: document.getElementById('customCatKindSelect'),
  customCatSwatches: document.getElementById('customCatSwatches'),
  customCatsList: document.getElementById('customCatsList'),
  limitForm: document.getElementById('limitForm'),
  limitDomainInput: document.getElementById('limitDomainInput'),
  limitMinutesInput: document.getElementById('limitMinutesInput'),
  limitsList: document.getElementById('limitsList'),
  excludeForm: document.getElementById('excludeForm'),
  excludeDomainInput: document.getElementById('excludeDomainInput'),
  excludedList: document.getElementById('excludedList'),
  openClearDialogBtn: document.getElementById('openClearDialogBtn'),
  clearDialog: document.getElementById('clearDialog'),
  confirmClearBtn: document.getElementById('confirmClearBtn'),
  toast: document.getElementById('toast'),
};

document.addEventListener('DOMContentLoaded', init);

async function init() {
  bindEvents();
  await loadData();
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes.dailyLogs) {
      state.logs = changes.dailyLogs.newValue || {};
      renderOverview();
    }
    if (areaName === 'sync' && changes.settings) {
      state.settings = changes.settings.newValue || {};
      renderSettings();
      renderFocusPanel();
    }
  });

  watchSystemTheme(() => {
    if (normalizeThemeMode(state.settings.theme) === 'system') {
      applyTheme('system', state.settings.accent);
      renderFocusPanel();
      renderSettings();
    }
  });
}

function bindEvents() {
  for (const [idx, tab] of els.navTabs.entries()) {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const next = els.navTabs[(idx + dir + els.navTabs.length) % els.navTabs.length];
      switchTab(next.dataset.tab);
      next.focus();
    });
  }

  els.clearDayFilterBtn.addEventListener('click', () => {
    state.selectedDayKey = null;
    renderOverview();
  });

  els.clearCatFilterBtn.addEventListener('click', () => {
    state.selectedCategoryId = null;
    renderOverview();
  });

  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderTable();
  });

  els.sortSelect.addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderTable();
  });

  els.exportCsvBtn.addEventListener('click', exportCsv);
  els.exportJsonBtn.addEventListener('click', exportJson);
  els.themeToggleBtn.addEventListener('click', async () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    await setTheme(next);
  });

  for (const [idx, btn] of els.themeOpts.entries()) {
    btn.addEventListener('click', async () => {
      await setTheme(btn.dataset.themeValue);
    });
    btn.addEventListener('keydown', async (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const next = els.themeOpts[(idx + dir + els.themeOpts.length) % els.themeOpts.length];
      await setTheme(next.dataset.themeValue);
      next.focus();
    });
  }

  els.idleTimeoutSelect.addEventListener('change', async (e) => {
    state.settings = await saveSettings({ idleTimeoutSec: Number(e.target.value) });
    showToast('Idle timeout updated');
  });

  els.badgeModeSelect.addEventListener('change', async (e) => {
    state.settings = await saveSettings({ badgeMode: e.target.value });
    showToast('Toolbar badge updated');
  });

  els.rollupToggle.addEventListener('change', async (e) => {
    state.settings = await saveSettings({ rollupSubdomains: e.target.checked });
    showToast(e.target.checked ? 'Subdomain rollup enabled' : 'Subdomain rollup off');
  });

  els.pathRuleForm.addEventListener('submit', handleAddPathRule);
  els.customCatForm.addEventListener('submit', handleAddCustomCategory);
  els.catRuleForm.addEventListener('submit', handleAddCatRule);
  els.limitForm.addEventListener('submit', handleAddLimit);
  els.excludeForm.addEventListener('submit', handleAddExcluded);

  els.openClearDialogBtn.addEventListener('click', () => {
    els.clearDialog.showModal();
  });

  // Fallback light-dismiss on backdrop click for browsers without closedby="any"
  els.clearDialog.addEventListener('click', (e) => {
    if (e.target === els.clearDialog && !('closedBy' in HTMLDialogElement.prototype)) {
      els.clearDialog.close('cancel');
    }
  });

  els.clearDialog.addEventListener('close', async () => {
    if (els.clearDialog.returnValue === 'confirm') {
      const res = await chrome.runtime.sendMessage({ type: 'CLEAR_DATA' });
      if (res?.ok) {
        state.logs = {};
        state.selectedDayKey = null;
        renderOverview();
        showToast('History cleared');
      }
    }
  });
}

function switchTab(tabName) {
  for (const tab of els.navTabs) {
    const active = tab.dataset.tab === tabName;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  }
  els.tabOverview.hidden = tabName !== 'overview';
  els.tabSettings.hidden = tabName !== 'settings';
}

async function loadData() {
  try {
    await chrome.runtime.sendMessage({ type: 'GET_STATE' });
  } catch {
    // Fallback to reading storage directly if SW message fails.
  }
  const [logs, settings] = await Promise.all([getDailyLogs(), getSettings()]);
  state.logs = logs;
  state.settings = settings;
  renderOverview();
  renderSettings();
}

function renderOverview() {
  renderKpis();
  renderChart();
  renderFocusPanel();
  renderTable();
}

function getActiveTotals() {
  if (state.selectedDayKey) {
    return {
      sourceTotals: { ...(state.logs[state.selectedDayKey] || {}) },
      divisorDays: 1,
    };
  }
  const { perDay, combined } = getWeekTotals();
  return {
    sourceTotals: combined,
    divisorDays: Math.max(1, perDay.filter((d) => d.total > 0).length),
  };
}

function renderFocusPanel() {
  const { sourceTotals } = getActiveTotals();
  const customCats = state.settings?.customCategories || [];
  const allCats = getAllCategories(customCats);
  const metrics = computeFocusMetrics(
    sourceTotals,
    state.settings?.domainCategories || {},
    customCats
  );
  const isDark = document.documentElement.dataset.theme === 'dark';

  els.dashFocusTag.textContent =
    metrics.focusScore === null ? 'Focus —' : `Focus ${metrics.focusScore}%`;

  const denom = metrics.totalSec || 1;
  els.dashSegProd.style.width = `${(metrics.productiveSec / denom) * 100}%`;
  els.dashSegLeisure.style.width = `${(metrics.leisureSec / denom) * 100}%`;
  els.dashSegNeutral.style.width = `${(metrics.neutralSec / denom) * 100}%`;

  els.dashFocusProd.textContent = `${formatDuration(metrics.productiveSec)} productive`;
  els.dashFocusLeisure.textContent = `${formatDuration(metrics.leisureSec)} leisure`;
  els.dashFocusNeutral.textContent = `${formatDuration(metrics.neutralSec)} other`;

  const frag = document.createDocumentFragment();
  for (const cat of allCats) {
    const sec = metrics.byCategory[cat.id] || 0;
    if (sec <= 0 && state.selectedCategoryId !== cat.id) continue;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-chip-btn${state.selectedCategoryId === cat.id ? ' active' : ''}`;
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = isDark ? cat.darkColor : cat.color;
    const text = document.createElement('span');
    text.textContent = `${cat.label} · ${formatDuration(sec)}`;
    btn.append(dot, text);
    btn.addEventListener('click', () => {
      state.selectedCategoryId = state.selectedCategoryId === cat.id ? null : cat.id;
      renderFocusPanel();
      renderTable();
    });
    frag.appendChild(btn);
  }
  els.dashCategoryChips.replaceChildren(frag);
}

function getWeekTotals() {
  const keys = getRecentDateKeys(7);
  const perDay = keys.map((key) => {
    const dayLogs = state.logs[key] || {};
    const total = Object.values(dayLogs).reduce((sum, v) => sum + (v || 0), 0);
    return { key, total, dayLogs };
  });

  const combined = {};
  for (const day of perDay) {
    for (const [domain, sec] of Object.entries(day.dayLogs)) {
      combined[domain] = (combined[domain] || 0) + (sec || 0);
    }
  }
  return { keys, perDay, combined };
}

function renderKpis() {
  const todayKey = formatDateKey();
  const todayLogs = state.logs[todayKey] || {};
  const todayTotal = Object.values(todayLogs).reduce((s, v) => s + (v || 0), 0);
  const todaySites = Object.values(todayLogs).filter((v) => v > 0).length;

  els.kpiToday.textContent = formatDuration(todayTotal);
  els.kpiTodayMeta.textContent = `${todaySites} ${todaySites === 1 ? 'site' : 'sites'}`;

  const { perDay, combined } = getWeekTotals();
  const weekTotal = perDay.reduce((s, d) => s + d.total, 0);
  const activeDays = perDay.filter((d) => d.total > 0).length;
  const avgSec = activeDays > 0 ? Math.round(weekTotal / activeDays) : 0;

  els.kpiWeek.textContent = formatDuration(weekTotal);
  els.kpiWeekMeta.textContent = `${activeDays} active ${activeDays === 1 ? 'day' : 'days'}`;
  els.kpiAvg.textContent = formatDuration(avgSec);

  const topEntry = Object.entries(combined).sort((a, b) => b[1] - a[1])[0];
  if (topEntry && topEntry[1] > 0) {
    els.kpiTopSite.textContent = topEntry[0];
    els.kpiTopSite.title = topEntry[0];
    els.kpiTopTime.textContent = formatDuration(topEntry[1]);
  } else {
    els.kpiTopSite.textContent = '—';
    els.kpiTopTime.textContent = 'No data yet';
  }
}

function renderChart() {
  const { perDay } = getWeekTotals();
  const maxVal = Math.max(...perDay.map((d) => d.total), 60);

  const width = 700;
  const height = 210;
  const padTop = 26;
  const padBottom = 42;
  const chartH = height - padTop - padBottom;
  const colW = width / perDay.length;
  const barW = Math.min(48, colW * 0.56);

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'chart-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Bar chart of daily browsing time over the last 7 days');

  // Subtle horizontal grid lines
  for (let i = 0; i <= 2; i += 1) {
    const y = padTop + (chartH / 2) * i;
    const line = document.createElementNS(SVG_NS, 'line');
    line.setAttribute('x1', '0');
    line.setAttribute('x2', String(width));
    line.setAttribute('y1', String(y));
    line.setAttribute('y2', String(y));
    line.setAttribute('class', 'chart-grid-line');
    svg.appendChild(line);
  }

  for (let i = 0; i < perDay.length; i += 1) {
    const day = perDay[i];
    const cx = colW * i + colW / 2;
    const barH = day.total > 0 ? Math.max(6, Math.round((day.total / maxVal) * chartH)) : 3;
    const y = padTop + chartH - barH;

    const g = document.createElementNS(SVG_NS, 'g');
    g.setAttribute('class', 'chart-bar-group');
    g.setAttribute('tabindex', '0');
    g.setAttribute('role', 'button');
    g.setAttribute('aria-label', `${formatDisplayDate(day.key)}: ${formatDuration(day.total)}`);

    if (state.selectedDayKey) {
      g.classList.add(state.selectedDayKey === day.key ? 'is-selected' : 'is-dimmed');
    }

    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('x', String(cx - barW / 2));
    rect.setAttribute('y', String(y));
    rect.setAttribute('width', String(barW));
    rect.setAttribute('height', String(barH));
    rect.setAttribute('rx', '6');
    rect.setAttribute('class', 'chart-bar');

    const valText = document.createElementNS(SVG_NS, 'text');
    valText.setAttribute('x', String(cx));
    valText.setAttribute('y', String(y - 8));
    valText.setAttribute('class', 'chart-val-label');
    valText.textContent = day.total > 0 ? formatDuration(day.total) : '0';

    const dayText = document.createElementNS(SVG_NS, 'text');
    dayText.setAttribute('x', String(cx));
    dayText.setAttribute('y', String(height - 20));
    dayText.setAttribute('class', 'chart-day-label');
    dayText.textContent = formatShortDay(day.key);

    const dateText = document.createElementNS(SVG_NS, 'text');
    dateText.setAttribute('x', String(cx));
    dateText.setAttribute('y', String(height - 6));
    dateText.setAttribute('class', 'chart-date-label');
    dateText.textContent = formatDisplayDate(day.key);

    const toggleDay = () => {
      state.selectedDayKey = state.selectedDayKey === day.key ? null : day.key;
      renderOverview();
    };

    g.addEventListener('click', toggleDay);
    g.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleDay();
      }
    });

    g.append(rect, valText, dayText, dateText);
    svg.appendChild(g);
  }

  els.chartContainer.replaceChildren(svg);
  els.chartTooltip.textContent = state.selectedDayKey
    ? formatDisplayDate(state.selectedDayKey)
    : 'All 7 days';
}

function renderTable() {
  const isFilteredDay = Boolean(state.selectedDayKey);
  const isFilteredCat = Boolean(state.selectedCategoryId);
  els.clearDayFilterBtn.hidden = !isFilteredDay;
  els.clearCatFilterBtn.hidden = !isFilteredCat;
  els.tableTitle.textContent = isFilteredDay
    ? `Sites on ${formatDisplayDate(state.selectedDayKey)}`
    : 'Sites breakdown (7 days)';

  const { sourceTotals, divisorDays } = getActiveTotals();
  const customCats = state.settings?.customCategories || [];
  const allCats = getAllCategories(customCats);
  const catMap = getCategoryMap(customCats);
  const customMap = state.settings?.domainCategories || {};

  const grandTotal = Object.values(sourceTotals).reduce((s, v) => s + (v || 0), 0);
  let rows = Object.entries(sourceTotals).filter(([domain, sec]) => {
    if (sec <= 0) return false;
    if (state.searchQuery && !domain.toLowerCase().includes(state.searchQuery)) return false;
    if (
      state.selectedCategoryId &&
      getCategoryForDomain(domain, customMap, customCats).id !== state.selectedCategoryId
    ) {
      return false;
    }
    return true;
  });

  if (state.sortBy === 'time-desc') rows.sort((a, b) => b[1] - a[1]);
  else if (state.sortBy === 'time-asc') rows.sort((a, b) => a[1] - b[1]);
  else rows.sort((a, b) => a[0].localeCompare(b[0]));

  if (rows.length === 0) {
    els.sitesTableBody.replaceChildren();
    els.tableEmpty.hidden = false;
    return;
  }

  els.tableEmpty.hidden = true;
  const maxSec = Math.max(...rows.map((r) => r[1]), 1);
  const fragment = document.createDocumentFragment();

  for (const [domain, sec] of rows) {
    const tr = document.createElement('tr');

    const tdDomain = document.createElement('td');
    const domainCell = document.createElement('div');
    domainCell.className = 'domain-cell';
    const style = getDomainStyle(domain);
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.textContent = style.initial;
    avatar.style.background = style.bg;
    avatar.style.color = style.fg;
    const text = document.createElement('span');
    text.className = 'domain-text';
    text.textContent = domain;
    domainCell.append(avatar, text);
    tdDomain.appendChild(domainCell);

    const tdCat = document.createElement('td');
    tdCat.className = 'col-cat';
    const catSelect = document.createElement('select');
    catSelect.className = 'table-cat-select';
    catSelect.setAttribute('aria-label', `Category for ${domain}`);
    const currentCat = getCategoryForDomain(domain, customMap, customCats);
    for (const cat of allCats) {
      const opt = document.createElement('option');
      opt.value = cat.id;
      opt.textContent = cat.label;
      if (cat.id === currentCat.id) opt.selected = true;
      catSelect.appendChild(opt);
    }
    catSelect.addEventListener('change', async (e) => {
      const nextMap = {
        ...(state.settings.domainCategories || {}),
        [domain]: e.target.value,
      };
      state.settings = await saveSettings({ domainCategories: nextMap });
      renderFocusPanel();
      renderTable();
      renderSettings();
      showToast(`${domain} → ${catMap[e.target.value]?.label || e.target.value}`);
    });
    tdCat.appendChild(catSelect);

    const tdShare = document.createElement('td');
    tdShare.className = 'col-bar';
    const shareWrap = document.createElement('div');
    shareWrap.className = 'share-wrap';
    const track = document.createElement('div');
    track.className = 'bar-track';
    const fill = document.createElement('div');
    fill.className = 'bar-fill';
    fill.style.width = `${Math.max(4, Math.round((sec / maxSec) * 100))}%`;
    track.appendChild(fill);
    const pct = document.createElement('span');
    pct.className = 'share-pct';
    pct.textContent = formatPercent(sec, grandTotal);
    shareWrap.append(track, pct);
    tdShare.appendChild(shareWrap);

    const tdTotal = document.createElement('td');
    tdTotal.className = 'col-num';
    tdTotal.textContent = formatDuration(sec);

    const tdAvg = document.createElement('td');
    tdAvg.className = 'col-num';
    tdAvg.textContent = formatDuration(Math.round(sec / divisorDays));

    const tdAct = document.createElement('td');
    tdAct.className = 'col-actions';
    const excBtn = document.createElement('button');
    excBtn.type = 'button';
    excBtn.className = 'row-action-btn';
    excBtn.textContent = 'Exclude';
    excBtn.addEventListener('click', () => quickExcludeDomain(domain));
    tdAct.appendChild(excBtn);

    tr.append(tdDomain, tdCat, tdShare, tdTotal, tdAvg, tdAct);
    fragment.appendChild(tr);
  }

  els.sitesTableBody.replaceChildren(fragment);
}

function applyTheme(mode, accent) {
  const safeMode = normalizeThemeMode(mode);
  const safeAccent = normalizeAccent(accent);
  const effective = applyDocumentTheme(safeMode, safeAccent);
  const isDark = effective === 'dark';
  els.themeToggleBtn.textContent = isDark ? 'Light' : 'Dark';
  els.themeToggleBtn.setAttribute(
    'aria-label',
    isDark ? 'Switch to light theme' : 'Switch to dark theme'
  );
  for (const btn of els.themeOpts) {
    const active = btn.dataset.themeValue === safeMode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
    btn.tabIndex = active ? 0 : -1;
  }
}

async function setTheme(mode) {
  const safeMode = normalizeThemeMode(mode);
  applyTheme(safeMode, state.settings.accent);
  state.settings = await saveSettings({ theme: safeMode });
  renderFocusPanel();
  renderSettings();
  showToast(`Theme set to ${safeMode}`);
}

async function setAccent(accent) {
  const safeAccent = normalizeAccent(accent);
  applyTheme(state.settings.theme, safeAccent);
  state.settings = await saveSettings({ accent: safeAccent });
  renderSettings();
  const label = ACCENT_PRESETS.find((a) => a.id === safeAccent)?.label || safeAccent;
  showToast(`Accent set to ${label}`);
}

function renderSettings() {
  applyTheme(state.settings.theme, state.settings.accent);

  const isDarkNow = document.documentElement.dataset.theme === 'dark';
  const safeAccent = normalizeAccent(state.settings.accent);
  const accentFrag = document.createDocumentFragment();
  for (const preset of ACCENT_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `swatch-btn${preset.id === safeAccent ? ' active' : ''}`;
    btn.style.background = isDarkNow ? preset.dark : preset.light;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(preset.id === safeAccent));
    btn.setAttribute('aria-label', preset.label);
    btn.title = preset.label;
    btn.addEventListener('click', () => setAccent(preset.id));
    accentFrag.appendChild(btn);
  }
  els.accentPicker.replaceChildren(accentFrag);
  els.idleTimeoutSelect.value = String(state.settings.idleTimeoutSec || 60);
  els.badgeModeSelect.value = state.settings.badgeMode || 'site';
  els.rollupToggle.checked = Boolean(state.settings.rollupSubdomains);

  // Render tracked URL path rules
  const paths = [...(state.settings.trackedPaths || [])].sort();
  if (paths.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'form-hint';
    empty.textContent = 'No custom URL paths yet.';
    els.pathRulesList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const rule of paths) {
      const chip = document.createElement('span');
      chip.className = 'domain-chip';
      const text = document.createElement('span');
      text.textContent = rule;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'chip-remove';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Remove path rule ${rule}`);
      rm.addEventListener('click', async () => {
        const next = (state.settings.trackedPaths || []).filter((p) => p !== rule);
        state.settings = await saveSettings({ trackedPaths: next });
        renderSettings();
        showToast(`Removed ${rule}`);
      });
      chip.append(text, rm);
      frag.appendChild(chip);
    }
    els.pathRulesList.replaceChildren(frag);
  }

  const customCats = state.settings.customCategories || [];
  const allCats = getAllCategories(customCats);
  const catMap = getCategoryMap(customCats);
  const isDark = document.documentElement.dataset.theme === 'dark';

  // Render color swatches for creating custom categories
  const swatchFrag = document.createDocumentFragment();
  for (let i = 0; i < CATEGORY_SWATCHES.length; i += 1) {
    const sw = CATEGORY_SWATCHES[i];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `swatch-btn${state.selectedSwatchIdx === i ? ' active' : ''}`;
    btn.style.background = isDark ? sw.darkColor : sw.color;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(state.selectedSwatchIdx === i));
    btn.setAttribute('aria-label', sw.name);
    btn.title = sw.name;
    btn.addEventListener('click', () => {
      state.selectedSwatchIdx = i;
      renderSettings();
    });
    swatchFrag.appendChild(btn);
  }
  els.customCatSwatches.replaceChildren(swatchFrag);

  // Render custom categories list
  if (customCats.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'form-hint';
    empty.textContent = 'No custom categories yet.';
    els.customCatsList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const cat of customCats) {
      const chip = document.createElement('span');
      chip.className = 'domain-chip';
      const dot = document.createElement('span');
      dot.className = 'cat-dot';
      dot.style.background = isDark ? cat.darkColor : cat.color;
      const label = document.createElement('span');
      label.textContent = cat.label;
      const kind = document.createElement('span');
      kind.className = 'cat-kind-tag';
      kind.textContent = cat.kind;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'chip-remove';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Delete category ${cat.label}`);
      rm.addEventListener('click', async () => {
        const nextCustom = customCats.filter((c) => c.id !== cat.id);
        const nextMap = { ...(state.settings.domainCategories || {}) };
        for (const [d, cid] of Object.entries(nextMap)) {
          if (cid === cat.id) delete nextMap[d];
        }
        if (state.selectedCategoryId === cat.id) {
          state.selectedCategoryId = null;
        }
        state.settings = await saveSettings({
          customCategories: nextCustom,
          domainCategories: nextMap,
        });
        renderFocusPanel();
        renderTable();
        renderSettings();
        showToast(`Deleted category ${cat.label}`);
      });
      chip.append(dot, label, kind, rm);
      frag.appendChild(chip);
    }
    els.customCatsList.replaceChildren(frag);
  }

  // Always rebuild category rule dropdown so new custom categories appear immediately
  const prevRuleVal = els.catRuleSelect.value;
  els.catRuleSelect.replaceChildren();
  for (const cat of allCats) {
    const opt = document.createElement('option');
    opt.value = cat.id;
    opt.textContent = cat.label;
    if (cat.id === prevRuleVal) opt.selected = true;
    els.catRuleSelect.appendChild(opt);
  }

  // Render custom category rules
  const rules = Object.entries(state.settings.domainCategories || {}).sort((a, b) =>
    a[0].localeCompare(b[0])
  );
  if (rules.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'form-hint';
    empty.textContent = 'Using built-in defaults. Add a rule above to override any domain.';
    els.catRulesList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const [domain, catId] of rules) {
      const cat = catMap[catId] || catMap.other;
      const item = document.createElement('div');
      item.className = 'limit-item';

      const info = document.createElement('div');
      info.className = 'limit-item-info';
      const name = document.createElement('span');
      name.textContent = domain;
      const val = document.createElement('span');
      val.className = 'limit-item-val';
      val.textContent = cat.label;
      info.append(name, val);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'row-action-btn';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', async () => {
        const nextMap = { ...(state.settings.domainCategories || {}) };
        delete nextMap[domain];
        state.settings = await saveSettings({ domainCategories: nextMap });
        renderFocusPanel();
        renderTable();
        renderSettings();
        showToast(`Reset category for ${domain}`);
      });

      item.append(info, rmBtn);
      frag.appendChild(item);
    }
    els.catRulesList.replaceChildren(frag);
  }

  // Render daily limits
  const limits = Object.entries(state.settings.siteLimitsMin || {}).sort((a, b) =>
    a[0].localeCompare(b[0])
  );
  if (limits.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'form-hint';
    empty.textContent = 'No daily limits configured yet.';
    els.limitsList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const [domain, minutes] of limits) {
      const item = document.createElement('div');
      item.className = 'limit-item';

      const info = document.createElement('div');
      info.className = 'limit-item-info';
      const name = document.createElement('span');
      name.textContent = domain;
      const val = document.createElement('span');
      val.className = 'limit-item-val';
      val.textContent = `${minutes} min/day`;
      info.append(name, val);

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'row-action-btn';
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', async () => {
        const nextLimits = { ...(state.settings.siteLimitsMin || {}) };
        delete nextLimits[domain];
        state.settings = await saveSettings({ siteLimitsMin: nextLimits });
        renderSettings();
        showToast(`Removed limit for ${domain}`);
      });

      item.append(info, rmBtn);
      frag.appendChild(item);
    }
    els.limitsList.replaceChildren(frag);
  }

  // Render excluded domains
  const excluded = [...(state.settings.excludedDomains || [])].sort();
  if (excluded.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'form-hint';
    empty.textContent = 'No excluded domains.';
    els.excludedList.replaceChildren(empty);
  } else {
    const frag = document.createDocumentFragment();
    for (const domain of excluded) {
      const chip = document.createElement('span');
      chip.className = 'domain-chip';
      const text = document.createElement('span');
      text.textContent = domain;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'chip-remove';
      rm.textContent = '×';
      rm.setAttribute('aria-label', `Remove ${domain} from excluded list`);
      rm.addEventListener('click', async () => {
        const next = (state.settings.excludedDomains || []).filter((d) => d !== domain);
        state.settings = await saveSettings({ excludedDomains: next });
        renderSettings();
        showToast(`Removed ${domain}`);
      });
      chip.append(text, rm);
      frag.appendChild(chip);
    }
    els.excludedList.replaceChildren(frag);
  }
}

async function handleAddPathRule(e) {
  e.preventDefault();
  const rule = normalizePathRule(els.pathRuleInput.value);
  if (!rule) {
    showToast('Include both domain and path (e.g. youtube.com/shorts)');
    return;
  }
  const current = state.settings.trackedPaths || [];
  if (current.includes(rule)) {
    showToast(`${rule} is already tracked`);
    return;
  }
  state.settings = await saveSettings({ trackedPaths: [...current, rule] });
  els.pathRuleInput.value = '';
  renderSettings();
  showToast(`Tracking path: ${rule}`);
}

async function handleAddCustomCategory(e) {
  e.preventDefault();
  const label = els.customCatNameInput.value.trim();
  const id = slugifyCategoryId(label);
  const kind = els.customCatKindSelect.value || 'neutral';
  if (!label || !id) return;

  const existing = getAllCategories(state.settings.customCategories || []);
  if (existing.some((c) => c.id === id || c.label.toLowerCase() === label.toLowerCase())) {
    showToast(`Category "${label}" already exists`);
    return;
  }

  const swatch = CATEGORY_SWATCHES[state.selectedSwatchIdx] || CATEGORY_SWATCHES[0];
  const newCat = {
    id,
    label,
    kind,
    color: swatch.color,
    darkColor: swatch.darkColor,
  };
  const next = [...(state.settings.customCategories || []), newCat];
  state.settings = await saveSettings({ customCategories: next });
  els.customCatNameInput.value = '';
  renderFocusPanel();
  renderTable();
  renderSettings();
  showToast(`Created category: ${label}`);
}

async function handleAddCatRule(e) {
  e.preventDefault();
  const domain = normalizeDomain(els.catRuleDomainInput.value);
  const catId = els.catRuleSelect.value;
  const catMap = getCategoryMap(state.settings.customCategories || []);
  if (!domain || !catMap[catId]) return;

  const nextMap = { ...(state.settings.domainCategories || {}), [domain]: catId };
  state.settings = await saveSettings({ domainCategories: nextMap });
  els.catRuleDomainInput.value = '';
  renderFocusPanel();
  renderTable();
  renderSettings();
  showToast(`Rule saved: ${domain} → ${catMap[catId].label}`);
}

async function handleAddLimit(e) {
  e.preventDefault();
  const domain = normalizeDomain(els.limitDomainInput.value);
  const minutes = Math.max(1, Math.min(1440, Math.round(Number(els.limitMinutesInput.value))));
  if (!domain || !minutes) return;

  const nextLimits = { ...(state.settings.siteLimitsMin || {}), [domain]: minutes };
  state.settings = await saveSettings({ siteLimitsMin: nextLimits });
  els.limitDomainInput.value = '';
  renderSettings();
  showToast(`Limit set: ${domain} (${minutes}m/day)`);
}

async function handleAddExcluded(e) {
  e.preventDefault();
  const domain = normalizeDomain(els.excludeDomainInput.value);
  if (!domain) return;
  await quickExcludeDomain(domain);
  els.excludeDomainInput.value = '';
}

async function quickExcludeDomain(domain) {
  const current = state.settings.excludedDomains || [];
  if (current.includes(domain)) {
    showToast(`${domain} is already excluded`);
    return;
  }
  state.settings = await saveSettings({ excludedDomains: [...current, domain] });
  renderSettings();
  showToast(`Excluded ${domain}`);
}

function exportCsv() {
  const lines = ['date,domain,seconds,minutes'];
  const sortedDates = Object.keys(state.logs).sort();
  for (const dateKey of sortedDates) {
    const entries = Object.entries(state.logs[dateKey] || {}).sort((a, b) => b[1] - a[1]);
    for (const [domain, seconds] of entries) {
      const safeDomain = `"${domain.replace(/"/g, '""')}"`;
      lines.push(`${dateKey},${safeDomain},${seconds},${formatMinutesDecimal(seconds)}`);
    }
  }
  downloadFile(`epoch-export-${formatDateKey()}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
  showToast('Exported CSV');
}

function exportJson() {
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      dailyLogs: state.logs,
      settings: state.settings,
    },
    null,
    2
  );
  downloadFile(`epoch-export-${formatDateKey()}.json`, payload, 'application/json');
  showToast('Exported JSON');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2400);
}
