import {
  computeFocusMetrics,
  getAllCategories,
  getCategoryForDomain,
} from '../shared/categories.js';
import { extractDomain, extractTrackKey } from '../shared/constants.js';
import {
  formatClock,
  formatDateKey,
  formatDuration,
  formatPercent,
  getDomainStyle,
  getRecentDateKeys,
} from '../shared/format.js';
import { saveSettings } from '../shared/storage.js';
import {
  applyDocumentTheme,
  normalizeThemeMode,
  watchSystemTheme,
} from '../shared/theme.js';

const MORE_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>';

const PAUSE_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
const PLAY_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5 19.5 12 7 19.5V4.5Z"/></svg>';
const MOON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z"/></svg>';
const SUN_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>';

const TOTAL_TICKS = 60;

const state = {
  range: 'today',
  session: null,
  logs: {},
  settings: {},
  loadedAt: Date.now(),
  tickTimer: null,
  menuDomain: null,
  menuTabId: null,
  menuWindowId: null,
  limitDomain: null,
  categoryDomain: null,
  toastTimer: null,
  toastAction: null,
};

const els = {
  themeBtn: document.getElementById('themeBtn'),
  pauseBtn: document.getElementById('pauseBtn'),
  pauseIcon: document.getElementById('pauseIcon'),
  pauseLabel: document.getElementById('pauseLabel'),
  dashboardBtn: document.getElementById('dashboardBtn'),
  footerDashBtn: document.getElementById('footerDashBtn'),
  statusDot: document.getElementById('statusDot'),
  statusText: document.getElementById('statusText'),
  heroDomain: document.getElementById('heroDomain'),
  heroClock: document.getElementById('heroClock'),
  dialUnit: document.getElementById('dialUnit'),
  rulerTicks: document.getElementById('rulerTicks'),
  rulerNeedle: document.getElementById('rulerNeedle'),
  totalTime: document.getElementById('totalTime'),
  focusScoreVal: document.getElementById('focusScoreVal'),
  focusSegProd: document.getElementById('focusSegProd'),
  focusSegLeisure: document.getElementById('focusSegLeisure'),
  focusSegNeutral: document.getElementById('focusSegNeutral'),
  focusLegendProd: document.getElementById('focusLegendProd'),
  focusLegendLeisure: document.getElementById('focusLegendLeisure'),
  siteList: document.getElementById('siteList'),
  emptyState: document.getElementById('emptyState'),
  listMeta: document.getElementById('listMeta'),
  rangeTabs: Array.from(document.querySelectorAll('.range-tab')),
  rowMenu: document.getElementById('rowMenu'),
  menuJumpBtn: document.getElementById('menuJumpBtn'),
  menuCategoryBtn: document.getElementById('menuCategoryBtn'),
  menuLimitBtn: document.getElementById('menuLimitBtn'),
  menuExcludeBtn: document.getElementById('menuExcludeBtn'),
  categoryDialog: document.getElementById('categoryDialog'),
  categoryDialogDomain: document.getElementById('categoryDialogDomain'),
  categoryChoices: document.getElementById('categoryChoices'),
  cancelCategoryBtn: document.getElementById('cancelCategoryBtn'),
  limitDialog: document.getElementById('limitDialog'),
  limitDialogForm: document.getElementById('limitDialogForm'),
  limitDialogDomain: document.getElementById('limitDialogDomain'),
  limitInput: document.getElementById('limitInput'),
  removeLimitBtn: document.getElementById('removeLimitBtn'),
  cancelLimitBtn: document.getElementById('cancelLimitBtn'),
  presetChips: Array.from(document.querySelectorAll('.preset-chip')),
  resizeHandle: document.getElementById('resizeHandle'),
  popupToast: document.getElementById('popupToast'),
  popupToastText: document.getElementById('popupToastText'),
  popupToastAction: document.getElementById('popupToastAction'),
};

