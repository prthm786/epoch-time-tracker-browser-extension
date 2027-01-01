import {
  ALARM_NAMES,
  DEFAULT_SETTINGS,
  extractTrackKey,
  isDomainExcluded,
} from '../shared/constants.js';
import { formatBadge, formatDateKey } from '../shared/format.js';
import {
  addDurationToLogs,
  getActiveSession,
  getDailyLogs,
  getDismissedLimits,
  getNotifiedLimits,
  getSettings,
  getSnoozedLimits,
  setActiveSession,
  setDailyLogs,
  setDismissedLimits,
  setNotifiedLimits,
  setSnoozedLimits,
} from '../shared/storage.js';
import { ACCENT_PRESETS, normalizeAccent } from '../shared/theme.js';

const ACCENT_BADGE_COLORS = Object.fromEntries(
  ACCENT_PRESETS.map((p) => [p.id, p.light])
);

async function updateToolbarIcon(accent) {
  const safeAccent = normalizeAccent(accent);
  try {
    await chrome.action.setIcon({
      path: {
        16: `icons/icon-${safeAccent}-16.png`,
        48: `icons/icon-${safeAccent}-48.png`,
        128: `icons/icon-${safeAccent}-128.png`,
      },
    });
  } catch (err) {
    console.error('setIcon error:', err);
  }
}

// Register all listeners synchronously at the top level (MV3 requirement).
chrome.runtime.onInstalled.addListener(handleInstalled);
chrome.runtime.onStartup.addListener(handleStartup);
chrome.tabs.onActivated.addListener(handleTabActivated);
chrome.tabs.onUpdated.addListener(handleTabUpdated);
chrome.windows.onFocusChanged.addListener(handleWindowFocusChanged);
chrome.idle.onStateChanged.addListener(handleIdleStateChanged);
chrome.alarms.onAlarm.addListener(handleAlarm);
chrome.commands.onCommand.addListener(handleCommand);
chrome.runtime.onMessage.addListener(handleMessage);
chrome.storage.onChanged.addListener(handleStorageChanged);

async function ensureAlarmAndIdle() {
  try {
    const settings = await getSettings();
    chrome.idle.setDetectionInterval(Math.max(15, settings.idleTimeoutSec || 60));
    const existing = await chrome.alarms.get(ALARM_NAMES.FLUSH_TICK);
    if (!existing) {
      chrome.alarms.create(ALARM_NAMES.FLUSH_TICK, { periodInMinutes: 1 });
    }
  } catch (err) {
    console.error('Failed to configure alarms/idle:', err);
  }
}

async function handleInstalled(details) {
  try {
    if (details.reason === 'install') {
      const current = await getSettings();
      await chrome.storage.sync.set({
        settings: { ...DEFAULT_SETTINGS, ...current },
      });
    }
    await ensureAlarmAndIdle();
    const settings = await getSettings();
    await updateToolbarIcon(settings.accent);
    await syncWithActiveTab();
  } catch (err) {
    console.error('onInstalled error:', err);
  }
}

async function handleStartup() {
  try {
    await ensureAlarmAndIdle();
    const settings = await getSettings();
    await updateToolbarIcon(settings.accent);
    await syncWithActiveTab();
  } catch (err) {
    console.error('onStartup error:', err);
  }
}

async function handleTabActivated() {
  try {
    const domain = await getFocusedTabDomain({ requireFocused: false });
    await flushAndSwitchToDomain(domain, { windowFocused: true });
  } catch (err) {
    console.error('onActivated error:', err);
  }
}

async function handleTabUpdated(tabId, changeInfo, tab) {
  if (!changeInfo.url || !tab?.active) return;
  try {
    const focused = await chrome.windows.getLastFocused({
      populate: false,
      windowTypes: ['normal'],
    });
    if (focused?.id !== tab.windowId) return;
    const settings = await getSettings();
    await flushAndSwitchToDomain(extractTrackKey(changeInfo.url, settings), {
      windowFocused: true,
    });
  } catch (err) {
    console.error('onUpdated error:', err);
  }
}

