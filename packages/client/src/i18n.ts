/**
 * Nexus-Schokr i18n — framework-agnostic runtime translator shared by cloud + hosting.
 *
 * Translates rendered DOM text against a dictionary keyed by the exact English
 * source string, including declared message templates and punctuation variants.
 * Protected user content is excluded. A MutationObserver re-applies after React re-renders
 * (loop-safe: writes only on change + observer paused during writes). The picker
 * UI is a native React modal per app (see LanguageModal.tsx) — this module owns
 * the engine, browser preference detection and persistence, and fires `app:i18n-open` so the
 * modal can be opened from anywhere.
 */
import templateMessages from './translations/templates.json';

export type Lang = 'nl' | 'en' | 'es' | 'fr' | 'de' | 'pt' | 'it' | 'ru' | 'zh' | 'ja';

const dictionaries: Record<Exclude<Lang, 'en'>, () => Promise<Record<string, string>>> = {
  nl: () => import('./translations/nl.json').then((module) => module.default),
  es: () => import('./translations/es.json').then((module) => module.default),
  fr: () => import('./translations/fr.json').then((module) => module.default),
  de: () => import('./translations/de.json').then((module) => module.default),
  pt: () => import('./translations/pt.json').then((module) => module.default),
  it: () => import('./translations/it.json').then((module) => module.default),
  ru: () => import('./translations/ru.json').then((module) => module.default),
  zh: () => import('./translations/zh.json').then((module) => module.default),
  ja: () => import('./translations/ja.json').then((module) => module.default),
};

export const LANGS: { code: Lang; native: string; english: string }[] = [
  { code: 'nl', native: 'Nederlands', english: 'Dutch' },
  { code: 'en', native: 'English', english: 'English' },
  { code: 'es', native: 'Español', english: 'Spanish' },
  { code: 'fr', native: 'Français', english: 'French' },
  { code: 'de', native: 'Deutsch', english: 'German' },
  { code: 'pt', native: 'Português', english: 'Portuguese' },
  { code: 'it', native: 'Italiano', english: 'Italian' },
  { code: 'ru', native: 'Русский', english: 'Russian' },
  { code: 'zh', native: '中文', english: 'Chinese' },
  { code: 'ja', native: '日本語', english: 'Japanese' },
];

const COOKIE = 'ph_lang';
const EXCLUDED = '[data-no-i18n], [translate="no"], script, style, code, pre, textarea, .no-i18n';
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'] as const;

function readCookie(name: string): string | null {
  const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  try {
    return m ? decodeURIComponent(m[1]) : null;
  } catch {
    return null;
  }
}

function getSaved(): Lang | null {
  try {
    const ls = localStorage.getItem(COOKIE) as Lang | null;
    if (ls && LANGS.some((language) => language.code === ls)) return ls;
  } catch {}
  const c = readCookie(COOKIE) as Lang | null;
  return c && LANGS.some((l) => l.code === c) ? c : null;
}