const POPUP_DEFAULT_W = 380;
const POPUP_DEFAULT_H = 540;
const POPUP_MIN_W = 340;
const POPUP_MAX_W = 680;
const POPUP_MIN_H = 440;
const POPUP_MAX_H = 590;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  buildRulerTicks();
  await restorePopupSize();
  bindEvents();
  await loadState();
  startTicker();
}

function applyPopupSize(width, height) {
  const w = Math.max(POPUP_MIN_W, Math.min(POPUP_MAX_W, Math.round(width)));
  const h = Math.max(POPUP_MIN_H, Math.min(POPUP_MAX_H, Math.round(height)));
  document.documentElement.style.setProperty('--popup-w', `${w}px`);
  document.documentElement.style.setProperty('--popup-h', `${h}px`);
  return { w, h };
}

async function restorePopupSize() {
  try {
    const { popupSize } = await chrome.storage.local.get('popupSize');
    if (popupSize?.width && popupSize?.height) {
      applyPopupSize(popupSize.width, popupSize.height);
    }
  } catch {
    // Ignore and keep default CSS size.
  }
}

function setupResizeHandle() {
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startW = POPUP_DEFAULT_W;
  let startH = POPUP_DEFAULT_H;

  els.resizeHandle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    dragging = true;
    startX = e.screenX;
    startY = e.screenY;
    startW = document.body.getBoundingClientRect().width;
    startH = document.body.getBoundingClientRect().height;
    els.resizeHandle.setPointerCapture(e.pointerId);
  });

  els.resizeHandle.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    // Popup is anchored to the top-right toolbar icon, so dragging left widens it.
    const nextW = startW + (startX - e.screenX);
    const nextH = startH + (e.screenY - startY);
    applyPopupSize(nextW, nextH);
  });

  const endDrag = async () => {
    if (!dragging) return;
    dragging = false;
    const width = Math.round(document.body.getBoundingClientRect().width);
    const height = Math.round(document.body.getBoundingClientRect().height);
    try {
      await chrome.storage.local.set({ popupSize: { width, height } });
    } catch {
      // Ignore storage error.
    }
  };

  els.resizeHandle.addEventListener('pointerup', endDrag);
  els.resizeHandle.addEventListener('pointercancel', endDrag);

  els.resizeHandle.addEventListener('dblclick', async () => {
    applyPopupSize(POPUP_DEFAULT_W, POPUP_DEFAULT_H);
    try {
      await chrome.storage.local.remove('popupSize');
    } catch {
      // Ignore storage error.
    }
    showPopupToast('Size reset');
  });
}

function buildRulerTicks() {
  const frag = document.createDocumentFragment();
  for (let i = 0; i <= TOTAL_TICKS; i += 1) {
    const tick = document.createElement('span');
    tick.className = i % 5 === 0 ? 'ruler-tick is-major' : 'ruler-tick';
    frag.appendChild(tick);
  }
  els.rulerTicks.replaceChildren(frag);
}

