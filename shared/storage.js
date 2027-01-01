import { DEFAULT_SESSION, DEFAULT_SETTINGS, STORAGE_KEYS } from './constants.js';

export async function getActiveSession() {
  const result = await chrome.storage.session.get(STORAGE_KEYS.ACTIVE_SESSION);
  return { ...DEFAULT_SESSION, ...(result[STORAGE_KEYS.ACTIVE_SESSION] || {}) };
}

export async function setActiveSession(session) {
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_SESSION]: session });
}

export async function getSettings() {
  const result = await chrome.storage.sync.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(result[STORAGE_KEYS.SETTINGS] || {}) };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.sync.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function getDailyLogs() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.DAILY_LOGS);
  return result[STORAGE_KEYS.DAILY_LOGS] || {};
}

export async function setDailyLogs(logs) {
  await chrome.storage.local.set({ [STORAGE_KEYS.DAILY_LOGS]: logs });
}

export async function getNotifiedLimits() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.NOTIFIED_LIMITS);
  return result[STORAGE_KEYS.NOTIFIED_LIMITS] || {};
}

export async function setNotifiedLimits(map) {
  await chrome.storage.local.set({ [STORAGE_KEYS.NOTIFIED_LIMITS]: map });
}

export async function getSnoozedLimits() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.SNOOZED_LIMITS);
  return result[STORAGE_KEYS.SNOOZED_LIMITS] || {};
}

export async function setSnoozedLimits(map) {
  await chrome.storage.local.set({ [STORAGE_KEYS.SNOOZED_LIMITS]: map });
}

export async function getDismissedLimits() {
  const result = await chrome.storage.local.get(STORAGE_KEYS.DISMISSED_LIMITS);
  return result[STORAGE_KEYS.DISMISSED_LIMITS] || {};
}

export async function setDismissedLimits(map) {
  await chrome.storage.local.set({ [STORAGE_KEYS.DISMISSED_LIMITS]: map });
}

/**
 * Adds duration segments to dailyLogs, splitting cleanly across midnight if
 * a session spanned more than one calendar day.
 */
export async function addDurationToLogs(domain, startMs, endMs) {
  if (!domain || !startMs || endMs <= startMs) return 0;

  const logs = await getDailyLogs();
  let cursor = startMs;
  let totalAdded = 0;

  while (cursor < endMs) {
    const startDate = new Date(cursor);
    const nextMidnight = new Date(startDate);
    nextMidnight.setHours(24, 0, 0, 0);
    const segmentEnd = Math.min(endMs, nextMidnight.getTime());
    const deltaSec = Math.round((segmentEnd - cursor) / 1000);

    if (deltaSec > 0) {
      const y = startDate.getFullYear();
      const m = String(startDate.getMonth() + 1).padStart(2, '0');
      const d = String(startDate.getDate()).padStart(2, '0');
      const dateKey = `${y}-${m}-${d}`;

      if (!logs[dateKey]) logs[dateKey] = {};
      logs[dateKey][domain] = (logs[dateKey][domain] || 0) + deltaSec;
      totalAdded += deltaSec;
    }

    cursor = segmentEnd;
  }

  if (totalAdded > 0) {
    await setDailyLogs(logs);
  }
  return totalAdded;
}
