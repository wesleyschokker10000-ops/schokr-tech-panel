/**
 * Startup variable routes
 */
import { Hono } from 'hono';
import { PteroHttpError } from '../../../lib/ptero/http';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { buildStartupResponse } from '../../../lib/servers/mappers';
import { updateServerStartupSchema } from '../../../lib/servers/schemas';
import { getTenantServer } from '../../../lib/servers/queries';
import type { ServerStartupConfig } from '../../../lib/ptero';
import type { PteroEggVariableAttributes, PteroMaybeWrapped, PteroServerRelationships } from '../../../lib/ptero/types';

/**
 * Minimal shape of the raw application-API startup response consumed below.
 * The envelope may be `{ attributes, relationships }`, `{ data: { attributes,
 * relationships } }`, or the bare attributes object.
 */
interface RawStartupEnvelope {
  attributes?: unknown;
  relationships?: PteroServerRelationships;
  data?: RawStartupEnvelope;
}

const router = new Hono<AppEnv>();

router.get('/:tenantId/servers/:id/startup', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const response = await buildStartupResponse(client, ptero, {
      id: srv.id,
      tenantId: srv.tenantId,
      name: srv.name ?? null,
      pteroServerId: srv.pteroServerId,
      pteroIdentifier: srv.pteroIdentifier,
      eggId: srv.eggId ?? null,
      dockerImage: srv.dockerImage ?? null,
    });
    return c.json(response);
  } catch (error) {
    console.error('[Server Startup Load Error]:', error);
    return c.json({ error: 'Failed to load startup configuration' }, 502);
  }
});

router.patch('/:tenantId/servers/:id/startup', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const parsed = updateServerStartupSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'No changes provided' }, 400);
  const { startup: startupInput, dockerImage: dockerImageInput, environment: environmentUpdates } = parsed.data;

  let currentStartup: ServerStartupConfig;
  try {
    currentStartup = await ptero.getServerStartup(srv.pteroServerId);
  } catch (error) {
    console.error('[Server Startup Fetch Error]:', error);
    return c.json({ error: 'Failed to load current startup configuration' }, 502);
  }

  // currentStartup.variables excludes hidden (user_viewable=false) vars; pull them
  // from the raw application-API response so a full-environment PATCH keeps them.
  const targetEnvironment = { ...currentStartup.environment };
  const rawStartup = currentStartup.raw as RawStartupEnvelope | null | undefined;
  const rawRoot = rawStartup?.attributes ? rawStartup : rawStartup?.data?.attributes ? rawStartup.data : rawStartup;
  const rawRelationships: PteroServerRelationships = rawRoot?.relationships ?? rawStartup?.relationships ?? {};
  const variablesRaw = rawRelationships.variables;
  const rawVariables: PteroMaybeWrapped<PteroEggVariableAttributes>[] = Array.isArray(variablesRaw)
    ? variablesRaw
    : Array.isArray(variablesRaw?.data)
      ? variablesRaw.data
      : [];
  for (const entry of rawVariables) {
    const attr: Partial<PteroEggVariableAttributes> = entry?.attributes ?? entry ?? {};
    const key = attr.env_variable ?? attr.variable ?? attr.key;
    if (!key || targetEnvironment[String(key)] !== undefined) continue;
    const value = attr.server_value ?? attr.default_value;
    targetEnvironment[String(key)] = value == null ? '' : String(value);
  }
  if (environmentUpdates) {
    Object.entries(environmentUpdates).forEach(([key, value]) => {
      targetEnvironment[key] = value;
    });
  }

  const payload: {
    startup?: string;
    image?: string;
    environment: Record<string, string>;
    eggId?: number;
    skipScripts?: boolean;
  } = {
    environment: Object.entries(targetEnvironment).reduce<Record<string, string>>((acc, [key, value]) => {
      acc[String(key)] = value == null ? '' : String(value);
      return acc;
    }, {}),
    skipScripts: false,
  };

  if (startupInput !== undefined) payload.startup = startupInput;
  if (dockerImageInput !== undefined) payload.image = dockerImageInput;
  if (srv.eggId != null) payload.eggId = Number(srv.eggId);
  else if (currentStartup.eggId != null) payload.eggId = Number(currentStartup.eggId);

  try {
    await ptero.updateServerStartup(srv.pteroServerId, payload);
    if (dockerImageInput && dockerImageInput !== (srv.dockerImage ?? '')) {
      await client`UPDATE servers SET dockerImage = ${dockerImageInput} WHERE id = ${srv.id}`;
      srv.dockerImage = dockerImageInput;
    }
  } catch (error) {
    if (error instanceof PteroHttpError && error.status === 422) {
      return c.json({ error: error.detail || 'One of the startup values is invalid.' }, 422);
    }
    console.error('[Server Startup Update Error]:', error);
    return c.json({ error: 'Failed to update startup configuration' }, 502);
  }

  try {
    const refreshed = await buildStartupResponse(
      client,
      ptero,
      {
        id: srv.id,
        tenantId: srv.tenantId,
        name: srv.name ?? null,
        pteroServerId: srv.pteroServerId,
        pteroIdentifier: srv.pteroIdentifier,
        eggId: srv.eggId ?? null,
        dockerImage: srv.dockerImage ?? null,
      },
      await ptero.getServerStartup(srv.pteroServerId),
    );
    return c.json(refreshed);
  } catch (error) {
    console.error('[Server Startup Post-Update Load Error]:', error);
    return c.json({ error: 'Startup updated, but failed to reload configuration' }, 502);
  }
});

export default router;