function bindEvents() {
  els.themeBtn.addEventListener('click', handleToggleTheme);
  els.pauseBtn.addEventListener('click', handleTogglePause);
  els.dashboardBtn.addEventListener('click', openDashboard);
  els.footerDashBtn.addEventListener('click', openDashboard);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync' && changes.settings?.newValue) {
      state.settings = changes.settings.newValue;
      applyTheme(state.settings.theme, state.settings.accent);
      renderSummaryAndList();
    }
  });

  watchSystemTheme(() => {
    if (normalizeThemeMode(state.settings?.theme) === 'system') {
      applyTheme('system', state.settings?.accent);
      renderSummaryAndList();
    }
  });

  for (const [idx, tab] of els.rangeTabs.entries()) {
    tab.addEventListener('click', () => activateRangeTab(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const dir = e.key === 'ArrowRight' ? 1 : -1;
      const nextTab = els.rangeTabs[(idx + dir + els.rangeTabs.length) % els.rangeTabs.length];
      activateRangeTab(nextTab);
      nextTab.focus();
    });
  }

  // Row quick actions menu dismissal
  document.addEventListener('click', (e) => {
    if (!els.rowMenu.hidden && !els.rowMenu.contains(e.target) && !e.target.closest('.row-more-btn')) {
      closeRowMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.rowMenu.hidden) {
      closeRowMenu();
    }
  });
  els.siteList.addEventListener('scroll', closeRowMenu, { passive: true });

  // Quick menu actions
  els.menuJumpBtn.addEventListener('click', handleJumpToTab);
  els.menuCategoryBtn.addEventListener('click', handleOpenCategoryDialog);
  els.menuLimitBtn.addEventListener('click', handleOpenLimitDialog);
  els.menuExcludeBtn.addEventListener('click', handleExcludeFromMenu);

  // Inline category picker dialog
  els.cancelCategoryBtn.addEventListener('click', () => els.categoryDialog.close());
  els.categoryDialog.addEventListener('click', (e) => {
    if (e.target === els.categoryDialog && !('closedBy' in HTMLDialogElement.prototype)) {
      els.categoryDialog.close();
    }
  });

  // Inline limit dialog
  for (const chip of els.presetChips) {
    chip.addEventListener('click', () => {
      els.limitInput.value = chip.dataset.mins;
    });
  }
  els.cancelLimitBtn.addEventListener('click', () => els.limitDialog.close());
  els.removeLimitBtn.addEventListener('click', handleRemoveLimit);
  els.limitDialogForm.addEventListener('submit', handleSaveLimit);
  els.limitDialog.addEventListener('click', (e) => {
    if (e.target === els.limitDialog && !('closedBy' in HTMLDialogElement.prototype)) {
      els.limitDialog.close();
    }
  });

  els.popupToastAction.addEventListener('click', async () => {
    const action = state.toastAction;
    state.toastAction = null;
    if (action) await action();
  });

  setupResizeHandle();
}

function activateRangeTab(tab) {
  state.range = tab.dataset.range;
  for (const other of els.rangeTabs) {
    const isActive = other === tab;
    other.classList.toggle('active', isActive);
    other.setAttribute('aria-selected', String(isActive));
    other.tabIndex = isActive ? 0 : -1;
  }
  renderSummaryAndList();
}

async function loadState() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
    if (!res?.ok) throw new Error(res?.error || 'Failed to load state');
    state.session = res.session;
    state.logs = res.logs || {};
    state.settings = res.settings || {};
    state.loadedAt = Date.now();
    renderAll();
  } catch (err) {
    console.error('Popup load error:', err);
    els.statusText.textContent = 'Offline';
    els.heroDomain.textContent = 'Reload extension';
  }
}

async function handleTogglePause() {
  try {
    const res = await chrome.runtime.sendMessage({ type: 'TOGGLE_PAUSE' });
    if (res?.ok) {
      await loadState();
    }
  } catch (err) {
    console.error('Toggle pause error:', err);
  }
}

function openDashboard() {
  chrome.runtime.openOptionsPage();
}

function startTicker() {
  if (state.tickTimer) clearInterval(state.tickTimer);
  state.tickTimer = setInterval(() => {
    renderHero();
    if (state.range === 'today' || state.range === 'week') {
      renderSummaryTotalsOnly();
    }
  }, 1000);
}

function getLiveExtraSeconds() {
  const s = state.session;
  if (!s || !s.domain || !s.startTime || s.isPaused || s.isIdle || !s.windowFocused) {
    return 0;
  }
  return Math.max(0, Math.floor((Date.now() - state.loadedAt) / 1000));
}

function applyTheme(mode, accent) {
  const effective = applyDocumentTheme(mode, accent);
  const isDark = effective === 'dark';
  els.themeBtn.innerHTML = isDark ? SUN_SVG : MOON_SVG;
  els.themeBtn.setAttribute(
    'aria-label',
    isDark ? 'Switch to light theme' : 'Switch to dark theme'
  );
  els.themeBtn.title = isDark ? 'Switch to light theme' : 'Switch to dark theme';
}

