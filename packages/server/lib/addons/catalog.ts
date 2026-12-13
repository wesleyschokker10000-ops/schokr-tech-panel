import type { AddonProject, AddonSoftware, AddonVersion } from '@heliactyl/types/addons';

export class AddonError extends Error {
  constructor(
    message: string,
    public status: 400 | 404 | 408 | 409 | 422 | 429 | 502 = 400,
  ) {
    super(message);
  }
}
const root = 'https://api.modrinth.com/v2';
const cache = new Map<string, { at: number; value: unknown }>();
export async function catalog<T>(path: string, body?: unknown): Promise<T> {
  const key = path + (body ? JSON.stringify(body) : '');
  const old = cache.get(key);
  if (old && Date.now() - old.at < 120_000) return old.value as T;
  const response = await fetch(root + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'User-Agent': 'Nexus-Schokr/Schokr-Panel-Next (support@altare.gg)', 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok)
    throw new AddonError(
      response.status === 429 ? 'The catalog is busy. Please try again shortly.' : 'The add-on catalog is unavailable.',
      response.status === 429 ? 429 : 502,
    );
  const value: unknown = await response.json();
  if (cache.size >= 1000) cache.delete(cache.keys().next().value!);
  cache.set(key, { at: Date.now(), value });
  return value as T;
}
export function catalogId(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw new AddonError('Invalid catalog identifier.');
  return encodeURIComponent(id);
}
export function project(raw: Record<string, unknown>): AddonProject {
  const icon =
    typeof raw.icon_url === 'string' && raw.icon_url.startsWith('https://cdn.modrinth.com/') ? raw.icon_url : null;
  return {
    id: String(raw.project_id ?? raw.id),
    slug: String(raw.slug ?? ''),
    title: String(raw.title ?? ''),
    description: String(raw.description ?? ''),
    icon,
    author: typeof raw.author === 'string' ? raw.author : undefined,
    downloads: Number(raw.downloads ?? 0),
    categories: Array.isArray(raw.categories) ? raw.categories.map(String) : [],
  };
}
export function version(raw: Record<string, unknown>): AddonVersion {
  const files = (raw.files ?? []) as {
    filename: string;
    url: string;
    hashes: { sha512: string };
    size: number;
    primary: boolean;
  }[];
  const dependencies = (raw.dependencies ?? []) as {
    project_id: string | null;
    version_id: string | null;
    dependency_type: string;
  }[];
  return {
    id: String(raw.id),
    projectId: String(raw.project_id),
    name: String(raw.name),
    number: String(raw.version_number),
    channel: String(raw.version_type),
    published: String(raw.date_published),
    gameVersions: (raw.game_versions as string[]) ?? [],
    loaders: (raw.loaders as string[]) ?? [],
    dependencies: dependencies.map((d) => ({
      projectId: d.project_id,
      versionId: d.version_id,
      type: d.dependency_type,
    })),
    files: files.map((f) => ({
      name: f.filename,
      url: f.url,
      sha512: f.hashes.sha512,
      size: f.size,
      primary: f.primary,
    })),
  };
}
export function compatible(v: AddonVersion, sw: AddonSoftware, gameVersion: string) {
  return v.gameVersions.includes(gameVersion) && v.loaders.some((l) => sw.loaders.includes(l));
}
export async function versions(id: string, sw: AddonSoftware, gameVersion: string) {
  const q = new URLSearchParams({ loaders: JSON.stringify(sw.loaders), game_versions: JSON.stringify([gameVersion]) });
  return (await catalog<Record<string, unknown>[]>(`/project/${catalogId(id)}/version?${q}`))
    .map(version)
    .filter((v) => compatible(v, sw, gameVersion));
}
export async function getVersion(id: string) {
  return version(await catalog<Record<string, unknown>>(`/version/${catalogId(id)}`));
}
export function selectedFile(v: AddonVersion) {
  const jars = v.files.filter(
    (f) =>
      /^[\w .()+-]+\.jar$/i.test(f.name) &&
      f.name.length <= 180 &&
      f.size > 0 &&
      f.size <= 128 * 1024 * 1024 &&
      /^[a-f0-9]{128}$/.test(f.sha512),
  );
  const f = jars.find((candidate) => candidate.primary) ?? (jars.length === 1 ? jars[0] : undefined);
  if (!f) throw new AddonError(`No supported server JAR is available for ${v.name}.`, 422);
  const url = new URL(f.url);
  if (url.protocol !== 'https:' || url.hostname !== 'cdn.modrinth.com' || url.port || url.username || url.password)
    throw new AddonError('Unsupported catalog download address.', 422);
  return f;
}
