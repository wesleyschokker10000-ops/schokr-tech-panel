# Console localization

The eight locale JSON files in `packages/client/src/translations/` are the canonical dictionaries. English is the source text and fallback. There is no translation service or model in the deployed app; locale files load on demand.

## Updating UI copy

1. Run `bun run --cwd packages/client i18n:audit --list` after changing user-facing text.
2. Run `bun run --cwd packages/client i18n:audit --write` to update `sources.json`.
3. Add each missing phrase to **all eight** locale JSON files. Preserve every `{value0}`, `{value1}`, etc. variable, even if the language reorders them.
4. Run the client tests. `i18n:check` also runs as part of the client test command in CI and rejects stale sources or missing dictionary entries.
5. Check the affected screens in a browser, including long European labels and Chinese/Japanese layouts. Automated coverage checks cannot judge translation quality.

The source audit extracts JSX text, labels, titles, descriptions, accessibility text, conditional strings, and templates. It also includes authored API errors and software descriptions returned by the server. `runtime-sources.json` covers labels generated from configuration or data, such as country names, software brands and lifecycle states. Add computed application-owned labels there when the scanner cannot see them.

The October 2026 refresh used offline machine translation to draft the missing phrases, with manual corrections to key navigation and hosting terms. Native-language review is still valuable, especially for longer instructions and economy terminology. Preserve technical names such as Minecraft, Paper, Fabric, Forge and NeoForge.

## Runtime behavior

`i18n.ts` translates rendered text and display attributes. It accepts whitespace, case and punctuation variants and supports the templates listed in `sources.json`. Values interpolated into those templates are preserved. Changing language also notifies locale-aware React components through `useLocale()` so dates, weekdays and compact numbers can update without a reload.

Use `data-no-i18n` or `translate="no"` around user/team/server names, filenames, user-written content and code. The exclusion applies to both text and attributes. Keep static labels outside these boundaries. Code, terminal output and editors are excluded by default.

Do not translate amounts used in requests, machine identifiers, software versions or persisted data. Locale-aware dates and numbers are display formatting only.

The old `split_translations.py` script predates the JSON dictionaries and should not be used.