async function handleToggleTheme() {
  const currentEffective =
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const next = currentEffective === 'dark' ? 'light' : 'dark';
  applyTheme(next, state.settings?.accent);
  state.settings = await saveSettings({ theme: next });
}

function renderAll() {
  applyTheme(state.settings?.theme, state.settings?.accent);
  renderPauseButton();
  renderHero();
  renderSummaryAndList();
}

function renderPauseButton() {
  const isPaused = Boolean(state.session?.isPaused);
  els.pauseBtn.classList.toggle('is-paused', isPaused);
  els.pauseIcon.innerHTML = isPaused ? PLAY_SVG : PAUSE_SVG;
  els.pauseLabel.textContent = isPaused ? 'Resume' : 'Pause';
  els.pauseBtn.setAttribute('aria-label', isPaused ? 'Resume tracking' : 'Pause tracking');
  els.pauseBtn.setAttribute('aria-pressed', String(isPaused));
}

function renderHero() {
  const s = state.session;
  if (!s) return;

  const isTracking = Boolean(
    s.domain && s.startTime && !s.isPaused && !s.isIdle && s.windowFocused
  );
  els.statusDot.className = 'status-dot';

  if (s.isPaused) {
    els.statusDot.classList.add('is-paused');
    els.statusText.textContent = 'Paused';
  } else if (s.isIdle) {
    els.statusDot.classList.add('is-paused');
    els.statusText.textContent = 'Away';
  } else if (isTracking) {
    els.statusDot.classList.add('is-active');
    els.statusText.textContent = 'Tracking';
  } else {
    els.statusText.textContent = 'Standby';
  }

  const domain = s.domain;
  els.heroDomain.textContent =
    domain || (s.isPaused ? 'Tracking paused' : 'Browser page');

  let totalSec = 0;
  if (domain) {
    const todayKey = formatDateKey();
    const baseSec = state.logs[todayKey]?.[domain] || 0;
    totalSec = baseSec + getLiveExtraSeconds();
  }

  els.heroClock.textContent = formatClock(totalSec);
  els.dialUnit.textContent = totalSec >= 3600 ? 'HH:MM:SS' : 'MM:SS';

  const secInMinute = totalSec % 60;
  els.rulerNeedle.style.left = `${(secInMinute / 60) * 100}%`;

  const ticks = els.rulerTicks.children;
  for (let i = 0; i < ticks.length; i += 1) {
    ticks[i].classList.toggle('is-passed', totalSec > 0 && i <= secInMinute);
  }
}

function aggregateRange() {
  const totals = {};
  const todayKey = formatDateKey();

  if (state.range === 'today') {
    Object.assign(totals, state.logs[todayKey] || {});
  } else if (state.range === 'yesterday') {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    Object.assign(totals, state.logs[formatDateKey(d)] || {});
  } else {
    for (const key of getRecentDateKeys(7)) {
      const dayData = state.logs[key] || {};
      for (const [domain, sec] of Object.entries(dayData)) {
        totals[domain] = (totals[domain] || 0) + (sec || 0);
      }
    }
  }

  const extra = state.range === 'yesterday' ? 0 : getLiveExtraSeconds();
  if (extra > 0 && state.session?.domain) {
    const d = state.session.domain;
    totals[d] = (totals[d] || 0) + extra;
  }

  const entries = Object.entries(totals)
    .filter(([, sec]) => sec > 0)
    .sort((a, b) => b[1] - a[1]);

  const totalSec = entries.reduce((sum, [, sec]) => sum + sec, 0);
  return { totals, entries, totalSec };
}