async function handleWindowFocusChanged(windowId) {
  try {
    const session = await getActiveSession();
    const now = Date.now();
    await flushSession(session, now);

    if (windowId === chrome.windows.WINDOW_ID_NONE) {
      await setActiveSession({
        ...session,
        domain: null,
        startTime: null,
        windowFocused: false,
      });
      await updateBadge(null);
      return;
    }

    // Ignore non-normal windows (e.g., DevTools popup window) so normal tab
    // tracking keeps working cleanly.
    let win;
    try {
      win = await chrome.windows.get(windowId, { populate: true });
    } catch {
      return;
    }
    if (win.type !== 'normal') return;

    const activeTab = (win.tabs || []).find((t) => t.active);
    const settings = await getSettings();
    const domain = extractTrackKey(activeTab?.url, settings);
    const trackable = Boolean(
      domain && !isDomainExcluded(domain, settings.excludedDomains)
    );
    const shouldStart = trackable && !session.isPaused && !session.isIdle;

    await setActiveSession({
      ...session,
      domain: trackable ? domain : null,
      startTime: shouldStart ? now : null,
      windowFocused: true,
    });
    await updateBadge(trackable ? domain : null, session.isIdle, session.isPaused);
  } catch (err) {
    console.error('onFocusChanged error:', err);
  }
}

async function handleIdleStateChanged(state) {
  try {
    const session = await getActiveSession();
    const now = Date.now();
    const isIdle = state === 'idle' || state === 'locked';

    if (isIdle) {
      await flushSession(session, now);
      await setActiveSession({
        ...session,
        startTime: null,
        isIdle: true,
      });
      await updateBadge(session.domain, true, session.isPaused);
    } else {
      // chrome.idle is system-wide, so only resume if a Chrome window is
      // actually focused right now.
      const domain = await getFocusedTabDomain({ requireFocused: true });
      const isFocused = await isAnyNormalWindowFocused();
      const settings = await getSettings();
      const trackable = Boolean(
        isFocused && domain && !isDomainExcluded(domain, settings.excludedDomains)
      );
      const shouldStart = trackable && !session.isPaused;

      await setActiveSession({
        ...session,
        domain: trackable ? domain : null,
        startTime: shouldStart ? now : null,
        windowFocused: isFocused,
        isIdle: false,
      });
      await updateBadge(trackable ? domain : null, false, session.isPaused);
    }
  } catch (err) {
    console.error('onIdleStateChanged error:', err);
  }
}

async function handleAlarm(alarm) {
  if (alarm.name !== ALARM_NAMES.FLUSH_TICK) return;
  try {
    await flushNowAndRefresh({ checkFocus: true });
  } catch (err) {
    console.error('onAlarm error:', err);
  }
}

function handleStorageChanged(changes, areaName) {
  if (areaName !== 'sync' || !changes.settings) return;
  const next = changes.settings.newValue;
  if (next?.idleTimeoutSec) {
    chrome.idle.setDetectionInterval(Math.max(15, next.idleTimeoutSec));
  }
  updateToolbarIcon(next?.accent).catch((err) =>
    console.error('Icon update error:', err)
  );
  syncWithActiveTab({ requireFocused: true }).catch((err) =>
    console.error('Settings resync error:', err)
  );
}

async function handleCommand(command) {
  if (command !== 'toggle-pause') return;
  try {
    const updated = await togglePauseState();
    const title = updated.isPaused ? 'Tracking paused' : 'Tracking resumed';
    const message = updated.isPaused
      ? 'Epoch paused. Press Alt+Shift+P to resume.'
      : updated.domain
        ? `Now tracking ${updated.domain}.`
        : 'Epoch resumed.';
    try {
      await chrome.notifications.create('epoch_pause_toggle', {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
        title,
        message,
        priority: 0,
      });
    } catch (err) {
      console.error('Shortcut notification error:', err);
    }
  } catch (err) {
    console.error('onCommand error:', err);
  }
}

async function togglePauseState() {
  const session = await getActiveSession();
  const now = Date.now();
  await flushSession(session, now);
  const nextPaused = !session.isPaused;
  const domain = await getFocusedTabDomain({ requireFocused: false });
  const settings = await getSettings();
  const trackable = Boolean(
    domain && !isDomainExcluded(domain, settings.excludedDomains)
  );
  const shouldStart = !nextPaused && !session.isIdle && trackable;

  const updated = {
    ...session,
    domain: trackable ? domain : null,
    isPaused: nextPaused,
    windowFocused: true,
    startTime: shouldStart ? now : null,
  };
  await setActiveSession(updated);
  await updateBadge(updated.domain, updated.isIdle, updated.isPaused);
  return updated;
}

