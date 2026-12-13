import type { SoftwareBuild } from '@heliactyl/types/software';
import { AddonError } from '../addons/catalog';
import { boundedBytes } from '../addons/server';
export const VERSION_TOKEN = /^[a-zA-Z0-9][a-zA-Z0-9.+_-]{0,79}$/;
const cache = new Map<string, { at: number; data: string }>();
async function source(url: string) {
  const old = cache.get(url);
  if (old && Date.now() - old.at < 300_000) return old.data;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Nexus-Schokr/Schokr-Panel-Next (support@altare.gg)' },
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new AddonError('The software version provider is unavailable. Please try again shortly.', 502);
  const data = (await boundedBytes(r, 4 * 1024 * 1024)).toString();
  if (cache.size >= 150) cache.delete(cache.keys().next().value!);
  cache.set(url, { at: Date.now(), data });
  return data;
}
async function json<T>(url: string): Promise<T> {
  return JSON.parse(await source(url)) as T;
}
const stableGame = /^\d+\.\d+(?:\.\d+)?$/;
const sort = (items: string[]) =>
  [...new Set(items)].toSorted((a, b) => b.localeCompare(a, undefined, { numeric: true }));
function encoded(value: string) {
  if (!VERSION_TOKEN.test(value)) throw new AddonError('Invalid version identifier.');
  return encodeURIComponent(value);
}
async function neoVersions() {
  return [
    ...(await source('https://maven.neoforged.net/releases/net/neoforged/neoforge/maven-metadata.xml')).matchAll(
      /<version>([^<]+)<\/version>/g,
    ),
  ]
    .map((match) => match[1])
    .filter((v) => VERSION_TOKEN.test(v));
}
export function neoGameVersion(build: string): string | null {
  const match = build.match(/^(\d+)\.(\d+)\./);
  if (!match) return null;
  const major = Number(match[1]);
  return major >= 26 ? `${major}.${Number(match[2])}` : `1.${major}.${Number(match[2])}`;
}
async function forgeVersions() {
  return json<Record<string, string[]>>(
    'https://files.minecraftforge.net/net/minecraftforge/forge/maven-metadata.json',
  );
}
export async function gameVersions(key: string): Promise<string[]> {
  if (key === 'paper' || key === 'velocity') {
    const data = await json<{ versions: Record<string, string[]> }>(`https://fill.papermc.io/v3/projects/${key}`);
    return sort(
      Object.values(data.versions)
        .flat()
        .filter((v) => (key === 'velocity' ? VERSION_TOKEN.test(v) : stableGame.test(v))),
    );
  }
  if (key === 'purpur')
    return sort(
      (await json<{ versions: string[] }>('https://api.purpurmc.org/v2/purpur')).versions.filter((v) =>
        stableGame.test(v),
      ),
    );
  if (key === 'fabric')
    return (await json<{ version: string; stable: boolean }[]>('https://meta.fabricmc.net/v2/versions/game'))
      .filter((v) => v.stable && stableGame.test(v.version))
      .map((v) => v.version);
  if (key === 'vanilla')
    return (
      await json<{ versions: { id: string; type: string }[] }>(
        'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
      )
    ).versions
      .filter((v) => v.type === 'release' && stableGame.test(v.id))
      .map((v) => v.id);
  if (key === 'forge') return sort(Object.keys(await forgeVersions()).filter((v) => stableGame.test(v)));
  if (key === 'neoforge')
    return sort(
      (await neoVersions()).flatMap((v) => {
        const game = neoGameVersion(v);
        return game ? [game] : [];
      }),
    );
  if (['bedrock', 'pocketmine', 'bungeecord'].includes(key)) return ['latest'];
  throw new AddonError('This software is not available for installation.', 422);
}
export async function softwareBuilds(key: string, game: string): Promise<SoftwareBuild[]> {
  encoded(game);
  let ids: string[] = [];
  if (key === 'paper' || key === 'velocity') {
    const builds = await json<{ id: number; channel: string }[]>(
      `https://fill.papermc.io/v3/projects/${key}/versions/${encoded(game)}/builds`,
    );
    const stable = builds.filter((b) => ['STABLE', 'RECOMMENDED'].includes(b.channel));
    return stable.map((b, i) => ({ id: String(b.id), label: `Build ${b.id}`, recommended: i === 0 }));
  }
  if (key === 'purpur')
    ids = (
      await json<{ builds: { all: string[] } }>(`https://api.purpurmc.org/v2/purpur/${encoded(game)}`)
    ).builds.all.toReversed();
  else if (key === 'fabric')
    ids = (
      await json<{ loader: { version: string; stable: boolean } }[]>(
        `https://meta.fabricmc.net/v2/versions/loader/${encoded(game)}`,
      )
    )
      .filter((v) => v.loader.stable)
      .map((v) => v.loader.version);
  else if (key === 'forge') ids = sort((await forgeVersions())[game] ?? []);
  else if (key === 'neoforge') ids = sort((await neoVersions()).filter((v) => neoGameVersion(v) === game));
  else if (key === 'vanilla') ids = [game];
  else if (['bedrock', 'pocketmine', 'bungeecord'].includes(key) && game === 'latest') ids = ['latest'];
  const safe = ids.filter((v) => VERSION_TOKEN.test(v));
  return safe.map((id, i) => ({ id, label: id === 'latest' ? 'Latest supported build' : id, recommended: i === 0 }));
}