function renderFocusMetrics(totals) {
  const metrics = computeFocusMetrics(
    totals,
    state.settings?.domainCategories || {},
    state.settings?.customCategories || []
  );
  els.focusScoreVal.textContent =
    metrics.focusScore === null ? '—' : `${metrics.focusScore}%`;

  const denom = metrics.totalSec || 1;
  els.focusSegProd.style.width = `${(metrics.productiveSec / denom) * 100}%`;
  els.focusSegLeisure.style.width = `${(metrics.leisureSec / denom) * 100}%`;
  els.focusSegNeutral.style.width = `${(metrics.neutralSec / denom) * 100}%`;

  els.focusLegendProd.textContent = `${formatDuration(metrics.productiveSec)} focus`;
  els.focusLegendLeisure.textContent = `${formatDuration(metrics.leisureSec)} leisure`;
}

function renderSummaryTotalsOnly() {
  const { totals, totalSec } = aggregateRange();
  els.totalTime.textContent = formatDuration(totalSec);
  renderFocusMetrics(totals);
}

function renderSummaryAndList() {
  const { totals, entries, totalSec } = aggregateRange();
  els.totalTime.textContent = formatDuration(totalSec);
  renderFocusMetrics(totals);
  els.listMeta.textContent = state.range === 'week' ? '7-day total' : `${entries.length} sites`;

  if (entries.length === 0) {
    els.siteList.replaceChildren();
    els.emptyState.hidden = false;
    return;
  }

  els.emptyState.hidden = true;
  const maxSec = entries[0][1] || 1;
  const limits = state.settings?.siteLimitsMin || {};
  const fragment = document.createDocumentFragment();

  for (const [domain, seconds] of entries.slice(0, 25)) {
    const row = document.createElement('div');
    row.className = 'site-row';
    row.setAttribute('role', 'listitem');

    const style = getDomainStyle(domain);
    const monogram = document.createElement('div');
    monogram.className = 'monogram';
    monogram.textContent = style.initial;
    monogram.style.background = style.bg;
    monogram.style.color = style.fg;
    monogram.setAttribute('aria-hidden', 'true');

    const info = document.createElement('div');
    info.className = 'site-info';

    const nameRow = document.createElement('div');
    nameRow.className = 'site-name-row';

    const cat = getCategoryForDomain(
      domain,
      state.settings?.domainCategories || {},
      state.settings?.customCategories || []
    );
    const isDark = document.documentElement.dataset.theme === 'dark';
    const catDot = document.createElement('span');
    catDot.className = 'cat-dot';
    catDot.style.background = isDark ? cat.darkColor : cat.color;
    catDot.title = cat.label;

    const nameEl = document.createElement('span');
    nameEl.className = 'site-name';
    nameEl.textContent = domain;
    nameEl.title = `${domain} · ${cat.label}`;
    nameRow.append(nameEl, catDot);

    if ((state.settings?.excludedDomains || []).includes(domain)) {
      const excTag = document.createElement('span');
      excTag.className = 'limit-tag is-muted';
      excTag.textContent = 'Excluded';
      nameRow.appendChild(excTag);
    }

    let barStateClass = '';
    const limitMin = Number(limits[domain] || 0);
    if (state.range === 'today' && limitMin > 0) {
      const ratio = seconds / (limitMin * 60);
      if (ratio >= 1) {
        barStateClass = 'is-over';
        const tag = document.createElement('span');
        tag.className = 'limit-tag is-over';
        tag.textContent = 'LIMIT';
        nameRow.appendChild(tag);
      } else if (ratio >= 0.8) {
        barStateClass = 'is-warn';
        const tag = document.createElement('span');
        tag.className = 'limit-tag';
        tag.textContent = `${Math.round(ratio * 100)}%`;
        nameRow.appendChild(tag);
      }
    }

    const barTrack = document.createElement('div');
    barTrack.className = 'bar-track';
    const barFill = document.createElement('div');
    barFill.className = `bar-fill ${barStateClass}`.trim();
    barFill.style.width = `${Math.max(4, Math.round((seconds / maxSec) * 100))}%`;
    barTrack.appendChild(barFill);

    info.append(nameRow, barTrack);

    const metaCol = document.createElement('div');
    metaCol.className = 'site-meta-col';
    const timeEl = document.createElement('span');
    timeEl.className = 'site-time';
    timeEl.textContent = formatDuration(seconds);
    const pctEl = document.createElement('span');
    pctEl.className = 'site-pct';
    pctEl.textContent = formatPercent(seconds, totalSec);
    metaCol.append(timeEl, pctEl);

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'row-more-btn';
    moreBtn.setAttribute('aria-label', `Actions for ${domain}`);
    moreBtn.setAttribute('aria-haspopup', 'menu');
    moreBtn.innerHTML = MORE_SVG;
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const rect = moreBtn.getBoundingClientRect();
      openRowMenu(domain, rect.right, rect.bottom + 4);
    });

    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openRowMenu(domain, e.clientX, e.clientY);
    });

    row.append(monogram, info, metaCol, moreBtn);
    fragment.appendChild(row);
  }

  els.siteList.replaceChildren(fragment);
}

