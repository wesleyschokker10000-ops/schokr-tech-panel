import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');
const readManifest = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { version: string };
const current = readManifest(resolve(root, 'package.json')).version;
const requested = process.argv.slice(2).find((value) => !value.startsWith('--')) || 'patch';
const parts = current.split('.').map(Number);
const next = requested === 'patch' ? `${parts[0]}.${parts[1]}.${parts[2] + 1}` : requested;
if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error('Use patch or a version such as 20.11.1');
const manifests = [
  resolve(root, 'package.json'),
  ...readdirSync(resolve(root, 'packages'))
    .map((name) => resolve(root, 'packages', name, 'package.json'))
    .filter(existsSync),
];
const updates = new Map<string, string>();
for (const file of manifests) {
  const manifest = readManifest(file);
  if (manifest.version !== current) throw new Error(`Version mismatch in ${file}`);
  manifest.version = next;
  updates.set(file, JSON.stringify(manifest, null, 2) + '\n');
}
const example = resolve(root, 'packages/server/config.yml.example');
updates.set(example, readFileSync(example, 'utf8').replace(`version: "${current}"`, `version: "${next}"`));
const modules = resolve(root, 'packages/server/modules');
for (const name of readdirSync(modules)) {
  const file = resolve(modules, name, 'index.ts');
  if (!existsSync(file)) continue;
  const original = readFileSync(file, 'utf8');
  const updated = original.replace(`targetVersion: '${current}'`, `targetVersion: '${next}'`);
  if (updated !== original) updates.set(file, updated);
}
console.log(`Heliactyl Next ${current} → ${next}`);
if (!process.argv.includes('--dry-run')) {
  for (const [file, contents] of updates) writeFileSync(file, contents);
  const result = spawnSync(process.execPath, ['install', '--lockfile-only', '--ignore-scripts'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status !== 0)
    throw new Error('Version files updated; lockfile refresh failed. Run bun install before committing.');
}
