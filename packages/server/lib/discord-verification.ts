import type { AppEnv } from './hono-env';

export async function isDiscordGuildMember(
  discordUserId: string,
  cfg: AppEnv['Variables']['config'],
): Promise<boolean> {
  const botToken = cfg.discord?.botToken;
  const guildId = cfg.discord?.guildId;
  if (!botToken || !guildId) return false;

  try {
    const res = await fetch(`https://discord.com/api/guilds/${guildId}/members/${discordUserId}`, {
      headers: { Authorization: `Bot ${botToken}` },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function grantDiscordRole(
  discordUserId: string,
  roleId: string,
  cfg: AppEnv['Variables']['config'],
): Promise<boolean> {
  const botToken = cfg.discord?.botToken;
  const guildId = cfg.discord?.guildId;
  if (!botToken || !guildId) return false;

  try {
    const res = await fetch(`https://discord.com/api/guilds/${guildId}/members/${discordUserId}/roles/${roleId}`, {
      method: 'PUT',
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (!res.ok) {
      console.warn(`Discord role grant failed for ${roleId}:`, await res.text());
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function requireDiscordVerified(
  client: AppEnv['Variables']['db']['client'],
  cfg: AppEnv['Variables']['config'],
  userId: string,
): Promise<{ ok: boolean; discordId?: string; error?: string }> {
  const [user] = (await client`SELECT discordId FROM users WHERE id = ${userId} LIMIT 1`) as [
    { discordId: string | null }?,
  ];
  const discordId = user?.discordId ? String(user.discordId) : '';
  if (!discordId) {
    return { ok: false, error: 'Discord account must be linked to use referrals' };
  }

  const inGuild = await isDiscordGuildMember(discordId, cfg);
  if (!inGuild) {
    return { ok: false, error: 'You must be in the Nexus-Schokr Discord server to use referrals' };
  }

  return { ok: true, discordId };
}