async function openRowMenu(domain, x, y) {
  state.menuDomain = domain;
  state.menuTabId = null;
  state.menuWindowId = null;

  // Check if a tab for this domain is already open (including pending/discarded tabs).
  try {
    const tabs = await chrome.tabs.query({});
    const match = tabs.find((t) => {
      if (!t.id) return false;
      const url = t.url || t.pendingUrl;
      return (
        extractTrackKey(url, state.settings) === domain ||
        extractDomain(url) === domain
      );
    });
    if (match) {
      state.menuTabId = match.id;
      state.menuWindowId = match.windowId;
      els.menuJumpBtn.textContent = 'Jump to open tab';
    } else {
      els.menuJumpBtn.textContent = 'Open site';
    }
  } catch {
    els.menuJumpBtn.textContent = 'Open site';
  }

  const currentCat = getCategoryForDomain(
    domain,
    state.settings?.domainCategories || {},
    state.settings?.customCategories || []
  );
  els.menuCategoryBtn.textContent = `Category (${currentCat.label})…`;

  const currentLimit = Number(state.settings?.siteLimitsMin?.[domain] || 0);
  els.menuLimitBtn.textContent =
    currentLimit > 0 ? `Edit limit (${currentLimit}m)…` : 'Set daily limit…';

  const isExcluded = (state.settings?.excludedDomains || []).includes(domain);
  els.menuExcludeBtn.textContent = isExcluded ? 'Undo exclude' : 'Exclude site';
  els.menuExcludeBtn.classList.toggle('is-danger', !isExcluded);

  els.rowMenu.hidden = false;
  const menuW = els.rowMenu.offsetWidth || 180;
  const menuH = els.rowMenu.offsetHeight || 120;
  const left = Math.min(Math.max(8, x - menuW + 20), window.innerWidth - menuW - 8);
  const top = Math.min(Math.max(8, y), window.innerHeight - menuH - 8);
  els.rowMenu.style.left = `${left}px`;
  els.rowMenu.style.top = `${top}px`;
}

function closeRowMenu() {
  els.rowMenu.hidden = true;
}

async function handleJumpToTab() {
  const domain = state.menuDomain;
  const tabId = state.menuTabId;
  const windowId = state.menuWindowId;
  closeRowMenu();
  if (!domain) return;

  try {
    // Delegate to service worker so popup closing can't interrupt the switch.
    await chrome.runtime.sendMessage({
      type: 'JUMP_TO_TAB',
      tabId,
      windowId,
      domain,
    });
    window.close();
  } catch (err) {
    console.error('Jump to tab error:', err);
  }
}

