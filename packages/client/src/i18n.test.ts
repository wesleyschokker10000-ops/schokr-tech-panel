// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage, detectBrowserLanguage, initI18n, getLanguage } from './i18n';

afterEach(() => {
  setLanguage('en');
  document.body.innerHTML = '';
  localStorage.clear();
  document.cookie = 'ph_lang=; Max-Age=0; Path=/';
});

describe('language chunks', () => {
  it('matches browser preferences in order and supports regional variants', () => {
    expect(detectBrowserLanguage(['sv-SE', 'de-DE', 'en-US'])).toBe('de');
    expect(detectBrowserLanguage(['pt-BR', 'en'])).toBe('pt');
    expect(detectBrowserLanguage(['zh-Hant-TW'])).toBe('zh');
    expect(detectBrowserLanguage(['sv-SE'])).toBe('en');
    expect(detectBrowserLanguage([])).toBe('en');
  });
  it('honors a saved choice and ignores an invalid stored language', () => {
    localStorage.setItem('ph_lang', 'invalid');
    initI18n();
    expect(getLanguage()).toBe(detectBrowserLanguage(navigator.languages));
    localStorage.setItem('ph_lang', 'ja');
    initI18n();
    expect(getLanguage()).toBe('ja');
  });
  it('loads the selected dictionary and restores English', async () => {
    document.body.innerHTML = '<span>Choose your language</span>';
    setLanguage('es');
    await vi.waitFor(() => expect(document.body.textContent).toBe('Elige tu idioma'));
    setLanguage('en');
    expect(document.body.textContent).toBe('Choose your language');
  });

  it('does not apply an earlier language after a later choice', async () => {
    document.body.innerHTML = '<span>Choose your language</span>';
    setLanguage('es');
    setLanguage('fr');
    await vi.waitFor(() => expect(document.body.textContent).toBe('Choisissez votre langue'));
  });
});

it('follows changed browser preferences until the user explicitly chooses a language', () => {
  const languages = vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE']);
  initI18n();
  expect(getLanguage()).toBe('de');
  expect(localStorage.getItem('ph_lang')).toBeNull();
  languages.mockReturnValue(['fr-FR']);
  initI18n();
  expect(getLanguage()).toBe('fr');
  setLanguage('ja');
  initI18n();
  expect(getLanguage()).toBe('ja');
  languages.mockRestore();
});
it('translates updated React text and attributes from their current source rather than restoring stale labels', async () => {
  document.body.innerHTML = '<span>Choose your language</span><input placeholder="Choose your language" />';
  setLanguage('es');
  const span = document.querySelector('span')!;
  const input = document.querySelector('input')!;
  await vi.waitFor(() => expect(span.textContent).toBe('Elige tu idioma'));
  span.firstChild!.nodeValue = 'Continue';
  input.setAttribute('placeholder', 'Continue');
  await vi.waitFor(() => {
    expect(span.textContent).toBe('Continuar');
    expect(input.getAttribute('placeholder')).toBe('Continuar');
  });
  setLanguage('en');
  expect(span.textContent).toBe('Continue');
  expect(input.getAttribute('placeholder')).toBe('Continue');
});

it('covers newer navigation, loading states and countries in every supported language', async () => {
  for (const language of ['es', 'fr', 'de', 'pt', 'it', 'ru', 'zh', 'ja'] as const) {
    document.body.innerHTML =
      '<span>All locations</span><span>Your server is transferring</span><span>Loading available nodes…</span><span>Switzerland</span>';
    setLanguage(language);
    await vi.waitFor(() => {
      expect(document.body.textContent).not.toContain('Your server is transferring');
      expect(document.body.textContent).not.toContain('Loading available nodes');
      expect(document.body.textContent).not.toContain('All locations');
    });
  }
});

it('translates new content and dynamic messages without changing their values', async () => {
  document.body.innerHTML = '<main></main>';
  setLanguage('fr');
  const main = document.querySelector('main')!;
  main.innerHTML = '<span>No results for “$& Minecraft”.</span>';
  await vi.waitFor(() => expect(main.textContent).toBe('Aucun résultat pour « $& Minecraft ».'));
  main.firstElementChild!.firstChild!.nodeValue = 'No results for “new query”.';
  await vi.waitFor(() => expect(main.textContent).toBe('Aucun résultat pour « new query ».'));
  setLanguage('en');
  expect(main.textContent).toBe('No results for “new query”.');
});

it('leaves protected names, code and attributes untouched', async () => {
  document.body.innerHTML =
    '<span>Home</span><div data-no-i18n><span>Home</span><input title="Home" placeholder="Home" /></div><pre>Home</pre><span translate="no" aria-label="Home">Home</span>';
  setLanguage('es');
  await vi.waitFor(() => expect(document.body.firstElementChild!.textContent).toBe('Inicio'));
  expect(document.querySelector('[data-no-i18n] span')!.textContent).toBe('Home');
  expect(document.querySelector('input')!.getAttribute('title')).toBe('Home');
  expect(document.querySelector('input')!.getAttribute('placeholder')).toBe('Home');
  expect(document.querySelector('pre')!.textContent).toBe('Home');
  expect(document.querySelector('[translate="no"]')!.getAttribute('aria-label')).toBe('Home');
});

it('accepts punctuation and casing variations without requiring duplicate dictionary entries', async () => {
  document.body.innerHTML = '<span>loading available nodes...</span>';
  setLanguage('es');
  await vi.waitFor(() => expect(document.body.textContent).toBe('Cargando nodos disponibles…'));
  setLanguage('en');
  expect(document.body.textContent).toBe('loading available nodes...');
});