function persist(lang: Lang) {
  try {
    localStorage.setItem(COOKIE, lang);
  } catch {}
  const maxAge = 60 * 60 * 24 * 365;
  document.cookie = `${COOKIE}=${lang}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}

let current: Lang = 'en';
let activeTable: Record<string, string> | null = null;
let languageLoad = 0;
const loadedTables: Partial<Record<Exclude<Lang, 'en'>, Record<string, string>>> = {};

interface I18nNode extends Node {
  __i18nOrig?: string;
  __i18nRendered?: string;
}
interface I18nEl extends Element {
  __i18nAttr?: Record<string, string>;
  __i18nRenderedAttr?: Record<string, string>;
}

function normalize(source: string): string {
  return source
    .replace(/\s+/g, ' ')
    .replace(/…/g, '...')
    .replace(/[’‘]/g, "'")
    .trim()
    .toLowerCase();
}

const normalizedTables = new WeakMap<Record<string, string>, Map<string, string>>();
const templateSources = templateMessages.filter(
  (source) => source.includes('{value') && source.replace(/\{value\d+\}/g, '').replace(/[^a-z]/gi, '').length >= 4,
);
const escapePattern = (value: string) =>
  value
    .split('')
    .map((character) =>
      '.*+?^${}()|[]'.includes(character) || character.charCodeAt(0) === 92
        ? String.fromCharCode(92) + character
        : character,
    )
    .join('');
const templates = templateSources.map((source) => ({
  source,
  pattern: new RegExp(
    '^' +
      source
        .split(/\{value\d+\}/)
        .map(escapePattern)
        .join('(.*?)') +
      '$',
    's',
  ),
  slots: source.match(/\{value\d+\}/g) ?? [],
}));

function translateString(s: string, table: Record<string, string> | null): string | null {
  if (!table) return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  let translated = Object.hasOwn(table, trimmed) ? table[trimmed] : undefined;
  if (!translated) {
    let normalized = normalizedTables.get(table);
    if (!normalized) {
      normalized = new Map(Object.entries(table).map(([source, target]) => [normalize(source), target]));
      normalizedTables.set(table, normalized);
    }
    translated = normalized.get(normalize(trimmed));
  }
  if (!translated) {
    for (const template of templates) {
      const target = table[template.source];
      if (!target) continue;
      const match = template.pattern.exec(trimmed);
      if (!match) continue;
      const variables = new Map(template.slots.map((slot, index) => [slot, match[index + 1]]));
      translated = target.replace(/\{value\d+\}/g, (slot) => variables.get(slot) ?? slot);
      break;
    }
  }
  return translated ? s.replace(trimmed, () => translated) : null;
}

let observer: MutationObserver | null = null;
const OBS_OPTS: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: [...ATTRS],
};

function walk(rootIn: Node) {
  const table = activeTable;
  observer?.disconnect();
  const root = rootIn.nodeType === 1 || rootIn.nodeType === 9 ? rootIn : document.body;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest(EXCLUDED + ', input')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const texts: I18nNode[] = [];
  while (tw.nextNode()) texts.push(tw.currentNode);
  for (const n of texts) {
    // React may reuse a text node for a new label; preserve the newly rendered source.
    if (n.__i18nOrig !== undefined && n.nodeValue !== n.__i18nRendered) {
      delete n.__i18nOrig;
      delete n.__i18nRendered;
    }
    let target: string | null = null;
    if (n.__i18nOrig === undefined) {
      const t = translateString(n.nodeValue || '', table);
      if (t !== null) {
        n.__i18nOrig = n.nodeValue || '';
        target = t;
      }
    } else if (current === 'en') {
      target = n.__i18nOrig;
    } else {
      const t = translateString(n.__i18nOrig, table);
      target = t !== null ? t : n.__i18nOrig;
    }
    if (target !== null) {
      n.__i18nRendered = target;
      if (n.nodeValue !== target) n.nodeValue = target;
    }
  }
  const rootEl = root.nodeType === 1 ? (root as Element) : document.body;
  rootEl.querySelectorAll<I18nEl>('[placeholder],[title],[aria-label],[alt]').forEach((el) => {
    if (el.closest(EXCLUDED)) return;
    for (const attr of ATTRS) {
      const val = el.getAttribute(attr);
      if (val == null) continue;
      el.__i18nAttr = el.__i18nAttr || {};
      el.__i18nRenderedAttr = el.__i18nRenderedAttr || {};
      if (el.__i18nAttr[attr] !== undefined && val !== el.__i18nRenderedAttr[attr]) delete el.__i18nAttr[attr];
      let target: string | null = null;
      if (el.__i18nAttr[attr] === undefined) {
        const t = translateString(val, table);
        if (t !== null) {
          el.__i18nAttr[attr] = val;
          target = t;
        }
      } else if (current === 'en') {
        target = el.__i18nAttr[attr];
      } else {
        const t = translateString(el.__i18nAttr[attr], table);
        target = t !== null ? t : el.__i18nAttr[attr];
      }
      if (target !== null) {
        el.__i18nRenderedAttr[attr] = target;
        if (el.getAttribute(attr) !== target) el.setAttribute(attr, target);
      }
    }
  });
  if (observer) observer.observe(document.body, OBS_OPTS);
}

let scheduled = false;
function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    walk(document.body);
  });
}

function startObserver() {
  if (observer) return;
  observer = new MutationObserver((records) => {
    if (current === 'en') return;
    if (
      records.some((record) => {
        const element =
          record.target.nodeType === Node.ELEMENT_NODE ? (record.target as Element) : record.target.parentElement;
        return element && !element.closest(EXCLUDED);
      })
    )
      schedule();
  });
  observer.observe(document.body, OBS_OPTS);
}

function applyLanguage(lang: Lang, save: boolean) {
  const load = ++languageLoad;
  current = lang;
  activeTable = lang === 'en' ? null : loadedTables[lang] || null;
  if (save) persist(lang);
  document.documentElement.setAttribute('lang', lang);
  walk(document.body);
  startObserver();
  if (lang !== 'en' && !activeTable) {
    void dictionaries[lang]()
      .then((table) => {
        if (load !== languageLoad) return;
        loadedTables[lang] = table;
        activeTable = table;
        walk(document.body);
        window.dispatchEvent(new CustomEvent('app:lang', { detail: lang }));
      })
      .catch((error) => {
        if (load === languageLoad) console.error('Failed to load language:', error);
      });
  }
  window.dispatchEvent(new CustomEvent('app:lang', { detail: lang }));
}

export function setLanguage(lang: Lang) {
  applyLanguage(lang, true);
}

export function getLanguage(): Lang {
  return current;
}

export function hasSavedLanguage(): boolean {
  return getSaved() !== null;
}

/** Match browser preferences in order, including regional language tags. */
export function detectBrowserLanguage(languages: readonly string[] = navigator.languages): Lang {
  for (const tag of languages) {
    const code = tag.toLowerCase().split(/[-_]/)[0];
    if (LANGS.some((language) => language.code === code)) return code as Lang;
  }
  return 'en';
}

export async function detectSuggestedLanguage(): Promise<Lang> {
  return detectBrowserLanguage(navigator.languages.length ? navigator.languages : [navigator.language]);
}

export function initI18n() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const language =
    getSaved() ?? detectBrowserLanguage(navigator.languages.length ? navigator.languages : [navigator.language]);
  const boot = () => applyLanguage(language, false);
  if (document.body) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
}

// Global hook so app UI (e.g. the app switcher) can open the picker anywhere.
declare global {
  interface Window {
    praktijkHubI18n?: { open: () => void; set: (l: Lang) => void; get: () => Lang; langs: typeof LANGS };
  }
}
if (typeof window !== 'undefined') {
  window.praktijkHubI18n = {
    open: () => window.dispatchEvent(new CustomEvent('app:i18n-open')),
    set: setLanguage,
    get: getLanguage,
    langs: LANGS,
  };
}
