import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { createHeliaDB } from '../db';
import type { ServerConfig } from '../../types';
import type { PteroClient, ServerStartupConfig } from '../lib/ptero';
import {
  choice,
  eggEnvironment,
  javaImage,
  minecraftKey,
  softwareChoices,
  type SoftwareEgg,
} from '../lib/software/detection';
import { gameVersions, neoGameVersion, softwareBuilds } from '../lib/software/providers';
import { installSoftware, softwareContext, softwareSettings } from '../lib/software/service';
import { getTenantServer } from '../lib/servers/queries';
import { startupFingerprint } from '../lib/addons/server';
const paper: SoftwareEgg = {
  eggId: 4,
  name: 'Minecraft - Paper',
  dockerImage: 'ghcr.io/pterodactyl/yolks:java_25',
  startup: 'java -jar {{SERVER_JARFILE}}',
  environment: { MINECRAFT_VERSION: 'latest', BUILD_NUMBER: 'latest', SERVER_JARFILE: 'server.jar', DL_PATH: '' },
};
const fabric: SoftwareEgg = {
  eggId: 17,
  name: 'Minecraft - Fabric',
  dockerImage: 'ghcr.io/pelican-eggs/yolks:java_25',
  startup: 'java -jar {{SERVER_JARFILE}}',
  environment: {
    MC_VERSION: 'latest',
    LOADER_VERSION: 'latest',
    FABRIC_VERSION: 'latest',
    SERVER_JARFILE: 'server.jar',
  },
};
const bedrock: SoftwareEgg = {
  eggId: 15,
  name: 'Minecraft - Vanilla Bedrock',
  dockerImage: 'debian',
  startup: './bedrock_server',
  environment: { BEDROCK_VERSION: 'latest' },
};
let fetchMock: { mockRestore: () => void } | undefined;
afterEach(() => fetchMock?.mockRestore());
function metadata() {
  fetchMock = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: Parameters<typeof fetch>[0]) => {
        const url = String(input);
        if (url.endsWith('/v3/projects/paper'))
          return Response.json({ versions: { '26.3': ['26.3', '26.3-rc-3'], '1.21': ['1.21.1'] } });
        if (url.includes('/v3/projects/paper/versions/26.3/builds'))
          return Response.json([
            { id: 15, channel: 'EXPERIMENTAL' },
            { id: 14, channel: 'STABLE' },
          ]);
        if (url.endsWith('/versions/game'))
          return Response.json([
            { version: '26.3', stable: true },
            { version: '26.4-snapshot-5', stable: false },
            { version: '1.21.1', stable: true },
          ]);
        if (url.includes('/versions/loader/'))
          return Response.json([
            { loader: { version: '0.19.0', stable: false } },
            { loader: { version: '0.18.0', stable: true } },
          ]);
        if (url.endsWith('/forge/maven-metadata.json'))
          return Response.json({ '1.21.1': ['1.21.1-52.0.0', '1.21.1-52.1.5'] });
        if (url.endsWith('/neoforge/maven-metadata.xml'))
          return new Response(
            '<metadata><versions><version>21.1.1</version><version>26.3.0.95</version></versions></metadata>',
          );
        throw Error('Unexpected metadata URL ' + url);
      },
      { preconnect: () => {} },
    ),
  );
}
async function setup() {
  const db = await createHeliaDB({ database: { url: 'sqlite://:memory:' } } as ServerConfig);
  await db.migrate();
  await db.client`INSERT INTO users (id) VALUES ('software-user')`;
  await db.client`INSERT INTO tenants (id,name,ownerUserId,packageId) VALUES ('software-team','Test','software-user','test')`;
  await db.client`INSERT INTO servers (id,tenantId,pteroServerId,pteroIdentifier,name,eggId,dockerImage,memoryMb,diskMb,cpuPercent,locationId) VALUES ('software-server','software-team',400,'software-ident','Server',4,'ghcr.io/pterodactyl/yolks:java_25',2048,4096,100,1)`;
  for (const egg of [paper, fabric, bedrock])
    await db.client`INSERT INTO eggs (id,nestId,eggId,name,dockerImage,startup,environment) VALUES (${String(egg.eggId)},1,${egg.eggId},${egg.name},${egg.dockerImage},${egg.startup},${JSON.stringify(egg.environment)})`;
  let startup = {
    eggId: 4,
    startup: paper.startup,
    dockerImage: paper.dockerImage,
    environment: eggEnvironment(paper),
    variables: [],
    raw: {},
  } as ServerStartupConfig;
  let updates = 0;
  let reinstalls = 0;
  let busy = false;
  let failUpdate = false;
  let failInstall = false;
  const ptero = {
    getServerStartup: async () => startup,
    getServerLifecycle: async () => ({ status: busy ? 'installing' : null, installing: busy, transferring: false }),
    updateServerStartup: async (_id: number, payload: Parameters<PteroClient['updateServerStartup']>[1]) => {
      if (failUpdate) throw Error('Panel rejected startup');
      ++updates;
      startup = {
        ...startup,
        eggId: payload.eggId ?? startup.eggId,
        startup: payload.startup ?? startup.startup,
        dockerImage: payload.image ?? startup.dockerImage,
        environment: payload.environment ?? startup.environment,
      };
    },
    reinstallServerByIdentifier: async () => {
      ++reinstalls;
      if (failInstall) throw Error('Disconnected');
    },
  } as unknown as PteroClient;
  return {
    db,
    ptero,
    get startup() {
      return startup;
    },
    get updates() {
      return updates;
    },
    get reinstalls() {
      return reinstalls;
    },
    setBusy: () => {
      busy = true;
    },
    setUpdateFailure: () => {
      failUpdate = true;
    },
    setInstallFailure: () => {
      failInstall = true;
    },
  };
}
describe('Minecraft software', () => {
  test('detects Java, Bedrock and proxies from egg metadata and deduplicates within editions', () => {
    expect(minecraftKey('Minecraft - Vanilla Java')).toBe('vanilla');
    expect(minecraftKey('Minecraft - NeoForge')).toBe('neoforge');
    expect(minecraftKey('Minecraft - Sponge')).toBe('java-other');
    expect(minecraftKey('Rust')).toBeNull();
    expect(choice(bedrock)?.edition).toBe('bedrock');
    expect(minecraftKey('Minecraft - Velocity')).toBe('velocity');
    expect(softwareChoices([paper, { ...paper, eggId: 25 }, fabric, bedrock], paper).map((c) => c.eggId)).toEqual([
      4, 17,
    ]);
    expect(softwareChoices([paper, fabric, bedrock], bedrock).map((c) => c.key)).toEqual(['bedrock']);
  });
  test('selects appropriate Java runtime images and pins version/loader settings', () => {
    expect(javaImage(paper.dockerImage, '26.3', 'paper')).toEndWith(':java_25');
    expect(javaImage(paper.dockerImage, '1.20.1', 'paper')).toEndWith(':java_21');
    expect(javaImage(paper.dockerImage, '1.16.5', 'paper')).toEndWith(':java_16');
    expect(javaImage(paper.dockerImage, '1.12.2', 'forge')).toEndWith(':java_8');
    const settings = softwareSettings(fabric, '26.3', '0.18.0');
    expect(settings.environment).toMatchObject({ MC_VERSION: '26.3', LOADER_VERSION: '0.18.0' });
    expect(settings.eggId).toBe(17);
    expect(settings.environment).not.toHaveProperty('DL_PATH');
    expect(
      softwareSettings({ ...paper, environment: JSON.stringify(paper.environment) }, '26.3', '14').environment,
    ).toMatchObject({ MINECRAFT_VERSION: '26.3', BUILD_NUMBER: '14', DL_PATH: '' });
  });
  test('uses official compatibility lists and refuses experimental Paper builds', async () => {
    metadata();
    expect(await gameVersions('paper')).toEqual(['26.3', '1.21.1']);
    expect((await softwareBuilds('paper', '26.3')).map((b) => b.id)).toEqual(['14']);
    expect(await gameVersions('fabric')).toEqual(['26.3', '1.21.1']);
    expect((await softwareBuilds('fabric', '26.3')).map((b) => b.id)).toEqual(['0.18.0']);
    expect((await softwareBuilds('forge', '1.21.1'))[0].id).toBe('1.21.1-52.1.5');
    expect(neoGameVersion('26.3.0.95')).toBe('26.3');
    expect(neoGameVersion('21.1.172')).toBe('1.21.1');
    expect(await gameVersions('neoforge')).toEqual(['26.3', '1.21.1']);
  });
  test('does not contact the panel for non-Minecraft servers', async () => {
    const state = await setup();
    try {
      await state.db.client`UPDATE eggs SET name = 'Rust' WHERE eggId = 4`;
      const srv = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      const unreachable = {
        getServerStartup: async () => {
          throw new Error('Panel should not be called');
        },
      } as unknown as PteroClient;
      expect((await softwareContext(state.db.client, unreachable, srv)).overview.minecraft).toBe(false);
    } finally {
      await state.db.client.close();
    }
  });
  test('switches the actual egg and synchronizes add-on preferences', async () => {
    metadata();
    const state = await setup();
    try {
      const srv = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      const ctx = await softwareContext(state.db.client, state.ptero, srv);
      await installSoftware(state.db.client, state.ptero, srv, {
        key: 'fabric',
        gameVersion: '26.3',
        build: '0.18.0',
        fingerprint: ctx.overview.fingerprint,
      });
      expect(state.updates).toBe(1);
      expect(state.reinstalls).toBe(1);
      const refreshed = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      expect(refreshed.eggId).toBe(17);
      expect(refreshed.addonMinecraftVersion).toBe('26.3');
      expect(refreshed.addonStartupFingerprint).toBe(startupFingerprint(state.startup, fabric.name));
      const overview = (await softwareContext(state.db.client, state.ptero, refreshed)).overview;
      expect(overview.addons?.kind).toBe('mods');
      expect(overview.addons?.loader).toBe('fabric');
      expect(overview.current?.gameVersion).toBe('26.3');
    } finally {
      await state.db.client.close();
    }
  });
  test('does not reinstall when the panel silently ignores the selected version', async () => {
    metadata();
    const state = await setup();
    try {
      const srv = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      const ctx = await softwareContext(state.db.client, state.ptero, srv);
      state.ptero.updateServerStartup = async () => {};
      await expect(
        installSoftware(state.db.client, state.ptero, srv, {
          key: 'fabric',
          gameVersion: '26.3',
          build: '0.18.0',
          fingerprint: ctx.overview.fingerprint,
        }),
      ).rejects.toThrow('did not retain');
      expect(state.reinstalls).toBe(0);
      expect((await getTenantServer(state.db.client, 'software-team', 'software-server'))?.eggId).toBe(4);
    } finally {
      await state.db.client.close();
    }
  });
  test('rejects stale confirmation, foreign-edition software, invalid releases and busy servers before writes', async () => {
    metadata();
    const state = await setup();
    try {
      const srv = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      const ctx = await softwareContext(state.db.client, state.ptero, srv);
      const selection = { key: 'fabric', gameVersion: '26.3', build: '0.18.0', fingerprint: ctx.overview.fingerprint };
      await expect(
        installSoftware(state.db.client, state.ptero, srv, { ...selection, fingerprint: 'a'.repeat(64) }),
      ).rejects.toThrow('settings changed');
      await expect(
        installSoftware(state.db.client, state.ptero, srv, { ...selection, key: 'bedrock' }),
      ).rejects.toThrow('edition');
      await expect(
        installSoftware(state.db.client, state.ptero, srv, { ...selection, gameVersion: '../bad' }),
      ).rejects.toThrow('not supported');
      await expect(
        installSoftware(state.db.client, state.ptero, srv, { ...selection, build: '0.19.0' }),
      ).rejects.toThrow('build is not available');
      state.setBusy();
      await expect(installSoftware(state.db.client, state.ptero, srv, selection)).rejects.toThrow(
        'operation to finish',
      );
      expect(state.updates).toBe(0);
    } finally {
      await state.db.client.close();
    }
  });
  test('preserves local metadata when startup is rejected and reports uncertain reinstall acceptance accurately', async () => {
    metadata();
    const state = await setup();
    try {
      const srv = (await getTenantServer(state.db.client, 'software-team', 'software-server'))!;
      const ctx = await softwareContext(state.db.client, state.ptero, srv);
      const selection = { key: 'fabric', gameVersion: '26.3', build: '0.18.0', fingerprint: ctx.overview.fingerprint };
      state.setUpdateFailure();
      await expect(installSoftware(state.db.client, state.ptero, srv, selection)).rejects.toThrow('Panel rejected');
      expect((await getTenantServer(state.db.client, 'software-team', 'software-server'))?.eggId).toBe(4);
    } finally {
      await state.db.client.close();
    }
    const next = await setup();
    try {
      const srv = (await getTenantServer(next.db.client, 'software-team', 'software-server'))!;
      const ctx = await softwareContext(next.db.client, next.ptero, srv);
      next.setInstallFailure();
      await expect(
        installSoftware(next.db.client, next.ptero, srv, {
          key: 'fabric',
          gameVersion: '26.3',
          build: '0.18.0',
          fingerprint: ctx.overview.fingerprint,
        }),
      ).rejects.toThrow('settings were saved');
      expect((await getTenantServer(next.db.client, 'software-team', 'software-server'))?.eggId).toBe(17);
    } finally {
      await next.db.client.close();
    }
  });
});
