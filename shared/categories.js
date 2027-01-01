import { normalizeDomain } from './constants.js';

export const CATEGORIES = [
  { id: 'work', label: 'Work', kind: 'productive', color: '#1b5e4e', darkColor: '#63b59e' },
  { id: 'learning', label: 'Learning', kind: 'productive', color: '#2e607c', darkColor: '#6aa5c4' },
  { id: 'social', label: 'Social', kind: 'leisure', color: '#b8621b', darkColor: '#e29648' },
  { id: 'video', label: 'Video', kind: 'leisure', color: '#a6362a', darkColor: '#e4786b' },
  { id: 'shopping', label: 'Shopping', kind: 'leisure', color: '#8b5a7c', darkColor: '#c493b5' },
  { id: 'other', label: 'Other', kind: 'neutral', color: '#847a6d', darkColor: '#8a7f72' },
];

export const CATEGORY_SWATCHES = [
  { color: '#5f6e3a', darkColor: '#9eb368', name: 'Olive' },
  { color: '#2b6cb0', darkColor: '#6aa5d9', name: 'Cobalt' },
  { color: '#7a5195', darkColor: '#b58fd0', name: 'Iris' },
  { color: '#c05621', darkColor: '#e5925f', name: 'Terracotta' },
  { color: '#3b7a75', darkColor: '#72b8b2', name: 'Teal' },
  { color: '#8f5d38', darkColor: '#c99770', name: 'Umber' },
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

/**
 * Returns built-in categories followed by user-defined custom categories.
 */
export function getAllCategories(customCategories = []) {
  const valid = Array.isArray(customCategories)
    ? customCategories.filter((c) => c && c.id && c.label)
    : [];
  return [...CATEGORIES, ...valid];
}

export function getCategoryMap(customCategories = []) {
  return Object.fromEntries(getAllCategories(customCategories).map((c) => [c.id, c]));
}

export function slugifyCategoryId(label) {
  const slug = String(label || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug ? `custom_${slug}` : '';
}

const DEFAULT_DOMAIN_RULES = {
  // Work
  'github.com': 'work',
  'gitlab.com': 'work',
  'bitbucket.org': 'work',
  'linear.app': 'work',
  'jira.com': 'work',
  'atlassian.net': 'work',
  'notion.so': 'work',
  'figma.com': 'work',
  'slack.com': 'work',
  'teams.microsoft.com': 'work',
  'mail.google.com': 'work',
  'outlook.live.com': 'work',
  'calendar.google.com': 'work',
  'docs.google.com': 'work',
  'sheets.google.com': 'work',
  'drive.google.com': 'work',
  'vercel.com': 'work',
  'netlify.com': 'work',
  'localhost': 'work',
  // Learning
  'stackoverflow.com': 'learning',
  'developer.mozilla.org': 'learning',
  'wikipedia.org': 'learning',
  'coursera.org': 'learning',
  'udemy.com': 'learning',
  'edx.org': 'learning',
  'khanacademy.org': 'learning',
  'arxiv.org': 'learning',
  'medium.com': 'learning',
  'news.ycombinator.com': 'learning',
  'leetcode.com': 'learning',
  // Social
  'x.com': 'social',
  'twitter.com': 'social',
  'reddit.com': 'social',
  'instagram.com': 'social',
  'facebook.com': 'social',
  'threads.net': 'social',
  'tiktok.com': 'social',
  'discord.com': 'social',
  'whatsapp.com': 'social',
  'linkedin.com': 'social',
  // Video
  'youtube.com': 'video',
  'netflix.com': 'video',
  'twitch.tv': 'video',
  'primevideo.com': 'video',
  'hotstar.com': 'video',
  'vimeo.com': 'video',
  // Shopping
  'amazon.com': 'shopping',
  'amazon.in': 'shopping',
  'flipkart.com': 'shopping',
  'ebay.com': 'shopping',
  'etsy.com': 'shopping',
  'myntra.com': 'shopping',
};

function matchInMap(domain, map) {
  if (!domain || !map) return null;
  if (map[domain]) return map[domain];
  // Match parent domains (e.g., docs.github.com -> github.com).
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (map[parent]) return map[parent];
  }
  return null;
}

/**
 * Returns the category object for a domain or path key (e.g. youtube.com/shorts),
 * checking exact custom overrides first, then parent domain rules and defaults.
 */
export function getCategoryForDomain(trackKey, customMap = {}, customCategories = []) {
  const map = getCategoryMap(customCategories);
  if (!trackKey) return map.other;
  const lower = String(trackKey).toLowerCase();
  if (customMap[lower] && map[customMap[lower]]) {
    return map[customMap[lower]];
  }

  const hostOnly = lower.split('/')[0];
  const normalized = normalizeDomain(hostOnly);
  const customId = matchInMap(normalized, customMap);
  if (customId && map[customId]) return map[customId];

  const defaultId = matchInMap(normalized, DEFAULT_DOMAIN_RULES);
  if (defaultId && map[defaultId]) return map[defaultId];

  return map.other;
}

/**
 * Aggregates domain seconds into categories and computes Focus Score.
 */
export function computeFocusMetrics(domainTotals = {}, customMap = {}, customCategories = []) {
  const allCats = getAllCategories(customCategories);
  const byCategory = {};
  for (const cat of allCats) byCategory[cat.id] = 0;

  let productiveSec = 0;
  let leisureSec = 0;
  let neutralSec = 0;

  for (const [domain, sec] of Object.entries(domainTotals)) {
    const val = Math.max(0, sec || 0);
    if (val <= 0) continue;
    const cat = getCategoryForDomain(domain, customMap, customCategories);
    byCategory[cat.id] = (byCategory[cat.id] || 0) + val;
    if (cat.kind === 'productive') productiveSec += val;
    else if (cat.kind === 'leisure') leisureSec += val;
    else neutralSec += val;
  }

  const totalSec = productiveSec + leisureSec + neutralSec;
  const scoredTotal = productiveSec + leisureSec;
  const focusScore =
    scoredTotal > 0 ? Math.round((productiveSec / scoredTotal) * 100) : null;

  return {
    byCategory,
    productiveSec,
    leisureSec,
    neutralSec,
    totalSec,
    focusScore,
  };
}
