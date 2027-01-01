export const THEME_MODES = [
  { id: 'system', label: 'System' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

export const ACCENT_PRESETS = [
  { id: 'spruce', label: 'Spruce', light: '#1b5e4e', dark: '#63b59e' },
  { id: 'cobalt', label: 'Cobalt', light: '#1f5693', dark: '#72a8e3' },
  { id: 'amber', label: 'Amber', light: '#a35617', dark: '#e29a4f' },
  { id: 'plum', label: 'Plum', light: '#74406e', dark: '#c991c3' },
];

const VALID_MODES = new Set(THEME_MODES.map((m) => m.id));
const VALID_ACCENTS = new Set(ACCENT_PRESETS.map((a) => a.id));

/**
 * Resolves 'system' | 'light' | 'dark' into an effective 'light' | 'dark'.
 */
export function resolveTheme(mode = 'system') {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
  }
  return 'light';
}

export function normalizeThemeMode(mode) {
  return VALID_MODES.has(mode) ? mode : 'system';
}

export function normalizeAccent(accent) {
  return VALID_ACCENTS.has(accent) ? accent : 'spruce';
}

/**
 * Applies resolved theme mode and accent palette onto the document root.
 */
export function applyDocumentTheme(mode = 'system', accent = 'spruce') {
  const effective = resolveTheme(mode);
  const safeAccent = normalizeAccent(accent);
  document.documentElement.dataset.theme = effective;
  document.documentElement.dataset.accent = safeAccent;
  return effective;
}

/**
 * Watches OS color-scheme changes so 'system' mode stays live.
 */
export function watchSystemTheme(onChange) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => onChange(mq.matches ? 'dark' : 'light');
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}
