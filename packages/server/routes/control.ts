import { recordServerActivity } from '../lib/servers/activity';
/**
 * Control Route Handlers
 * Handles server control commands (console attach/detach, power, commands)
 */
import { Hono } from 'hono';
import { isMinecraftEgg, normalizeConsoleCommand } from '@heliactyl/types/console';
import { z } from 'zod';
import { verifyBearerSession } from '../lib/auth/guards';
import { runControlAction } from '../lib/servers/actions';
import { operationId, WalletError } from '../lib/wallet/service';
import type { AppEnv } from '../lib/hono-env';
import { HTTPException } from 'hono/http-exception';
import type { Context } from 'hono';
import { hasTenantPermission, resolveTenantAccess } from '../lib/tenants/rbac';
import { PteroHttpError } from '../lib/ptero/http';

// Helper to get and verify token from either Authorization header or query parameter
async function verifySession(c: Context<AppEnv>) {
  let token = '';

  // Try Authorization header first
  const auth = c.req.header('authorization') || '';
  if (auth.startsWith('Bearer ')) {
    token = auth.slice(7);
  }

  // Fall back to query parameter
  if (!token) {
    token = c.req.query('token') || '';
  }

  if (!token) {
    throw new HTTPException(401, { message: 'Unauthorized' });
  }

  const session = await verifyBearerSession(c, { token, gate: true });
  if (!session?.userId) {
    throw new HTTPException(401, { message: 'Unauthorized' });
  }

  return session;
}

async function requireControlPermission(
  c: Context<AppEnv>,
  userId: string,
  tenantId: string,
  serverId: string,
  permission: 'servers:console' | 'servers:power',
) {
  const access = await resolveTenantAccess(c, tenantId, userId);
  if (!access) {
    throw new HTTPException(403, { message: 'Not found or forbidden' });
  }
  if (!hasTenantPermission(access, permission, { serverId })) {
    throw new HTTPException(403, { message: 'Not found or forbidden' });
  }
}

interface ControlFailure {
  label: string;
  message: string;
}

const ATTACH_FAILURE: ControlFailure = { label: '[Control] Attach error:', message: 'Failed to attach to console' };
const COMMAND_FAILURE: ControlFailure = { label: '[Control] Command error:', message: 'Failed to send command' };
const POWER_FAILURE: ControlFailure = { label: '[Control] Power error:', message: 'Failed to send power signal' };

function rethrowControlError(error: unknown, failure: ControlFailure): never {
  if (error instanceof HTTPException || error instanceof WalletError) throw error;
  console.error(failure.label, error);
  throw new HTTPException(500, { message: failure.message });
}

type PowerSignal = 'start' | 'stop' | 'restart' | 'kill';

/**
 * JSON body accepted by the control routes. Parsed from untrusted input;
 * field presence is validated at runtime (tenantId/requiredBodyField checks,
 * power-signal allowlist) before the typed fields are consumed.
 */
interface ControlRequestBody {
  tenantId?: string;
  command?: string;
  signal?: PowerSignal;
  [key: string]: unknown;
}

/** Columns selected by the server-ownership lookup. */
interface ControlServerRow {
  id: string;
  pteroIdentifier: string;
  eggName: string | null;
}

interface AuthorizeOptions {
  permission: 'servers:console' | 'servers:power';
  /** Where tenantId (and extra fields) are read from. */
  from: 'query' | 'body';
  /** Extra body field that must be present alongside tenantId (body requests only). */
  requiredBodyField?: string;
  /** Runs after the permission check and before the server lookup. */
  beforeLookup?: (body: ControlRequestBody) => void;
  /** console.error label / 500 message used when the server lookup fails. */
  failure: ControlFailure;
}

