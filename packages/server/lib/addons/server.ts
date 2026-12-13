import { createHash, randomUUID } from 'node:crypto';
import type { AddonEnvironment, AddonInventory, AddonSoftware } from '@heliactyl/types/addons';
import type { PteroClient } from '../ptero';
import type { ServerStartupConfig, ServerStartupVariable, PteroServerAttributes } from '../ptero/types';
import type { TenantServerRow } from '../servers/queries';
import { AddonError, catalog, project, version } from './catalog';

export const GAME_VERSION = /^\d+\.\d+(?:\.\d+)?(?:-(?:pre|rc)\d+)?$/;
export const LATEST_MINECRAFT_VERSION = '26.3';
export function detectSoftware(
  name: string,
  env: Record<string, string>,
  variables: Pick<ServerStartupVariable, 'key' | 'defaultValue' | 'serverValue'>[] = [],
): AddonSoftware | null {
  // Only trusted egg metadata and known loader settings, never a user's server name.
  const text = `${name} ${env.SERVER_TYPE ?? ''} ${env.TYPE ?? ''}`.toLowerCase();
  let loader = '';
  for (const candidate of ['neoforge', 'fabric', 'forge', 'purpur', 'paper', 'spigot', 'bukkit']) {
    if (new RegExp(`\\b${candidate}\\b`).test(text)) {
      loader = candidate;
      break;
    }
  }
  if (!loader || /bedrock|pocketmine|proxy|velocity|bungeecord/.test(text)) return null;
  const kind = ['fabric', 'forge', 'neoforge'].includes(loader) ? 'mods' : 'plugins';
  const loaders =
    kind === 'mods'
      ? [loader]
      : loader === 'purpur' || loader === 'paper'
        ? ['paper', 'spigot', 'bukkit']
        : loader === 'spigot'
          ? ['spigot', 'bukkit']
          : ['bukkit'];
  const settings = ['MINECRAFT_VERSION', 'MC_VERSION', 'MC_VER'].map((key) => {
    const variable = variables.find((v) => v.key === key);
    return { value: (env[key] ?? variable?.serverValue ?? '').trim(), defaultValue: variable?.defaultValue.trim() };
  });
  const pinned = settings.find((setting) => GAME_VERSION.test(setting.value));
  // Explicit numeric versions remain authoritative, even if they match an egg
  // default. Only an unpinned/latest value should resolve to the latest release.
  const gameVersion = pinned
    ? pinned.value
    : settings.every((setting) => !setting.value || setting.value.toLowerCase() === 'latest')
      ? LATEST_MINECRAFT_VERSION
      : null;
  return {
    kind,
    loader,
    loaders,
    label: loader === 'neoforge' ? 'NeoForge' : loader[0].toUpperCase() + loader.slice(1),
    gameVersion,
  };
}
export async function boundedBytes(response: Response, max: number) {
  if (!response.ok || !response.body) throw new AddonError('Unable to read the JAR file.', 502);
  if (Number(response.headers.get('content-length')) > max) {
    await response.body.cancel();
    throw new AddonError('This file exceeds the supported size.', 422);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw new AddonError('This file exceeds the supported size.', 422);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return Buffer.concat(chunks, size);
}
export async function boundedHash(response: Response, max: number) {
  if (!response.ok || !response.body) throw new AddonError('Unable to read the JAR file.', 502);
  const reader = response.body.getReader();
  const hash = createHash('sha512');
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) throw new AddonError('File changed or exceeds the supported size.', 422);
      hash.update(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  return { hash: hash.digest('hex'), size };
}
export function safeJarName(name: string) {
  return /^[\w .()+-]+\.jar$/i.test(name) && !name.startsWith('.') && name.length <= 180;
}
export function sha512(bytes: Uint8Array) {
  return createHash('sha512').update(bytes).digest('hex');
}
// File transfers need a size-aware budget over distant or congested node links.
// Keep normal metadata calls short; never make a transfer unbounded.
export function transferTimeout(bytes: number) {
  return Math.min(90_000, Math.max(15_000, 15_000 + Math.ceil(bytes / (64 * 1024)) * 1000));
}
export class AddonNode {
  constructor(
    readonly ptero: PteroClient,
    readonly srv: TenantServerRow,
    readonly baseUrl: string,
    private token: string,
    readonly uuid: string,
  ) {}
  static async connect(ptero: PteroClient, srv: TenantServerRow) {
    const details = await ptero.getServerDetails(srv.pteroServerId);
    const raw = details.raw as { attributes?: PteroServerAttributes; data?: { attributes?: PteroServerAttributes } };
    const attrs = raw?.attributes ?? raw?.data?.attributes;
    if (!attrs?.uuid || !attrs.node) throw new AddonError('The server node is unavailable.', 502);
    const connection = await ptero.getNodeConnection(Number(attrs.node));
    return new AddonNode(ptero, srv, connection.baseUrl, connection.token, attrs.uuid);
  }
  async request(path: string, body?: unknown, method?: string, timeoutMs = 15_000) {
    const binary = body instanceof Uint8Array;
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/servers/${encodeURIComponent(this.uuid)}${path}`, {
        method: method ?? (body ? 'POST' : 'GET'),
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body ? { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' } : {}),
        },
        ...(body ? { body: binary ? (body as BodyInit) : JSON.stringify(body) } : {}),
        redirect: 'error',
        signal: AbortSignal.timeout(binary ? transferTimeout(body.byteLength) : timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
        throw new AddonError('The transfer to this node timed out. Please try again.', 408);
      throw error;
    }
    return res;
  }
  async command(path: string, body: unknown, method?: string) {
    const r = await this.request(path, body, method);
    if (!r.ok) throw new AddonError(`The node could not complete the file operation (${r.status}).`, 502);
    await r.body?.cancel();
  }
  async list(
    directory: string,
  ): Promise<{ name: string; size: number; file: boolean; symlink: boolean; modified: string }[]> {
    const r = await this.request(`/files/list-directory?directory=${encodeURIComponent(directory)}`);
    if (r.status === 404) return [];
    if (!r.ok) throw new AddonError('Could not read the server directory.', 502);
    return r.json();
  }
  async read(path: string, max: number) {
    return boundedBytes(await this.request(`/files/contents?file=${encodeURIComponent(path)}`), max);
  }
  async hash(path: string, max: number) {
    try {
      return await boundedHash(
        await this.request(
          `/files/contents?file=${encodeURIComponent(path)}`,
          undefined,
          undefined,
          transferTimeout(max),
        ),
        max,
      );
    } catch (error) {
      if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError'))
        throw new AddonError('The transfer to this node timed out. Please try again.', 408);
      throw error;
    }
  }
  async mkdir(root: string, name: string) {
    await this.command('/files/create-directory', { root, name });
  }
  async rename(from: string, to: string) {
    await this.command('/files/rename', { root: '/', files: [{ from, to }] }, 'PUT');
  }
  async remove(path: string) {
    await this.command('/files/delete', { root: '/', files: [path] });
  }
  async readyForChanges() {
    const lifecycle = await this.ptero.getServerLifecycle(this.srv.pteroIdentifier);
    if (lifecycle.installing || lifecycle.transferring || lifecycle.status)
      throw new AddonError('Wait for the server operation to finish first.', 409);
    const response = await this.request('');
    if (!response.ok) throw new AddonError('Could not check the server state.', 502);
    const data = (await response.json()) as { is_suspended?: boolean };
    if (data.is_suspended) throw new AddonError('Add-ons cannot be changed while the server is suspended.', 409);
  }
}
export function startupFingerprint(startup: ServerStartupConfig, eggName: string) {
  const keys = ['MINECRAFT_VERSION', 'MC_VERSION', 'MC_VER', 'SERVER_TYPE', 'TYPE'];
  return createHash('sha256')
    .update(JSON.stringify([eggName, startup.eggId, ...keys.map((key) => startup.environment[key] ?? '')]))
    .digest('hex');
}
export function applySavedVersion(
  sw: AddonSoftware | null,
  srv: Pick<TenantServerRow, 'addonMinecraftVersion' | 'addonStartupFingerprint'>,
  fingerprint: string,
) {
  if (
    sw &&
    srv.addonStartupFingerprint === fingerprint &&
    srv.addonMinecraftVersion &&
    GAME_VERSION.test(srv.addonMinecraftVersion)
  ) {
    return { ...sw, gameVersion: srv.addonMinecraftVersion };
  }
  return sw;
}
const environments = new Map<number, { signature: string; at: number; software: AddonSoftware | null }>();
export async function environment(
  ptero: PteroClient,
  srv: TenantServerRow,
  eggName: string,
): Promise<AddonEnvironment & { startupFingerprint: string }> {
  const startup = await ptero.getServerStartup(srv.pteroServerId);
  const fingerprint = startupFingerprint(startup, eggName);
  const sw = applySavedVersion(detectSoftware(eggName, startup.environment, startup.variables), srv, fingerprint);
  const signature = JSON.stringify(sw);
  const cached = environments.get(srv.pteroServerId);
  if (cached?.signature === signature && Date.now() - cached.at < 30_000)
    return { software: cached.software, state: 'unknown', startupFingerprint: fingerprint };
  if (sw && !sw.gameVersion) {
    try {
      const node = await AddonNode.connect(ptero, srv);
      if (sw.kind === 'plugins') {
        const history = JSON.parse((await node.read('/version_history.json', 64 * 1024)).toString()) as {
          currentVersion?: string;
        };
        const value = history.currentVersion ?? '';
        const match = value.match(/\(MC: (\d+\.\d+(?:\.\d+)?)\)/) ?? value.match(/^(\d+\.\d+(?:\.\d+)?)(?:-|$)/);
        if (match && GAME_VERSION.test(match[1])) sw.gameVersion = match[1];
      } else {
        const r = await node.request('/logs?size=300');
        if (r.ok) {
          const { data } = (await r.json()) as { data?: string[] };
          const text = Array.isArray(data) ? data.join('\n') : '';
          const matches = [
            ...text.matchAll(/(?:Starting minecraft server version |Loading Minecraft )(\d+\.\d+(?:\.\d+)?)/gi),
          ];
          const last = matches.at(-1);
          if (last && GAME_VERSION.test(last[1])) sw.gameVersion = last[1];
        }
      }
    } catch {
      /* Unknown versions require an explicit user selection; never guess latest. */
    }
  }
  if (environments.size >= 1000) environments.delete(environments.keys().next().value!);
  environments.set(srv.pteroServerId, { signature, at: Date.now(), software: sw });
  return { software: sw, state: 'unknown', startupFingerprint: fingerprint };
}
const fingerprints = new Map<string, { at: number; hash: string }>();
export function clearFingerprints(node: AddonNode) {
  for (const key of fingerprints.keys()) if (key.startsWith(`${node.uuid}:`)) fingerprints.delete(key);
}
export async function inventory(node: AddonNode, sw: AddonSoftware): Promise<AddonInventory> {
  const entries = (await node.list(`/${sw.kind}`)).filter((f) => f.file && !f.symlink && safeJarName(f.name));
  if (entries.length > 500)
    throw new AddonError('More than 500 JARs were found. Manage this directory through Files.', 422);
  let budget = 512 * 1024 * 1024;
  let cursor = 0;
  const items: AddonInventory['items'] = Array.from({ length: entries.length }) as AddonInventory['items'];
  await Promise.all(
    Array.from({ length: Math.min(4, entries.length) }, async () => {
      while (cursor < entries.length) {
        const i = cursor++;
        const f = entries[i];
        const item = {
          filename: f.name,
          size: f.size,
          sha512: null,
          project: null,
          version: null,
        } as AddonInventory['items'][number];
        items[i] = item;
        try {
          const key = `${node.uuid}:${node.baseUrl}:${sw.kind}:${f.name}:${f.size}:${f.modified}`;
          const hit = fingerprints.get(key);
          if (hit && Date.now() - hit.at < 60_000) item.sha512 = hit.hash;
          else {
            budget -= f.size;
            if (budget < 0 || f.size > 128 * 1024 * 1024)
              throw new AddonError('Scan size limit reached; manage this file through Files.', 422);
            const inspected = await node.hash(`/${sw.kind}/${f.name}`, Math.min(f.size, 128 * 1024 * 1024));
            if (inspected.size !== f.size) throw new AddonError('File changed while scanning. Refresh and retry.', 409);
            item.sha512 = inspected.hash;
            if (fingerprints.size > 5000) fingerprints.delete(fingerprints.keys().next().value!);
            fingerprints.set(key, { at: Date.now(), hash: item.sha512 });
          }
        } catch (error) {
          item.error = error instanceof AddonError ? error.message : 'Unable to inspect this file.';
        }
      }
    }),
  );
  const hashes = items.flatMap((i) => (i.sha512 ? [i.sha512] : []));
  if (hashes.length) {
    const matches = await catalog<Record<string, Record<string, unknown>>>('/version_files', {
      hashes,
      algorithm: 'sha512',
    });
    const ids = [...new Set(Object.values(matches).map((v) => String(v.project_id)))];
    const projects = ids.length
      ? await catalog<Record<string, unknown>[]>(`/projects?ids=${encodeURIComponent(JSON.stringify(ids))}`)
      : [];
    const byId = new Map(
      projects.map((p) => {
        const normal = project(p);
        return [normal.id, normal] as const;
      }),
    );
    for (const item of items) {
      const match = item.sha512 ? matches[item.sha512] : null;
      if (match) {
        item.version = version(match);
        item.project = byId.get(item.version.projectId) ?? null;
      }
    }
  }
  return { items, complete: items.every((i) => !i.error) };
}
const locks = new Set<string>();
export async function locked<T>(id: string, fn: () => Promise<T>) {
  if (locks.has(id)) throw new AddonError('An add-on change is already in progress. Please wait.', 409);
  locks.add(id);
  try {
    return await fn();
  } finally {
    locks.delete(id);
  }
}
export function operationDirectory() {
  return `.altare-addons-${randomUUID()}`;
}
