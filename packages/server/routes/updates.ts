/**
 * Updates Route Handlers
 * Provides SSE endpoint for real-time updates and REST endpoints for control
 */
import { Hono } from 'hono';
import type { AppEnv } from '../lib/hono-env';
import type { LiveUpdateData } from '../lib/sse-broadcast';
import { resolveTenantAccess, hasTenantPermission, type TenantPermission } from '../lib/tenants/rbac';
import { HTTPException } from 'hono/http-exception';

export function createUpdatesRouter() {
  const router = new Hono<AppEnv>();

  /**
   * SSE Endpoint: Subscribe to real-time updates
   * GET /updates/subscribe?tenants=tenant1,tenant2
   */
  router.get('/subscribe', async (c) => {
    // Verify session from Authorization header or query parameter (for EventSource compatibility)
    const sessions = c.get('sessions');
    let token = '';

    // Try Authorization header first
    const auth = c.req.header('authorization') || '';
    if (auth.startsWith('Bearer ')) {
      token = auth.slice(7);
    }

    // Fall back to query parameter if no header token
    if (!token) {
      token = c.req.query('token') || '';
    }

    if (!token) {
      throw new HTTPException(401, { message: 'Unauthorized' });
    }

    const session = await sessions.verify(token);
    if (!session?.userId) {
      throw new HTTPException(401, { message: 'Unauthorized' });
    }

    const tenantsParam = c.req.query('tenants');
    const requestedTenantIds = tenantsParam
      ? Array.from(
          new Set(
            tenantsParam
              .split(',')
              .map((id) => id.trim())
              .filter(Boolean),
          ),
        )
      : [];
    const serverIdsParam = c.req.query('servers') || '';
    const requestedServerIds = Array.from(
      new Set(
        serverIdsParam
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    );
    if (
      requestedTenantIds.length > 50 ||
      requestedServerIds.length > 50 ||
      requestedServerIds.some((id) => !/^[A-Za-z0-9_-]{1,128}$/.test(id))
    ) {
      return c.json({ error: 'Invalid stream scope' }, 400);
    }

    // Always resolve tenant membership from DB and degrade gracefully.
    // If membership lookup fails/corrupts for a user, keep SSE alive with no tenant
    // subscriptions instead of hard-failing the entire app shell.
    let tenantIds: string[] = [];
    const { client } = c.get('db');
    try {
      const rows = await (client`SELECT tenantId FROM tenant_members WHERE userId = ${session.userId}` as Promise<
        Array<{ tenantId: string }>
      >);
      const allowedTenantIds = new Set(rows.map((r) => String(r.tenantId)));
      tenantIds =
        requestedTenantIds.length > 0
          ? requestedTenantIds.filter((id) => allowedTenantIds.has(id))
          : Array.from(allowedTenantIds);
    } catch (error) {
      console.error('[SSE] Tenant lookup failed, subscribing without tenant scope:', error);
      tenantIds = [];
    }

    const sseBroadcaster = c.get('sseBroadcaster');
    if (!sseBroadcaster) {
      throw new HTTPException(500, { message: 'SSE service not available' });
    }

    const serverScope = new Set(requestedServerIds);
    const accept = (update: LiveUpdateData) => {
      const isServerStream =
        update.type.startsWith('console_') ||
        update.type.startsWith('install_') ||
        update.type === 'server_stats' ||
        update.type === 'server_status';
      if (!isServerStream) return true;
      const data = update.data && typeof update.data === 'object' ? (update.data as Record<string, unknown>) : {};
      return typeof data.serverId === 'string' && serverScope.has(data.serverId);
    };

    const authorize = async (update: LiveUpdateData): Promise<boolean> => {
      if (!(await sessions.verify(token))) return false;
      if (!update.tenantId)
        return update.type === 'afk_stats' || (update.type === 'tenant_created' && update.userId === session.userId);
      const access = await resolveTenantAccess(c, update.tenantId, session.userId);
      if (!access) return false;
      const data = update.data && typeof update.data === 'object' ? (update.data as Record<string, unknown>) : {};
      const serverId =
        typeof data.serverId === 'string' ? data.serverId : typeof data.id === 'string' ? data.id : undefined;
      let permission: TenantPermission = 'dashboard:view';
      if (update.type.startsWith('console_') || update.type.startsWith('install_')) permission = 'servers:console';
      else if (update.type.startsWith('server_') || update.type === 'backup_progress') permission = 'servers:view';
      else if (update.type === 'credits_updated') permission = 'wallet:view';
      else if (update.type.startsWith('member_')) permission = 'team:members:view';
      else if (update.type === 'afk_stats') permission = 'rewards:view';
      if ((permission === 'servers:console' || permission === 'servers:view') && !serverId) return false;
      return hasTenantPermission(access, permission, { serverId });
    };

    const clientId = `${session.userId}-${Date.now()}-${Math.random()}`;
    const consoleRelay = c.get('consoleRelay');
    const leases: Array<{ tenantId: string; serverId: string; pending: Promise<void>; released: boolean }> = [];
    const release = (lease: (typeof leases)[number]) => {
      if (lease.released) return;
      lease.released = true;
      void lease.pending
        .catch(() => {})
        .then(() => consoleRelay?.detach(lease.tenantId, lease.serverId))
        .catch((error: unknown) => console.warn('[SSE] Relay cleanup failed:', error));
    };
    const startRelays = async () => {
      if (!consoleRelay || !requestedServerIds.length || !tenantIds.length) return;
      const servers = await client<Array<{ id: string; tenantId: string; pteroIdentifier: string }>>`
        SELECT id, tenantId, pteroIdentifier FROM servers WHERE id IN ${client(requestedServerIds)} AND tenantId IN ${client(tenantIds)}`;
      for (const server of servers) {
        const access = await resolveTenantAccess(c, server.tenantId, session.userId);
        if (
          !hasTenantPermission(access, 'servers:view', { serverId: server.id }) &&
          !hasTenantPermission(access, 'servers:console', { serverId: server.id })
        )
          continue;
        if (!isConnectionActive) return;
        const pending = consoleRelay.attach(server.tenantId, server.id, server.pteroIdentifier);
        const lease = { tenantId: server.tenantId, serverId: server.id, pending, released: false };
        leases.push(lease);
        void pending.catch((error: unknown) => console.warn('[SSE] Console connection pending recovery:', error));
      }
    };

    const encoder = new TextEncoder();
    let isConnectionActive = true;
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      isConnectionActive = false;
      if (pingInterval) {
        clearInterval(pingInterval);
        pingInterval = null;
      }
      sseBroadcaster.unregisterClient(clientId);
      for (const lease of leases) release(lease);
    };

    // Return a streaming response
    return new Response(
      new ReadableStream({
        start(controller) {
          // Send initial connection message
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'connected', tenantIds })}\n\n`));

          // Register client with broadcaster
          const writeToClient = (data: LiveUpdateData) => {
            if (!isConnectionActive) return;
            if ((controller.desiredSize ?? 0) <= -256) {
              cleanup();
              controller.close();
              return;
            }
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
            } catch {
              cleanup();
            }
          };

          sseBroadcaster.registerClient(clientId, session.userId, tenantIds, {
            write: writeToClient,
            authorize,
            accept,
            close: () => {
              cleanup();
              controller.close();
            },
          });
          void startRelays().catch((error: unknown) =>
            console.warn('[SSE] Could not attach requested servers:', error),
          );

          // Send periodic pings to keep connection alive
          const ping = async () => {
            if (!isConnectionActive) {
              cleanup();
              return;
            }
            try {
              if (!(await sessions.verify(token))) {
                cleanup();
                controller.close();
                return;
              }
              for (const lease of leases) {
                if (lease.released) continue;
                const access = await resolveTenantAccess(c, lease.tenantId, session.userId);
                if (
                  !hasTenantPermission(access, 'servers:view', { serverId: lease.serverId }) &&
                  !hasTenantPermission(access, 'servers:console', { serverId: lease.serverId })
                )
                  release(lease);
              }
              controller.enqueue(encoder.encode(':ping\n\n'));
            } catch {
              cleanup();
            }
          };
          pingInterval = setInterval(() => {
            void ping();
          }, 5000);

          const abortSignal = c.req.raw.signal;
          if (abortSignal.aborted) cleanup();
          else abortSignal.addEventListener('abort', cleanup, { once: true });
        },
        cancel() {
          cleanup();
        },
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      },
    );
  });

  return router;
}
