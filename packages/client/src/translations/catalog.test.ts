import { describe, it, expect } from 'vitest';
import sources from './sources.json';
import es from './es.json';
import fr from './fr.json';
import de from './de.json';
import pt from './pt.json';
import itLocale from './it.json';
import ru from './ru.json';
import zh from './zh.json';
import ja from './ja.json';

for (const [language, dictionary] of Object.entries({ es, fr, de, pt, it: itLocale, ru, zh, ja })) {
  describe(`${language} catalog`, () => {
    it('covers the extracted UI text and preserves every template variable', () => {
      const table: Record<string, string> = dictionary;
      for (const source of sources) {
        expect(table[source], source).toBeTruthy();
        const slots = (value: string) => [...new Set(value.match(/\{value\d+\}/g) ?? [])].toSorted();
        expect(slots(table[source]), source).toEqual(slots(source));
        expect(table[source], source).not.toMatch(/73100\d|▁/);
      }
    });
  });
}
