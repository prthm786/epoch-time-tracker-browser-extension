export const STORAGE_KEYS = {
  ACTIVE_SESSION: 'activeSession',
  DAILY_LOGS: 'dailyLogs',
  SETTINGS: 'settings',
  NOTIFIED_LIMITS: 'notifiedLimits',
  SNOOZED_LIMITS: 'snoozedLimits',
  DISMISSED_LIMITS: 'dismissedLimits',
};

export const ALARM_NAMES = {
  FLUSH_TICK: 'epoch_flush_tick',
};

export const DEFAULT_SETTINGS = {
  theme: 'system', // 'system' | 'light' | 'dark'
  accent: 'spruce', // 'spruce' | 'cobalt' | 'amber' | 'plum'
  idleTimeoutSec: 60,
  badgeMode: 'site', // 'site' | 'total' | 'off'
  rollupSubdomains: false,
  trackedPaths: [], // e.g. ['youtube.com/shorts', 'youtube.com/watch']
  excludedDomains: [],
  siteLimitsMin: {}, // { 'youtube.com': 60 }
  domainCategories: {}, // { 'youtube.com': 'learning' }
  customCategories: [], // [{ id, label, kind, color, darkColor }]
  dailyGoalMin: 0, // optional daily focus summary (0 = off)
};

export const DEFAULT_SESSION = {
  domain: null,
  startTime: null,
  isPaused: false,
  isIdle: false,
  windowFocused: true,
};

const IGNORED_PROTOCOLS = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'chrome-devtools:',
  'edge:',
  'about:',
  'brave:',
  'opera:',
  'vivaldi:',
  'file:',
  'view-source:',
  'devtools:',
]);

/**
 * Extracts a normalized hostname from a tab URL, or returns null if the URL
 * should not be tracked.
 */
export function extractDomain(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl);
    if (IGNORED_PROTOCOLS.has(url.protocol)) return null;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    return host || null;
  } catch {
    return null;
  }
}

/**
 * Normalizes user-entered domain strings like "https://www.YouTube.com/watch?v=1"
 * down to "youtube.com".
 */
export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    return url.hostname.replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return trimmed
      .replace(/^www\./, '')
      .split('/')[0]
      .replace(/[^a-z0-9.-]/g, '');
  }
}

const MULTI_PART_TLDS = new Set([
  'co.uk',
  'org.uk',
  'gov.uk',
  'ac.uk',
  'co.in',
  'net.in',
  'org.in',
  'gov.in',
  'ac.in',
  'com.au',
  'net.au',
  'org.au',
  'co.jp',
  'co.nz',
  'com.br',
  'co.za',
]);

/**
 * Collapses subdomains down to the base domain (e.g. docs.github.com -> github.com).
 * Preserves localhost and IPv4 addresses.
 */
export function rollupDomain(host) {
  if (!host || host === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return host;
  }
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  if (MULTI_PART_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

/**
 * Normalizes a user-entered path rule like "https://www.youtube.com/shorts/"
 * down to "youtube.com/shorts".
 */
export function normalizePathRule(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  try {
    const withProto = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const url = new URL(withProto);
    const host = url.hostname.replace(/^www\./, '');
    const path = url.pathname.replace(/\/+$/, '');
    if (!host || !path || path === '/') return '';
    return `${host}${path}`;
  } catch {
    return '';
  }
}

/**
 * Extracts the tracking key for a tab URL, applying custom trackedPaths rules
 * first and optional subdomain rollup second.
 */
export function extractTrackKey(rawUrl, settings = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const url = new URL(rawUrl);
    if (IGNORED_PROTOCOLS.has(url.protocol)) return null;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return null;

    const pathname = url.pathname.toLowerCase();
    const trackedPaths = settings?.trackedPaths || [];
    if (trackedPaths.length > 0) {
      // Longest rule wins if multiple prefixes match.
      const sorted = trackedPaths
        .map(normalizePathRule)
        .filter(Boolean)
        .sort((a, b) => b.length - a.length);
      for (const rule of sorted) {
        const slashIdx = rule.indexOf('/');
        const ruleHost = rule.slice(0, slashIdx);
        const rulePath = rule.slice(slashIdx);
        const hostMatches =
          host === ruleHost || host.endsWith(`.${ruleHost}`);
        const pathMatches =
          pathname === rulePath || pathname.startsWith(`${rulePath}/`);
        if (hostMatches && pathMatches) {
          return rule;
        }
      }
    }

    return settings?.rollupSubdomains ? rollupDomain(host) : host;
  } catch {
    return null;
  }
}

/**
 * Checks whether a domain or path key matches any excluded pattern (exact,
 * subdomain, or path under an excluded domain).
 */
export function isDomainExcluded(trackKey, excludedDomains = []) {
  if (!trackKey) return true;
  const host = trackKey.split('/')[0];
  return excludedDomains.some((entry) => {
    const normalized = normalizeDomain(entry);
    if (!normalized) return false;
    return host === normalized || host.endsWith(`.${normalized}`);
  });
}