function handleMessage(message, _sender, sendResponse) {
  (async () => {
    try {
      switch (message?.type) {
        case 'GET_STATE': {
          await flushNowAndRefresh();
          let session = await getActiveSession();
          // Self-heal when popup opens on a normal website if windowFocused or
          // domain fell out of sync (e.g. after install/reload on chrome://).
          if (!session.isPaused && !session.isIdle && (!session.domain || !session.startTime)) {
            await syncWithActiveTab();
            session = await getActiveSession();
          }
          const [logs, settings] = await Promise.all([
            getDailyLogs(),
            getSettings(),
          ]);
          sendResponse({ ok: true, session, logs, settings });
          return;
        }
        case 'TOGGLE_PAUSE': {
          const updated = await togglePauseState();
          sendResponse({ ok: true, session: updated });
          return;
        }
        case 'SNOOZE_LIMIT': {
          const domain = message.domain;
          const minutes = Math.max(1, Number(message.minutes) || 5);
          if (!domain) {
            sendResponse({ ok: false, error: 'Missing domain' });
            return;
          }
          const todayKey = formatDateKey();
          const [snoozed, notified] = await Promise.all([
            getSnoozedLimits(),
            getNotifiedLimits(),
          ]);
          const until = Date.now() + minutes * 60 * 1000;
          await setSnoozedLimits({
            [todayKey]: { ...(snoozed[todayKey] || {}), [domain]: until },
          });
          // Allow reminding again once snooze expires.
          const remaining = (notified[todayKey] || []).filter((d) => d !== domain);
          await setNotifiedLimits({ [todayKey]: remaining });
          sendResponse({ ok: true, snoozedUntil: until });
          return;
        }
        case 'DISMISS_LIMIT': {
          const domain = message.domain;
          if (!domain) {
            sendResponse({ ok: false, error: 'Missing domain' });
            return;
          }
          const todayKey = formatDateKey();
          const dismissed = await getDismissedLimits();
          const list = new Set(dismissed[todayKey] || []);
          list.add(domain);
          await setDismissedLimits({ [todayKey]: Array.from(list) });
          sendResponse({ ok: true });
          return;
        }
        case 'JUMP_TO_TAB': {
          const { tabId, windowId, domain } = message;
          if (tabId) {
            await chrome.tabs.update(tabId, { active: true });
            if (windowId) {
              await chrome.windows.update(windowId, { focused: true });
            }
          } else if (domain) {
            await chrome.tabs.create({ url: `https://${domain}` });
          }
          sendResponse({ ok: true });
          return;
        }
        case 'CLEAR_DATA': {
          await Promise.all([
            setDailyLogs({}),
            setNotifiedLimits({}),
            setSnoozedLimits({}),
            setDismissedLimits({}),
          ]);
          const session = await getActiveSession();
          if (session.startTime) {
            await setActiveSession({ ...session, startTime: Date.now() });
          }
          await updateBadge(session.domain, session.isIdle, session.isPaused);
          sendResponse({ ok: true });
          return;
        }
        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      console.error('Message handler error:', err);
      sendResponse({ ok: false, error: err?.message || String(err) });
    }
  })();
  return true;
}

async function isAnyNormalWindowFocused() {
  try {
    const win = await chrome.windows.getLastFocused({
      populate: false,
      windowTypes: ['normal'],
    });
    return Boolean(win && win.focused);
  } catch {
    return false;
  }
}

async function getFocusedTabDomain({ requireFocused = false } = {}) {
  try {
    const [focusedWindow, settings] = await Promise.all([
      chrome.windows.getLastFocused({
        populate: true,
        windowTypes: ['normal'],
      }),
      getSettings(),
    ]);
    if (!focusedWindow) return null;
    if (requireFocused && !focusedWindow.focused) return null;
    const activeTab = (focusedWindow.tabs || []).find((t) => t.active);
    if (!activeTab?.url) return null;
    return extractTrackKey(activeTab.url, settings);
  } catch {
    return null;
  }
}

async function syncWithActiveTab({ requireFocused = false } = {}) {
  const settings = await getSettings();
  const session = await getActiveSession();
  const isFocused = requireFocused ? await isAnyNormalWindowFocused() : true;
  const domain = isFocused
    ? await getFocusedTabDomain({ requireFocused })
    : null;
  const trackable = Boolean(
    isFocused && domain && !isDomainExcluded(domain, settings.excludedDomains)
  );
  const now = Date.now();

  if (session.startTime && session.domain) {
    await flushSession(session, now);
  }

  const shouldStart = trackable && !session.isPaused && !session.isIdle;
  await setActiveSession({
    ...session,
    domain: trackable ? domain : null,
    windowFocused: isFocused,
    startTime: shouldStart ? now : null,
  });
  await updateBadge(trackable ? domain : null, session.isIdle, session.isPaused);
}

async function flushAndSwitchToDomain(newDomain, options = {}) {
  const [session, settings] = await Promise.all([getActiveSession(), getSettings()]);
  const now = Date.now();
  await flushSession(session, now);

  const windowFocused =
    typeof options.windowFocused === 'boolean'
      ? options.windowFocused
      : session.windowFocused;
  const trackable = Boolean(
    newDomain && !isDomainExcluded(newDomain, settings.excludedDomains)
  );
  const shouldStart = trackable && !session.isPaused && !session.isIdle && windowFocused;

  await setActiveSession({
    ...session,
    domain: trackable ? newDomain : null,
    windowFocused,
    startTime: shouldStart ? now : null,
  });
  await updateBadge(trackable ? newDomain : null, session.isIdle, session.isPaused);
}

async function flushSession(session, nowMs) {
  if (!session?.domain || !session?.startTime || nowMs <= session.startTime) return;
  await addDurationToLogs(session.domain, session.startTime, nowMs);
  await checkSiteLimit(session.domain);
}

async function flushNowAndRefresh({ checkFocus = false } = {}) {
  const session = await getActiveSession();
  const now = Date.now();

  if (checkFocus) {
    const isFocused = await isAnyNormalWindowFocused();
    if (!isFocused) {
      // Window is in the background: stop counting and clear active session.
      await setActiveSession({
        ...session,
        domain: null,
        startTime: null,
        windowFocused: false,
      });
      await updateBadge(null, session.isIdle, session.isPaused);
      return;
    }
  }

  if (session.domain && session.startTime && !session.isPaused && !session.isIdle) {
    await addDurationToLogs(session.domain, session.startTime, now);
    await setActiveSession({ ...session, startTime: now });
    await checkSiteLimit(session.domain);
  }
  await updateBadge(session.domain, session.isIdle, session.isPaused);
}

async function updateBadge(domain, isIdle = false, isPaused = false) {
  const settings = await getSettings();
  if (settings.badgeMode === 'off') {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }

  if (isPaused) {
    await chrome.action.setBadgeText({ text: 'II' });
    await chrome.action.setBadgeBackgroundColor({ color: '#C26D1F' });
    return;
  }

  if (isIdle) {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }

  const todayKey = formatDateKey();
  const logs = await getDailyLogs();
  const todayLogs = logs[todayKey] || {};

  let seconds = 0;
  if (settings.badgeMode === 'total') {
    seconds = Object.values(todayLogs).reduce((sum, val) => sum + (val || 0), 0);
  } else if (domain) {
    seconds = todayLogs[domain] || 0;
  } else {
    await chrome.action.setBadgeText({ text: '' });
    return;
  }

  await chrome.action.setBadgeText({ text: formatBadge(seconds) });
  const badgeColor =
    ACCENT_BADGE_COLORS[normalizeAccent(settings.accent)] || '#1B5E4E';
  await chrome.action.setBadgeBackgroundColor({ color: badgeColor });
}

async function checkSiteLimit(domain) {
  if (!domain) return;
  const settings = await getSettings();
  const limitMin = Number(settings.siteLimitsMin?.[domain] || 0);
  if (limitMin <= 0) return;

  const todayKey = formatDateKey();
  const [logs, notified, snoozed, dismissed] = await Promise.all([
    getDailyLogs(),
    getNotifiedLimits(),
    getSnoozedLimits(),
    getDismissedLimits(),
  ]);
  const secondsToday = logs[todayKey]?.[domain] || 0;
  if (secondsToday < limitMin * 60) return;

  // Respect today's dismissal or active snooze window.
  if (dismissed[todayKey]?.includes(domain)) return;
  const snoozedUntil = Number(snoozed[todayKey]?.[domain] || 0);
  if (snoozedUntil > Date.now()) return;

  const usedMin = Math.floor(secondsToday / 60);
  await injectLimitBanner(domain, limitMin, usedMin, settings.theme || 'light');

  if (notified[todayKey]?.includes(domain)) return;

  const nextNotified = {
    [todayKey]: [...(notified[todayKey] || []), domain],
  };
  await setNotifiedLimits(nextNotified);

  try {
    await chrome.notifications.create(`limit_${domain}_${todayKey}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
      title: 'Daily limit reached',
      message: `You've spent ${usedMin}m on ${domain} today (limit: ${limitMin}m).`,
      priority: 1,
    });
  } catch (err) {
    console.error('Notification error:', err);
  }
}

