/**
 * Returns local calendar date key in YYYY-MM-DD format.
 */
export function formatDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns an array of YYYY-MM-DD keys ending with `endDate`, oldest first.
 */
export function getRecentDateKeys(days = 7, endDate = new Date()) {
  const keys = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(endDate);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - i);
    keys.push(formatDateKey(d));
  }
  return keys;
}

/**
 * Returns a short human label for a YYYY-MM-DD date key (e.g., "Mon", "Today").
 */
export function formatShortDay(dateKey, includeToday = true) {
  const todayKey = formatDateKey();
  if (includeToday && dateKey === todayKey) return 'Today';
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0);
  return date.toLocaleDateString(undefined, { weekday: 'short' });
}

/**
 * Returns a readable date label for table headers or subtitles.
 */
export function formatDisplayDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Compact human duration, e.g. "2h 14m", "18m", "42s".
 */
export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

/**
 * Live ticking clock format, e.g. "01:04:22" or "12:08".
 */
export function formatClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Ultra-compact label for the 4-character Chrome toolbar badge.
 */
export function formatBadge(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  if (sec < 60) return '<1m';
  const minutes = Math.floor(sec / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 10) {
    const tenths = Math.floor((minutes % 60) / 6);
    return tenths > 0 ? `${hours}.${tenths}h` : `${hours}h`;
  }
  return `${hours}h`;
}

/**
 * Formats seconds for CSV export in minutes with 2 decimals.
 */
export function formatMinutesDecimal(totalSeconds) {
  return ((totalSeconds || 0) / 60).toFixed(2);
}

const AVATAR_PALETTES = [
  { bg: 'rgba(20, 89, 78, 0.12)', fg: '#14594E' },
  { bg: 'rgba(46, 94, 122, 0.12)', fg: '#2E5E7A' },
  { bg: 'rgba(194, 109, 31, 0.13)', fg: '#A35814' },
  { bg: 'rgba(112, 84, 72, 0.13)', fg: '#62483D' },
  { bg: 'rgba(67, 102, 84, 0.13)', fg: '#395748' },
  { bg: 'rgba(85, 92, 114, 0.13)', fg: '#444A5E' },
  { bg: 'rgba(164, 70, 62, 0.12)', fg: '#963A32' },
  { bg: 'rgba(54, 108, 108, 0.12)', fg: '#285959' },
];

/**
 * Returns a deterministic monogram and color pair for a domain, avoiding any
 * external favicon requests for maximum privacy and speed.
 */
export function getDomainStyle(domain) {
  if (!domain) {
    return { initial: '·', bg: 'rgba(100, 112, 135, 0.14)', fg: '#647087' };
  }
  let hash = 0;
  for (let i = 0; i < domain.length; i += 1) {
    hash = (hash * 31 + domain.charCodeAt(i)) >>> 0;
  }
  const palette = AVATAR_PALETTES[hash % AVATAR_PALETTES.length];
  const base = domain.replace(/^www\./, '');
  const initial = (base[0] || '?').toUpperCase();
  return { initial, ...palette };
}

/**
 * Computes percentage rounded nicely for display.
 */
export function formatPercent(part, total) {
  if (!total || total <= 0) return '0%';
  const pct = (part / total) * 100;
  if (pct > 0 && pct < 1) return '<1%';
  return `${Math.round(pct)}%`;
}
