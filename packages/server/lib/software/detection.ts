import type { MinecraftEdition, SoftwareChoice } from '@heliactyl/types/software';
export interface SoftwareEgg {
  eggId: number;
  name: string;
  dockerImage: string;
  startup: string;
  environment: Record<string, string> | string | null;
}
export const definitions: Record<string, { label: string; description: string; edition: MinecraftEdition }> = {
  vanilla: {
    label: 'Vanilla',
    description: 'The original Minecraft Java server, straight from Mojang.',
    edition: 'java',
  },
  paper: {
    label: 'Paper',
    description: 'A fast, familiar server with Bukkit and Spigot plugin support.',
    edition: 'java',
  },
  purpur: { label: 'Purpur', description: 'Paper compatibility with more gameplay customization.', edition: 'java' },
  fabric: {
    label: 'Fabric',
    description: 'A lightweight mod loader with a large server mod ecosystem.',
    edition: 'java',
  },
  forge: { label: 'Forge', description: 'An established mod loader for mods and modpacks.', edition: 'java' },
  neoforge: { label: 'NeoForge', description: 'A modern mod loader for new Minecraft modpacks.', edition: 'java' },
  bedrock: {
    label: 'Bedrock Dedicated Server',
    description: 'The official Minecraft Bedrock server.',
    edition: 'bedrock',
  },
  pocketmine: {
    label: 'PocketMine-MP',
    description: 'A customizable Bedrock server with PHP plugins.',
    edition: 'bedrock',
  },
  velocity: {
    label: 'Velocity',
    description: 'A modern proxy connecting your Minecraft server network.',
    edition: 'proxy',
  },
  bungeecord: {
    label: 'BungeeCord',
    description: 'A Minecraft proxy for connecting multiple servers.',
    edition: 'proxy',
  },
};
export function minecraftKey(name: string): string | null {
  const text = name.toLowerCase();
  if (/pocketmine/.test(text)) return 'pocketmine';
  if (/bedrock/.test(text)) return 'bedrock';
  for (const key of ['neoforge', 'fabric', 'forge', 'purpur', 'paper', 'velocity', 'bungeecord'])
    if (new RegExp(`\\b${key}\\b`).test(text)) return key;
  if (/sponge|spigot|bukkit/.test(text)) return 'java-other';
  if (/minecraft|vanilla.*java/.test(text)) return 'vanilla';
  return null;
}
export function choice(egg: SoftwareEgg): SoftwareChoice | null {
  const key = minecraftKey(egg.name);
  const def = key ? definitions[key] : null;
  if (!key) return null;
  return {
    key,
    label: def?.label ?? egg.name.replace(/^Minecraft\s*-\s*/i, ''),
    description: def?.description ?? 'Minecraft Java server software.',
    edition: def?.edition ?? 'java',
    eggId: Number(egg.eggId),
  };
}
export function softwareChoices(eggs: SoftwareEgg[], current: SoftwareEgg): SoftwareChoice[] {
  const installed = choice(current);
  if (!installed) return [];
  const seen = new Set<string>();
  // Prefer the existing egg when duplicate catalog entries identify the same software.
  return [current, ...eggs].flatMap((egg) => {
    const item = choice(egg);
    if (!item || !definitions[item.key] || item.edition !== installed.edition || seen.has(item.key)) return [];
    seen.add(item.key);
    return [item];
  });
}
export function eggEnvironment(egg: SoftwareEgg): Record<string, string> {
  const raw: unknown = typeof egg.environment === 'string' ? JSON.parse(egg.environment) : egg.environment;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, String(value ?? '')]));
}
export function javaImage(image: string, game: string, key = 'vanilla'): string {
  if (!/^ghcr\.io\/(?:pterodactyl|pelican-eggs|ptero-eggs)\/yolks:java_/.test(image)) return image;
  const [major, minor, patch = 0] = game.split('.').map(Number);
  const paper = key === 'paper' || key === 'purpur';
  const java =
    major >= 26
      ? 25
      : minor > 20 || (minor === 20 && (paper || patch >= 5))
        ? 21
        : minor >= 17
          ? 17
          : paper && minor === 16 && patch >= 5
            ? 16
            : paper && minor >= 12
              ? 11
              : 8;
  return image.replace(/:java_[\w.-]+$/, `:java_${java}`);
}
