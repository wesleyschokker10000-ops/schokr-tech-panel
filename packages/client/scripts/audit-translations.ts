import { parse } from '@babel/parser';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';

const root = resolve(import.meta.dir, '../src');
const keys = new Map<string, Set<string>>();
const visibleProps = new Set([
  'label',
  'title',
  'subtitle',
  'description',
  'placeholder',
  'aria-label',
  'alt',
  'busyText',
  'empty',
  'loadingLabel',
]);
type SyntaxNode = { type: string; [key: string]: unknown };
const isNode = (value: unknown): value is SyntaxNode =>
  Boolean(value && typeof value === 'object' && 'type' in value && typeof value.type === 'string');
function field(node: SyntaxNode | undefined, key: string): SyntaxNode | undefined {
  return isNode(node?.[key]) ? node[key] : undefined;
}
function name(node: SyntaxNode | undefined): string | undefined {
  const value = node?.name ?? node?.value;
  return typeof value === 'string' ? value : undefined;
}
function add(value: string, file: string) {
  const slots = new Map<string, number>();
  const text = value
    .replace(/\{value(\d+)\}/g, (slot) => {
      if (!slots.has(slot)) slots.set(slot, slots.size);
      return `{value${slots.get(slot)}}`;
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (
    text.replace(/\{value\d+\}/g, '').trim().length < 2 ||
    !/[a-zA-Z]{2}/.test(text) ||
    /^(?:https?:|\/|[\w.-]+@)/.test(text)
  )
    return;
  const refs = keys.get(text) ?? new Set<string>();
  refs.add(relative(root, file));
  keys.set(text, refs);
}
function values(node: SyntaxNode | undefined): string[] {
  if (!node) return [];
  if (node.type === 'StringLiteral' && typeof node.value === 'string') return [node.value];
  if (node.type === 'ConditionalExpression')
    return [...values(field(node, 'consequent')), ...values(field(node, 'alternate'))];
  if (node.type === 'LogicalExpression') return values(field(node, 'right'));
  if (node.type === 'TemplateLiteral' && Array.isArray(node.quasis) && Array.isArray(node.expressions)) {
    let parts = [''];
    const expressions = node.expressions;
    node.quasis.filter(isNode).forEach((quasi, index) => {
      const cooked =
        typeof quasi.value === 'object' && quasi.value && 'cooked' in quasi.value ? quasi.value.cooked : '';
      parts = parts.map((part) => part + cooked);
      const expression = expressions[index];
      if (isNode(expression)) {
        const choices = values(expression);
        parts = parts.flatMap((part) =>
          (choices.length ? choices : [`{value${Number(expression.start)}}`]).map((choice) => part + choice),
        );
      }
    });
    return parts;
  }
  return [];
}
async function scan(directory: string, api = false) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'translations') await scan(path, api);
      continue;
    }
    if (!/\.(?:ts|tsx)$/.test(entry.name) || /\.test\./.test(entry.name) || entry.name === 'i18n.ts') continue;
    const ast = parse(await readFile(path, 'utf8'), { sourceType: 'module', plugins: ['typescript', 'jsx'] });
    function visible(node: SyntaxNode | undefined) {
      for (const value of values(node)) add(value, path);
    }
    function visit(candidate: unknown, parent?: SyntaxNode) {
      if (!isNode(candidate)) return;
      const node = candidate;
      if (node.type === 'JSXElement') {
        const opening = field(node, 'openingElement');
        if (
          ['pre', 'code', 'script', 'style'].includes(name(field(opening, 'name')) ?? '') ||
          (Array.isArray(opening?.attributes) &&
            opening.attributes.filter(isNode).some((attr) => name(field(attr, 'name')) === 'data-no-i18n'))
        )
          return;
      }
      if (!api && node.type === 'JSXText' && typeof node.value === 'string') add(node.value, path);
      if (!api && node.type === 'JSXExpressionContainer' && parent?.type !== 'JSXAttribute')
        visible(field(node, 'expression'));
      if (!api && node.type === 'JSXAttribute' && visibleProps.has(name(field(node, 'name')) ?? '')) {
        const value = field(node, 'value');
        visible(value?.type === 'JSXExpressionContainer' ? field(value, 'expression') : value);
      }
      if (node.type === 'ObjectProperty') {
        const key = name(field(node, 'key')) ?? '';
        if (
          (!api && visibleProps.has(key)) ||
          (api && ['error', 'message'].includes(key)) ||
          (path.endsWith('/software/detection.ts') && ['label', 'description'].includes(key))
        )
          visible(field(node, 'value'));
      }
      if (
        api &&
        node.type === 'NewExpression' &&
        ['AddonError', 'WalletError'].includes(name(field(node, 'callee')) ?? '') &&
        Array.isArray(node.arguments) &&
        isNode(node.arguments[0])
      )
        visible(node.arguments[0]);
      for (const [key, value] of Object.entries(node)) {
        if (['loc', 'start', 'end', 'comments', 'extra'].includes(key)) continue;
        if (Array.isArray(value)) value.forEach((child) => visit(child, node));
        else visit(value, node);
      }
    }
    visit(ast);
  }
}
await scan(root);
await scan(resolve(root, '../../server/modules'), true);
await scan(resolve(root, '../../server/lib'), true);
for (const source of JSON.parse(await readFile(resolve(root, 'translations/runtime-sources.json'), 'utf8')) as string[])
  add(source, resolve(root, 'translations/runtime-sources.json'));
const sources = [...keys.keys()].toSorted();
const templates = sources.filter((source) => source.includes('{value'));
if (process.argv.includes('--write')) {
  await writeFile(resolve(root, 'translations/sources.json'), JSON.stringify(sources, null, 2) + '\n');
  await writeFile(resolve(root, 'translations/templates.json'), JSON.stringify(templates, null, 2) + '\n');
}
if (process.argv.includes('--check')) {
  const savedTemplates: unknown = JSON.parse(await readFile(resolve(root, 'translations/templates.json'), 'utf8'));
  if (JSON.stringify(savedTemplates) !== JSON.stringify(templates)) {
    console.error('Translation templates changed. Run i18n:audit --write.');
    process.exitCode = 1;
  }
  const saved: unknown = JSON.parse(await readFile(resolve(root, 'translations/sources.json'), 'utf8'));
  if (JSON.stringify(saved) !== JSON.stringify(sources)) {
    console.error('UI language sources changed. Run i18n:audit --write and update all dictionaries.');
    process.exitCode = 1;
  }
}
const report: Record<string, { count: number; missing: string[] }> = {};
// Dutch ships with an English fallback while the catalogue is translated, so it
// is reported but does not fail `i18n:check`; the other locales remain required.
const requiredLocales = ['es', 'fr', 'de', 'pt', 'it', 'ru', 'zh', 'ja'];
for (const lang of ['nl', ...requiredLocales]) {
  const table: Record<string, string> = JSON.parse(await readFile(resolve(root, `translations/${lang}.json`), 'utf8'));
  const missing = sources.filter((key) => !table[key]);
  report[lang] = { count: missing.length, missing };
}
if (process.argv.includes('--json'))
  console.log(
    JSON.stringify({ keys: Object.fromEntries([...keys].map(([key, refs]) => [key, [...refs]])), report }, null, 2),
  );
else
  for (const [lang, { count, missing }] of Object.entries(report)) {
    console.log(`${lang}: ${count} untranslated source strings`);
    if (process.argv.includes('--list')) console.log(missing.join('\n'));
  }
if (process.argv.includes('--check') && requiredLocales.some((locale) => report[locale].count > 0))
  process.exitCode = 1;