function handleOpenCategoryDialog() {
  const domain = state.menuDomain;
  closeRowMenu();
  if (!domain) return;

  state.categoryDomain = domain;
  const customCats = state.settings?.customCategories || [];
  const current = getCategoryForDomain(
    domain,
    state.settings?.domainCategories || {},
    customCats
  );
  const isDark = document.documentElement.dataset.theme === 'dark';
  els.categoryDialogDomain.textContent = domain;

  const frag = document.createDocumentFragment();
  for (const cat of getAllCategories(customCats)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-choice${cat.id === current.id ? ' active' : ''}`;
    const dot = document.createElement('span');
    dot.className = 'cat-dot';
    dot.style.background = isDark ? cat.darkColor : cat.color;
    const label = document.createElement('span');
    label.textContent = cat.label;
    btn.append(dot, label);
    btn.addEventListener('click', async () => {
      const nextMap = { ...(state.settings?.domainCategories || {}), [domain]: cat.id };
      state.settings = await saveSettings({ domainCategories: nextMap });
      els.categoryDialog.close();
      renderSummaryAndList();
      showPopupToast(`${domain} → ${cat.label}`);
    });
    frag.appendChild(btn);
  }
  els.categoryChoices.replaceChildren(frag);
  els.categoryDialog.showModal();
}

function handleOpenLimitDialog() {
  const domain = state.menuDomain;
  closeRowMenu();
  if (!domain) return;

  state.limitDomain = domain;
  const currentCat = getCategoryForDomain(
    domain,
    state.settings?.domainCategories || {},
    state.settings?.customCategories || []
  );
  els.menuCategoryBtn.textContent = `Category (${currentCat.label})…`;

  const currentLimit = Number(state.settings?.siteLimitsMin?.[domain] || 0);
  els.limitDialogDomain.textContent = domain;
  els.limitInput.value = String(currentLimit > 0 ? currentLimit : 30);
  els.removeLimitBtn.hidden = currentLimit <= 0;
  els.limitDialog.showModal();
}

async function handleSaveLimit(e) {
  e.preventDefault();
  const domain = state.limitDomain;
  const minutes = Math.max(1, Math.min(1440, Math.round(Number(els.limitInput.value))));
  if (!domain || !minutes) return;

  const nextLimits = { ...(state.settings?.siteLimitsMin || {}), [domain]: minutes };
  state.settings = await saveSettings({ siteLimitsMin: nextLimits });
  els.limitDialog.close();
  renderSummaryAndList();
  showPopupToast(`Limit set: ${minutes}m/day`);
}

async function handleRemoveLimit() {
  const domain = state.limitDomain;
  if (!domain) return;

  const nextLimits = { ...(state.settings?.siteLimitsMin || {}) };
  delete nextLimits[domain];
  state.settings = await saveSettings({ siteLimitsMin: nextLimits });
  els.limitDialog.close();
  renderSummaryAndList();
  showPopupToast('Limit removed');
}

async function handleExcludeFromMenu() {
  const domain = state.menuDomain;
  closeRowMenu();
  if (!domain) return;

  const current = state.settings?.excludedDomains || [];
  if (current.includes(domain)) {
    const next = current.filter((d) => d !== domain);
    state.settings = await saveSettings({ excludedDomains: next });
    await loadState();
    showPopupToast(`Restored ${domain}`);
    return;
  }
  state.settings = await saveSettings({ excludedDomains: [...current, domain] });
  await loadState();
  showPopupToast(`Excluded ${domain}`, {
    actionLabel: 'Undo',
    durationMs: 5000,
    onAction: async () => {
      const latest = state.settings?.excludedDomains || [];
      const next = latest.filter((d) => d !== domain);
      state.settings = await saveSettings({ excludedDomains: next });
      await loadState();
      showPopupToast(`Restored ${domain}`);
    },
  });
}

function showPopupToast(message, options = {}) {
  const { actionLabel = null, onAction = null, durationMs = 2200 } = options;
  els.popupToastText.textContent = message;
  state.toastAction = onAction;
  if (actionLabel && onAction) {
    els.popupToastAction.textContent = actionLabel;
    els.popupToastAction.hidden = false;
  } else {
    els.popupToastAction.hidden = true;
  }
  els.popupToast.hidden = false;
  if (state.toastTimer) clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    els.popupToast.hidden = true;
    state.toastAction = null;
  }, durationMs);
}