async function injectLimitBanner(domain, limitMin, usedMin, theme) {
  try {
    const [win, settings] = await Promise.all([
      chrome.windows.getLastFocused({
        populate: true,
        windowTypes: ['normal'],
      }),
      getSettings(),
    ]);
    const tab = (win?.tabs || []).find((t) => t.active && t.id && t.url);
    if (!tab || extractTrackKey(tab.url, settings) !== domain) return;

    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: renderEpochLimitBanner,
      args: [{ domain, limitMin, usedMin, theme }],
    });
  } catch (err) {
    console.error('Limit banner injection error:', err);
  }
}

/**
 * Self-contained function injected only when a site exceeds its daily limit.
 * Renders inside a closed Shadow DOM so host CSS never interferes.
 */
function renderEpochLimitBanner({ domain, limitMin, usedMin, theme }) {
  const HOST_ID = 'epoch-limit-banner-host';
  if (document.getElementById(HOST_ID)) return;

  const isDark = theme === 'dark';
  const palette = isDark
    ? {
        bg: '#201d1a',
        border: '#3a332b',
        text: '#f1ebe1',
        muted: '#b8ad9f',
        accent: '#63b59e',
        accentText: '#161412',
        signal: '#e29648',
        signalSoft: 'rgba(226, 150, 72, 0.16)',
        hover: 'rgba(242, 236, 225, 0.08)',
      }
    : {
        bg: '#faf8f4',
        border: '#ddd5c8',
        text: '#1f1b16',
        muted: '#585046',
        accent: '#1b5e4e',
        accentText: '#faf8f4',
        signal: '#b8621b',
        signalSoft: 'rgba(184, 98, 27, 0.14)',
        hover: 'rgba(31, 27, 22, 0.06)',
      };

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;';

  const shadow = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
    .banner {
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 420px;
      padding: 12px 14px;
      border-radius: 14px;
      background: ${palette.bg};
      border: 1px solid ${palette.border};
      color: ${palette.text};
      font-family: "Google Sans Text", "Segoe UI", Roboto, system-ui, sans-serif;
      font-size: 13px;
      line-height: 1.35;
      box-shadow: 0 10px 30px rgba(0, 0, 0, ${isDark ? '0.45' : '0.14'});
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: ${palette.signal};
      box-shadow: 0 0 0 4px ${palette.signalSoft};
      flex-shrink: 0;
    }
    .copy {
      display: flex;
      flex-direction: column;
      gap: 1px;
      min-width: 0;
      flex: 1;
    }
    .title {
      font-weight: 600;
      color: ${palette.text};
    }
    .sub {
      font-size: 12px;
      color: ${palette.muted};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }
    button {
      height: 30px;
      padding: 0 12px;
      border-radius: 9999px;
      font-family: inherit;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .snooze {
      background: ${palette.accent};
      color: ${palette.accentText};
    }
    .dismiss {
      background: transparent;
      border-color: ${palette.border};
      color: ${palette.muted};
    }
    .dismiss:hover {
      background: ${palette.hover};
      color: ${palette.text};
    }
    .close {
      width: 26px;
      height: 26px;
      padding: 0;
      background: transparent;
      color: ${palette.muted};
      font-size: 16px;
      line-height: 1;
    }
    .close:hover {
      background: ${palette.hover};
      color: ${palette.text};
    }
  `;

  const banner = document.createElement('div');
  banner.className = 'banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');

  const dot = document.createElement('span');
  dot.className = 'dot';

  const copy = document.createElement('div');
  copy.className = 'copy';
  const title = document.createElement('span');
  title.className = 'title';
  title.textContent = 'Daily limit reached';
  const sub = document.createElement('span');
  sub.className = 'sub';
  sub.textContent = `${domain} · ${usedMin}m of ${limitMin}m today`;
  copy.append(title, sub);

  const actions = document.createElement('div');
  actions.className = 'actions';

  const snoozeBtn = document.createElement('button');
  snoozeBtn.type = 'button';
  snoozeBtn.className = 'snooze';
  snoozeBtn.textContent = 'Snooze +5m';
  snoozeBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'SNOOZE_LIMIT', domain, minutes: 5 });
    host.remove();
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'dismiss';
  dismissBtn.textContent = 'Dismiss';
  dismissBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'DISMISS_LIMIT', domain });
    host.remove();
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'close';
  closeBtn.setAttribute('aria-label', 'Close reminder');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => host.remove());

  actions.append(snoozeBtn, dismissBtn, closeBtn);
  banner.append(dot, copy, actions);
  shadow.append(style, banner);
  (document.body || document.documentElement).appendChild(host);
}
