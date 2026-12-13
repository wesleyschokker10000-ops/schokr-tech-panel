import { createHeliaDB } from '../db';
import type { ServerConfig } from '../../types';
import { Hono } from 'hono';
import addonsRoutes from '../modules/servers/routes/addons';
import type { AppEnv } from '../lib/hono-env';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { AddonInventory, AddonVersion } from '@heliactyl/types/addons';
import type { PteroClient } from '../lib/ptero';
import type { TenantServerRow } from '../lib/servers/queries';
import { compatible, selectedFile } from '../lib/addons/catalog';
import {
  AddonNode,
  boundedBytes,
  boundedHash,
  detectSoftware,
  inventory,
  locked,
  safeJarName,
  sha512,
  transferTimeout,
} from '../lib/addons/server';
import { buildPlan, install, uninstall } from '../lib/addons/installer';

const paper = detectSoftware('Minecraft - Paper', { MINECRAFT_VERSION: '1.21.1' })!;
const bytes = Buffer.from('PK-test-jar');
let sequence = 0;
function release(id = `v${++sequence}`, projectId = `p${++sequence}`): AddonVersion {
  return {
    id,
    projectId,
    name: id,
    number: '1.0',
    channel: 'release',
    published: new Date().toISOString(),
    gameVersions: ['1.21.1'],
    loaders: ['paper'],
    dependencies: [],
    files: [
      {
        name: `${projectId}.jar`,
        url: `https://cdn.modrinth.com/data/${id}.jar`,
        sha512: sha512(bytes),
        size: bytes.length,
        primary: true,
      },
    ],
  };
}
let fetchMock: { mockRestore: () => void } | undefined;
function mockFetch(
  handler: (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => Promise<Response>,
) {
  fetchMock = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(handler, { preconnect: () => {} }));
}
afterEach(() => {
  fetchMock?.mockRestore();
});
function fakeNode(state = 'offline', lifecycleStatus: string | null = null) {
  const files = new Map<string, Buffer>();
  const folders = new Set<string>(['plugins']);
  const log: string[] = [];
  let failRename = 0;
  let renames = 0;
  const ptero = {
    getServerLifecycle: async () => ({
      installing: lifecycleStatus === 'installing',
      transferring: lifecycleStatus === 'transferring',
      status: lifecycleStatus,
    }),
  } as unknown as PteroClient;
  const srv = { id: `server-${++sequence}`, pteroIdentifier: 'identifier' } as TenantServerRow;
  const node = new AddonNode(ptero, srv, 'https://node.test:8080', 'node-secret', srv.id);
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  const handler = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.hostname === 'cdn.modrinth.com') return new Response(new Uint8Array(bytes));
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer node-secret' });
    const path = url.pathname.split(node.uuid)[1];
    if (path === '') return json({ state, is_suspended: state === 'suspended' });
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    if (path === '/files/list-directory') {
      const dir = (url.searchParams.get('directory') ?? '').replace(/^\//, '');
      return json(
        [...files]
          .filter(([p]) => p.startsWith(dir + '/') && !p.slice(dir.length + 1).includes('/'))
          .map(([p, b]) => ({
            name: p.split('/').at(-1),
            file: true,
            symlink: false,
            size: b.length,
            modified: '2026-01-01',
          }))
          .concat(
            dir === ''
              ? [...folders].map((name) => ({ name, file: false, symlink: false, size: 0, modified: '' }))
              : [],
          ),
      );
    }
    if (path === '/files/create-directory') {
      folders.add(`${body.root === '/' ? '' : body.root + '/'}${body.name}`);
      return new Response(null, { status: 204 });
    }
    if (path === '/files/contents') {
      const file = files.get(url.searchParams.get('file')!.replace(/^\//, ''));
      return file ? new Response(new Uint8Array(file)) : json({}, 404);
    }
    if (path === '/files/write') {
      files.set(url.searchParams.get('file')!.replace(/^\//, ''), Buffer.from(body));
      return new Response(null, { status: 204 });
    }
    if (path === '/files/delete') {
      for (const name of body.files) {
        const prefix = name.replace(/^\//, '');
        for (const file of files.keys()) if (file === prefix || file.startsWith(prefix + '/')) files.delete(file);
        folders.delete(prefix);
      }
      return new Response(null, { status: 204 });
    }
    if (path === '/files/rename') {
      const { from, to } = body.files[0];
      log.push(`${from} -> ${to}`);
      ++renames;
      if (failRename && renames === failRename) return json({}, 500);
      if (!files.has(from) || files.has(to)) return json({}, 409);
      files.set(to, files.get(from)!);
      files.delete(from);
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unhandled request ${url}`);
  };
  return {
    node,
    files,
    handler,
    log,
    failAt: (n: number) => {
      failRename = n;
    },
  };
}
function known(v: AddonVersion, filename = v.files[0].name): AddonInventory {
  return {
    complete: true,
    items: [
      {
        filename,
        size: bytes.length,
        sha512: sha512(bytes),
        version: v,
        project: {
          id: v.projectId,
          slug: v.projectId,
          title: v.projectId,
          description: '',
          icon: null,
          downloads: 0,
          categories: [],
        },
      },
    ],
  };
}
function catalogMock(releases: AddonVersion[], clientOnly = false) {
  mockFetch(async (input) => {
    const url = new URL(String(input));
    const id = url.pathname.split('/').at(-1);
    if (url.pathname.includes('/version/')) {
      const v = releases.find((candidate) => candidate.id === id)!;
      return Response.json({
        id: v.id,
        project_id: v.projectId,
        name: v.name,
        version_number: v.number,
        version_type: v.channel,
        date_published: v.published,
        game_versions: v.gameVersions,
        loaders: v.loaders,
        dependencies: v.dependencies.map((d) => ({
          project_id: d.projectId,
          version_id: d.versionId,
          dependency_type: d.type,
        })),
        files: v.files.map((f) => ({
          filename: f.name,
          url: f.url,
          hashes: { sha512: f.sha512 },
          size: f.size,
          primary: f.primary,
        })),
      });
    }
    if (/\/project\/[^/]+$/.test(url.pathname))
      return Response.json({ server_side: clientOnly ? 'unsupported' : 'required' });
    throw new Error(`Unexpected catalog request ${url}`);
  });
}
describe('Minecraft add-ons', () => {
  test('route errors preserve actionable HTTP status codes and reject malformed JSON', async () => {
    const app = new Hono<AppEnv>();
    app.use('*', async (c, next) => {
      c.set('db', { client: async () => [] } as unknown as AppEnv['Variables']['db']);
      await next();
    });
    app.route('/', addonsRoutes);
    const missing = await app.request('/tenant/servers/missing/addons/environment');
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'Server not found.' });
    const malformed = await app.request('/tenant/servers/missing/addons/install', {
      method: 'POST',
      body: 'null',
      headers: { 'Content-Type': 'application/json' },
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({ error: 'Invalid request body.' });
  });
  test('persists the selected game version across fresh requests and invalidates it after startup changes', async () => {
    const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
    await db.migrate();
    try {
      await db.client`INSERT INTO users (id) VALUES ('version-user')`;
      await db.client`INSERT INTO tenants (id,name,ownerUserId,packageId) VALUES ('version-team','Test','version-user','test')`;
      await db.client`INSERT INTO servers (id,tenantId,pteroServerId,pteroIdentifier,name,eggId,dockerImage,memoryMb,diskMb,cpuPercent,locationId) VALUES ('version-server','version-team',9999,'version-ident','Server',4,'test',2048,4096,100,1)`;
      await db.client`INSERT INTO eggs (id,nestId,eggId,name,dockerImage,startup) VALUES ('version-egg',1,4,'Paper','test','java')`;
      let configured = 'latest';
      const ptero = {
        getServerStartup: async () => ({
          eggId: 4,
          environment: { MINECRAFT_VERSION: configured },
          variables: [{ key: 'MINECRAFT_VERSION', defaultValue: 'latest', serverValue: configured }],
        }),
      } as unknown as PteroClient;
      const app = new Hono<AppEnv>();
      app.use('*', async (c, next) => {
        c.set('db', db);
        c.set('ptero', ptero);
        await next();
      });
      app.route('/', addonsRoutes);
      const base = '/version-team/servers/version-server/addons';
      const initial = await (await app.request(base + '/environment')).json();
      expect(initial.software.gameVersion).toBe('26.3');
      const saved = await app.request(base + '/game-version', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameVersion: '1.21.11' }),
      });
      expect(saved.status).toBe(200);
      expect((await saved.json()).software.gameVersion).toBe('1.21.11');
      expect((await (await app.request(base + '/environment')).json()).software.gameVersion).toBe('1.21.11');
      const [stored] =
        await db.client`SELECT addonMinecraftVersion, addonStartupFingerprint FROM servers WHERE id = 'version-server'`;
      expect(stored.addonMinecraftVersion).toBe('1.21.11');
      expect(stored.addonStartupFingerprint).toHaveLength(64);
      configured = '1.20.4';
      expect((await (await app.request(base + '/environment')).json()).software.gameVersion).toBe('1.20.4');
      const invalid = await app.request(base + '/game-version', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameVersion: '../invalid' }),
      });
      expect(invalid.status).toBe(400);
    } finally {
      await db.client.close();
    }
  });
  test('detects trusted loader metadata without confusing Forge and NeoForge', () => {
    expect(paper.loaders).toEqual(['paper', 'spigot', 'bukkit']);
    expect(detectSoftware('Minecraft - NeoForge', {})?.loader).toBe('neoforge');
    expect(detectSoftware('Minecraft - Fabric', { MC_VERSION: '1.21.1' })?.kind).toBe('mods');
    for (const name of [
      'Minecraft - Vanilla Java',
      'Minecraft - Vanilla Bedrock',
      'Minecraft - Velocity',
      'Generic - Node.js',
    ])
      expect(detectSoftware(name, {})).toBeNull();
    expect(detectSoftware('Paper', { MINECRAFT_VERSION: 'latest' })?.gameVersion).toBe('26.3');
    expect(detectSoftware('Paper', {})?.gameVersion).toBe('26.3');
    expect(
      detectSoftware('Paper', { MINECRAFT_VERSION: '1.21.1' }, [
        { key: 'MINECRAFT_VERSION', defaultValue: '1.21.1', serverValue: '1.21.1' },
      ])?.gameVersion,
    ).toBe('1.21.1');
    expect(
      detectSoftware('Paper', { MINECRAFT_VERSION: '1.21.1' }, [
        { key: 'MINECRAFT_VERSION', defaultValue: 'latest', serverValue: '1.21.1' },
      ])?.gameVersion,
    ).toBe('1.21.1');
    expect(detectSoftware('Minecraft - Fabric', { MC_VERSION: 'latest' })?.gameVersion).toBe('26.3');
    expect(detectSoftware('Paper', { MINECRAFT_VERSION: 'custom-build' })?.gameVersion).toBeNull();
  });
  test('rejects traversal filenames, non-JARs, unknown CDN hosts and incompatible loaders', () => {
    for (const path of ['../evil.jar', '.hidden.jar', 'x/y.jar', 'x\\y.jar', 'test.zip'])
      expect(safeJarName(path)).toBe(false);
    const v = release();
    v.files[0].url = 'https://cdn.modrinth.com.evil.test/x.jar';
    expect(() => selectedFile(v)).toThrow('Unsupported catalog');
    expect(compatible(v, { ...paper, loaders: ['fabric'] }, '1.21.1')).toBe(false);
    expect(compatible(v, paper, '1.20.1')).toBe(false);
  });
  test('caps streamed downloads and hashes without collecting entire JARs', async () => {
    const stream = () =>
      new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.enqueue(bytes);
          controller.close();
        },
      });
    await expect(boundedBytes(new Response(stream()), bytes.length)).rejects.toThrow('exceeds');
    await expect(boundedHash(new Response(stream()), bytes.length)).rejects.toThrow('exceeds');
    expect((await boundedHash(new Response(new Uint8Array(bytes)), bytes.length)).hash).toBe(sha512(bytes));
  });
  test('locks simultaneous changes on one server and always releases the lock', async () => {
    let done!: () => void;
    const pending = locked(
      'lock-test',
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        }),
    );
    await expect(locked('lock-test', async () => {})).rejects.toThrow('already in progress');
    done();
    await pending;
    await expect(
      locked('lock-test', async () => {
        throw new Error('failed');
      }),
    ).rejects.toThrow('failed');
    await locked('lock-test', async () => {});
  });
  test('gives the reported 6.5MB upload enough time while retaining bounded metadata and transfer budgets', () => {
    expect(transferTimeout(6503217)).toBeGreaterThan(29_363);
    expect(transferTimeout(6503217)).toBeLessThanOrEqual(90_000);
    expect(transferTimeout(0)).toBe(15_000);
    expect(transferTimeout(128 * 1024 * 1024)).toBe(90_000);
  });
  test('reports upload timeouts as actionable errors and removes partial staging without changing installed JARs', async () => {
    const old = release();
    const next = release(undefined, old.projectId);
    const fake = fakeNode();
    fake.files.set('plugins/original.jar', bytes);
    mockFetch(async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith('/files/write')) {
        fake.files.set(url.searchParams.get('file')!, Buffer.from('partial'));
        throw new DOMException('Timed out', 'TimeoutError');
      }
      return fake.handler(input, init);
    });
    await expect(
      install(fake.node, paper, { versions: [next], warnings: [] }, known(old, 'original.jar')),
    ).rejects.toMatchObject({ status: 408, message: 'The transfer to this node timed out. Please try again.' });
    expect([...fake.files.keys()]).toEqual(['plugins/original.jar']);
    expect(fake.files.get('plugins/original.jar')).toEqual(bytes);
  });
  test('plans pinned dependencies and refuses to break existing pinned requirements', async () => {
    const dep = release();
    const main = release();
    main.dependencies = [{ projectId: dep.projectId, versionId: dep.id, type: 'required' }];
    catalogMock([main, dep]);
    const plan = await buildPlan(main.id, paper, '1.21.1', { items: [], complete: true });
    expect(plan.versions.map((v) => v.id)).toEqual([dep.id, main.id]);
    fetchMock?.mockRestore();
    const nextDep = release(undefined, dep.projectId);
    catalogMock([nextDep]);
    const installed = { complete: true, items: [...known(dep).items, ...known(main).items] };
    await expect(buildPlan(nextDep.id, paper, '1.21.1', installed)).rejects.toThrow('pinned dependency');
  });
  test('rejects client-only builds and incomplete inventories', async () => {
    const v = release();
    catalogMock([v], true);
    await expect(buildPlan(v.id, paper, '1.21.1', { complete: true, items: [] })).rejects.toThrow('client-only');
    await expect(buildPlan(v.id, paper, '1.21.1', { complete: false, items: [] })).rejects.toThrow('inspected');
  });
  test('verifies staged bytes, replaces renamed JARs and preserves previous files', async () => {
    const old = release();
    const next = release(undefined, old.projectId);
    const fake = fakeNode();
    fake.files.set('plugins/renamed.jar', bytes);
    mockFetch(fake.handler);
    const result = await install(fake.node, paper, { versions: [next], warnings: [] }, known(old, 'renamed.jar'));
    expect(fake.files.has('plugins/renamed.jar')).toBe(false);
    expect(fake.files.get(`plugins/${next.files[0].name}`)).toEqual(bytes);
    expect(
      [...fake.files.keys()].some((path) => path.startsWith(result.backupDirectory!) && path.endsWith('renamed.jar')),
    ).toBe(true);
  });
  test('rolls back original JARs if publication fails', async () => {
    const old = release();
    const next = release(undefined, old.projectId);
    const fake = fakeNode();
    fake.files.set(`plugins/${old.files[0].name}`, bytes);
    fake.failAt(2);
    mockFetch(fake.handler);
    await expect(install(fake.node, paper, { versions: [next], warnings: [] }, known(old))).rejects.toThrow(
      'file operation',
    );
    expect(fake.files.get(`plugins/${old.files[0].name}`)).toEqual(bytes);
    expect(fake.log.length).toBe(3);
  });
  test('allows live-server installation while protecting existing filename collisions', async () => {
    const v = release();
    const fake = fakeNode('running');
    mockFetch(fake.handler);
    await install(fake.node, paper, { versions: [v], warnings: [] }, { items: [], complete: true });
    expect(fake.files.get(`plugins/${v.files[0].name}`)).toEqual(bytes);
    fetchMock?.mockRestore();
    const offline = fakeNode();
    offline.files.set(`plugins/${v.files[0].name}`, bytes);
    mockFetch(offline.handler);
    await expect(
      install(
        offline.node,
        paper,
        { versions: [v], warnings: [] },
        {
          complete: true,
          items: [
            { filename: v.files[0].name, size: bytes.length, sha512: sha512(bytes), project: null, version: null },
          ],
        },
      ),
    ).rejects.toThrow('already exists');
    expect(offline.log).toEqual([]);
  });
  test('keeps installing, transferring and suspended servers protected', async () => {
    const v = release();
    for (const status of ['installing', 'transferring', 'suspended']) {
      const fake = fakeNode(status, status === 'suspended' ? null : status);
      mockFetch(fake.handler);
      await expect(
        install(fake.node, paper, { versions: [v], warnings: [] }, { items: [], complete: true }),
      ).rejects.toThrow(status === 'suspended' ? 'suspended' : 'operation to finish');
      expect(fake.files.size).toBe(0);
      fetchMock?.mockRestore();
    }
  });
  test('uninstall blocks required dependents and preserves unrelated configuration', async () => {
    const v = release();
    const dependent = release();
    dependent.dependencies = [{ projectId: v.projectId, versionId: null, type: 'required' }];
    const fake = fakeNode('running');
    fake.files.set(`plugins/${v.files[0].name}`, bytes);
    fake.files.set('plugins/config.yml', Buffer.from('config'));
    mockFetch(fake.handler);
    const list = { complete: true, items: [...known(v).items, ...known(dependent).items] };
    await expect(uninstall(fake.node, paper, list, v.files[0].name)).rejects.toThrow('dependent add-ons');
    const result = await uninstall(fake.node, paper, known(v), v.files[0].name);
    expect(fake.files.has(`plugins/${v.files[0].name}`)).toBe(false);
    expect(fake.files.get('plugins/config.yml')?.toString()).toBe('config');
    expect(fake.files.get(`${result.backupDirectory}/${v.files[0].name}`)).toEqual(bytes);
  });
  test('inventory does not follow symlinks and reports unrecognized files honestly', async () => {
    const fake = fakeNode();
    fake.files.set('plugins/custom.jar', bytes);
    mockFetch(async (input, init) => {
      if (String(input).includes('api.modrinth.com')) return Response.json({});
      if (String(input).includes('list-directory'))
        return Response.json([
          { name: 'custom.jar', file: true, symlink: false, size: bytes.length, modified: '' },
          { name: 'symlink.jar', file: true, symlink: true, size: bytes.length, modified: '' },
        ]);
      return fake.handler(input, init);
    });
    const result = await inventory(fake.node, paper);
    expect(result.items).toHaveLength(1);
    expect(result.complete).toBe(true);
    expect(result.items[0].sha512).toBe(sha512(bytes));
    expect(result.items[0].project).toBeNull();
  });
});
