import { createHash } from 'node:crypto';
import type { SoftwareOverview, SoftwareSelection } from '@heliactyl/types/software';
import type { HeliaDBClient } from '../../db';
import type { PteroClient, ServerStartupConfig } from '../ptero';
import type { TenantServerRow } from '../servers/queries';
import { AddonError } from '../addons/catalog';
import {
  applySavedVersion,
  detectSoftware,
  GAME_VERSION,
  LATEST_MINECRAFT_VERSION,
  locked,
  startupFingerprint,
} from '../addons/server';
import { choice, eggEnvironment, javaImage, softwareChoices, type SoftwareEgg } from './detection';
import { gameVersions, softwareBuilds } from './providers';
export function softwareFingerprint(startup: ServerStartupConfig) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        startup.eggId,
        startup.startup,
        startup.dockerImage,
        Object.entries(startup.environment).toSorted(([a], [b]) => a.localeCompare(b)),
      ]),
    )
    .digest('hex');
}
export async function softwareContext(client: HeliaDBClient, ptero: PteroClient, srv: TenantServerRow) {
  const eggs =
    (await client`SELECT eggId,name,dockerImage,startup,environment FROM eggs ORDER BY eggId`) as SoftwareEgg[];
  const currentEgg = eggs.find((e) => Number(e.eggId) === Number(srv.eggId));
  const current = currentEgg ? choice(currentEgg) : null;
  if (!currentEgg || !current)
    return {
      overview: { minecraft: false, current: null, choices: [], addons: null, fingerprint: '' } as SoftwareOverview,
      eggs,
      startup: null,
    };
  const startup = await ptero.getServerStartup(srv.pteroServerId);
  const fingerprint = softwareFingerprint(startup);
  const addons = applySavedVersion(
    detectSoftware(currentEgg.name, startup.environment, startup.variables),
    srv,
    startupFingerprint(startup, currentEgg.name),
  );
  const env = startup.environment;
  const configured = [
    env.MINECRAFT_VERSION,
    env.MC_VERSION,
    env.MC_VER,
    env.VANILLA_VERSION,
    env.BEDROCK_VERSION,
    env.VELOCITY_VERSION,
    env.SPONGE_VERSION,
  ].find((v) => v && v !== 'latest');
  const gameVersion = configured ?? (current.edition === 'java' ? LATEST_MINECRAFT_VERSION : 'latest');
  const build = env.BUILD_NUMBER || env.LOADER_VERSION || env.NEOFORGE_VERSION || env.FORGE_VERSION || null;
  return {
    overview: {
      minecraft: true,
      current: { ...current, gameVersion, build },
      choices: softwareChoices(eggs, currentEgg),
      addons,
      fingerprint,
    },
    eggs,
    startup,
  };
}
export function softwareSettings(egg: SoftwareEgg, game: string, build: string) {
  const current = choice(egg);
  if (!current) throw new AddonError('Invalid Minecraft software.', 422);
  const environment = eggEnvironment(egg);
  const set = (key: string, value: string) => {
    if (!(key in environment)) throw new AddonError(`The ${current.label} installer does not expose ${key}.`, 422);
    environment[key] = value;
  };
  switch (current.key) {
    case 'paper':
    case 'purpur':
      set('MINECRAFT_VERSION', game);
      set('BUILD_NUMBER', build);
      if ('DL_PATH' in environment) environment.DL_PATH = '';
      break;
    case 'vanilla':
      set('VANILLA_VERSION', game);
      break;
    case 'fabric':
      set('MC_VERSION', game);
      set('LOADER_VERSION', build);
      break;
    case 'forge':
      set('MC_VERSION', game);
      set('FORGE_VERSION', build);
      break;
    case 'neoforge':
      set('MC_VERSION', game);
      set('NEOFORGE_VERSION', build);
      break;
    case 'velocity':
      set('VELOCITY_VERSION', game);
      set('BUILD_NUMBER', build);
      if ('DL_PATH' in environment) environment.DL_PATH = '';
      break;
    case 'bungeecord':
      set('BUNGEE_VERSION', build);
      break;
    case 'bedrock':
      set('BEDROCK_VERSION', game);
      break;
    case 'pocketmine':
      break; // The trusted egg chooses a matching PHP/PocketMine channel.
    default:
      throw new AddonError('This software is not supported for installation.', 422);
  }
  return {
    startup: egg.startup,
    image: current.edition === 'java' ? javaImage(egg.dockerImage, game, current.key) : egg.dockerImage,
    environment,
    eggId: Number(egg.eggId),
    skipScripts: false,
  };
}
export async function installSoftware(
  client: HeliaDBClient,
  ptero: PteroClient,
  srv: TenantServerRow,
  selection: SoftwareSelection,
) {
  return locked(srv.id, async () => {
    const ctx = await softwareContext(client, ptero, srv);
    if (!ctx.overview.minecraft) throw new AddonError('This server is not Minecraft.', 422);
    if (selection.fingerprint !== ctx.overview.fingerprint)
      throw new AddonError('The startup settings changed. Reload the software selection and review it again.', 409);
    const target = ctx.overview.choices.find((c) => c.key === selection.key);
    const egg = target ? ctx.eggs.find((e) => Number(e.eggId) === target.eggId) : undefined;
    if (!target || !egg) throw new AddonError('This software is not available for this Minecraft edition.', 422);
    if (!(await gameVersions(target.key)).includes(selection.gameVersion))
      throw new AddonError('The selected Minecraft version is not supported by this software.', 422);
    if (!(await softwareBuilds(target.key, selection.gameVersion)).some((b) => b.id === selection.build))
      throw new AddonError('The selected build is not available for this version.', 422);
    const lifecycle = await ptero.getServerLifecycle(srv.pteroIdentifier);
    if (lifecycle.installing || lifecycle.transferring || (lifecycle.status && lifecycle.status !== 'install_failed'))
      throw new AddonError('Wait for the current server operation to finish first.', 409);
    const settings = softwareSettings(egg, selection.gameVersion, selection.build);
    // Reinstall is accepted asynchronously by Wings, which stops the process and
    // installs the selected egg without deleting the server's world directory.
    await ptero.updateServerStartup(srv.pteroServerId, settings);
    const updated = await ptero.getServerStartup(srv.pteroServerId);
    if (
      updated.eggId !== settings.eggId ||
      updated.dockerImage !== settings.image ||
      Object.entries(settings.environment).some(
        ([key, value]) =>
          /^(?:MC_VERSION|MINECRAFT_VERSION|VANILLA_VERSION|BEDROCK_VERSION|LOADER_VERSION|FORGE_VERSION|NEOFORGE_VERSION|VELOCITY_VERSION|BUNGEE_VERSION|BUILD_NUMBER|SERVER_JARFILE)$/.test(
            key,
          ) && updated.environment[key] !== value,
      )
    ) {
      throw new AddonError(
        'The panel did not retain the selected software settings. Reload and retry before reinstalling.',
        502,
      );
    }
    const version =
      target.edition === 'java' && GAME_VERSION.test(selection.gameVersion) ? selection.gameVersion : null;
    const savedFingerprint = version ? startupFingerprint(updated, egg.name) : null;
    await client`UPDATE servers SET eggId = ${settings.eggId}, dockerImage = ${settings.image}, addonMinecraftVersion = ${version}, addonStartupFingerprint = ${savedFingerprint} WHERE id = ${srv.id} AND tenantId = ${srv.tenantId}`;
    try {
      await ptero.reinstallServerByIdentifier(srv.pteroIdentifier);
    } catch {
      throw new AddonError(
        'Software settings were saved, but installation could not be confirmed. Check the console, then retry installation from Software if needed.',
        502,
      );
    }
    return { ok: true, software: target.label, gameVersion: selection.gameVersion, build: selection.build };
  });
}