// Shared flow for every control route: verify session, read tenantId (query or
// body), check the control permission, then confirm tenant membership and
// server ownership in a single lookup.
async function authorizeAndFetchServer(c: Context<AppEnv, '/servers/:serverId'>, opts: AuthorizeOptions) {
  const session = await verifySession(c);
  const serverId = c.req.param('serverId');

  let tenantId: string | undefined;
  let body: ControlRequestBody = {};
  if (opts.from === 'query') {
    tenantId = c.req.query('tenantId');
    if (!tenantId) {
      throw new HTTPException(400, { message: 'tenantId required' });
    }
  } else {
    const parsed = z
      .object({
        tenantId: z.string().trim().min(1).max(128),
        command: z.string().trim().min(1).max(8192).optional(),
        signal: z.enum(['start', 'stop', 'restart', 'kill']).optional(),
      })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) throw new HTTPException(400, { message: 'Invalid control request' });
    body = parsed.data;
    tenantId = body.tenantId;
    if (!tenantId || (opts.requiredBodyField && !body[opts.requiredBodyField])) {
      const message = opts.requiredBodyField ? `tenantId and ${opts.requiredBodyField} required` : 'tenantId required';
      throw new HTTPException(400, { message });
    }
  }

  await requireControlPermission(c, session.userId, tenantId, serverId, opts.permission);
  opts.beforeLookup?.(body);

  const { client } = c.get('db');
  try {
    // Verify user is member of tenant and has access to server
    const [srv] = await (client`
      SELECT s.id, s.pteroIdentifier, e.name AS eggName FROM servers s
      LEFT JOIN eggs e ON e.eggId = s.eggId
      INNER JOIN tenant_members tm ON tm.tenantId = s.tenantId
      WHERE s.id = ${serverId} AND s.tenantId = ${tenantId} AND tm.userId = ${session.userId}
      LIMIT 1
    ` as Promise<[ControlServerRow?]>);
    if (!srv) {
      throw new HTTPException(403, { message: 'Not found or forbidden' });
    }
    return { session, srv, serverId, tenantId, body };
  } catch (error) {
    rethrowControlError(error, opts.failure);
  }
}

export function createControlRouter() {
  const router = new Hono<AppEnv>();

  // Stream lifetimes own relay references; a client cannot detach another viewer's connection.
  for (const action of ['attach', 'detach']) {
    router.post(`/servers/:serverId/${action}`, async (c) => {
      await authorizeAndFetchServer(c, { permission: 'servers:console', from: 'query', failure: ATTACH_FAILURE });
      return c.json({ error: 'Refresh the console to use the current connection.' }, 410);
    });
  }

  /**
   * POST /servers/:serverId/command
   * Send a command to the server console
   */
  router.post('/servers/:serverId/command', async (c) => {
    const { srv, body, session, serverId, tenantId } = await authorizeAndFetchServer(c, {
      permission: 'servers:console',
      from: 'body',
      requiredBodyField: 'command',
      failure: COMMAND_FAILURE,
    });

    const ptero = c.get('ptero');

    try {
      body.command = normalizeConsoleCommand(body.command!, isMinecraftEgg(srv.eggName || ''));
      await runControlAction(
        c.get('db').client,
        operationId(`command:${session.userId}:${tenantId}:${serverId}`, c.req.header('idempotency-key')),
        body,
        async () => {
          await ptero.sendCommand(srv.pteroIdentifier, body.command!);
          await recordServerActivity(c, tenantId, serverId, session.userId, 'server:console:command');
        },
      );

      return c.json({ success: true });
    } catch (error) {
      if (error instanceof PteroHttpError && /server must be online/i.test(error.detail || error.message)) {
        throw new HTTPException(409, { message: 'Start the server before sending commands.' });
      }
      rethrowControlError(error, COMMAND_FAILURE);
    }
  });

  /**
   * POST /servers/:serverId/power
   * Send power signal to server
   */
  router.post('/servers/:serverId/power', async (c) => {
    const validSignals: ReadonlySet<PowerSignal | undefined> = new Set(['start', 'stop', 'restart', 'kill']);
    const { srv, body, session, serverId, tenantId } = await authorizeAndFetchServer(c, {
      permission: 'servers:power',
      from: 'body',
      requiredBodyField: 'signal',
      beforeLookup: (b) => {
        if (!validSignals.has(b.signal)) {
          throw new HTTPException(400, { message: 'Invalid power signal' });
        }
      },
      failure: POWER_FAILURE,
    });

    const ptero = c.get('ptero');

    try {
      // Send power signal to Pterodactyl (validated against the allowlist in beforeLookup)
      await runControlAction(
        c.get('db').client,
        operationId(`power:${session.userId}:${tenantId}:${serverId}`, c.req.header('idempotency-key')),
        body,
        async () => {
          await ptero.sendPowerSignal(srv.pteroIdentifier, body.signal!);
          await recordServerActivity(c, tenantId, serverId, session.userId, `server:power:${body.signal}`);
        },
      );

      return c.json({ success: true });
    } catch (error) {
      rethrowControlError(error, POWER_FAILURE);
    }
  });

  return router;
}
