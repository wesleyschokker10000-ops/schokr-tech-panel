/**
 * Dashboard-local types.
 *
 * SSE event payload shapes mirror the server broadcasts exactly:
 * - event name union: packages/server/lib/sse-broadcast.ts (LiveUpdateType)
 * - server_created / server_deleted: packages/server/modules/servers/index.ts
 * - server_status / server_stats: packages/server/lib/console-relay.ts
 *   (relayed from the Wings websocket; stats is JSON parsed from Wings)
 */
import type { ServerSummary } from '@/api/client';

/**
 * Identity shape read by the legacy `updatedBy`/`lastUpdatedBy`/`owner` fields
 * on server rows. NOT returned by the API today (always undefined at runtime).
 */
export interface ServerActorRef {
  id?: string;
  email?: string | null;
  username?: string | null;
  avatarUrl?: string | null;
}

/**
 * Server row as rendered by the dashboard. The base shape is the
 * GET api/tenants/:tenantId/servers item; the extra fields are read
 * defensively by ServerRow but are not returned by the server today,
 * so they are always undefined at runtime.
 */
export interface DashboardServer extends ServerSummary {
  updatedAt?: string;
  updatedBy?: ServerActorRef;
  lastUpdatedBy?: ServerActorRef;
  owner?: ServerActorRef;
}

/**
 * Live resource stats relayed from Wings ('stats' websocket event,
 * packages/server/lib/console-relay.ts). Wings sends snake_case keys;
 * camelCase fallbacks are kept because the payload is parsed from
 * external JSON and read defensively.
 */
export interface ServerStatsPayload {
  memory_bytes?: number;
  memoryBytes?: number;
  memory_limit_bytes?: number;
  memoryLimitBytes?: number;
  cpu_absolute?: number;
  cpu?: number;
  state?: string;
}

interface LiveUpdateBase {
  tenantId?: string;
  userId?: string;
}

/** Broadcast after POST api/tenants/:tenantId/servers succeeds. */
export interface ServerCreatedUpdate extends LiveUpdateBase {
  type: 'server_created';
  data: { id: string; pteroServerId: number; name: string; memoryMb: number; diskMb: number; cpuPercent: number };
}

/** Broadcast after DELETE api/tenants/:tenantId/servers/:id succeeds. */
export interface ServerDeletedUpdate extends LiveUpdateBase {
  type: 'server_deleted';
  data: { id: string; pteroServerId: number };
}

/** Relayed Wings 'status' event. */
export interface ServerStatusUpdate extends LiveUpdateBase {
  type: 'server_status';
  data: { serverId: string; status: string };
}

/** Relayed Wings 'stats' event. */
export interface ServerStatsUpdate extends LiveUpdateBase {
  type: 'server_stats';
  data: { serverId: string; stats: ServerStatsPayload };
}

/**
 * Remaining tenant-scoped events the dashboard stream receives but does not
 * render (mirrors the rest of the server's LiveUpdateType union).
 */
export interface OtherLiveUpdate extends LiveUpdateBase {
  type:
    | 'tenant_created'
    | 'tenant_updated'
    | 'tenant_deleted'
    | 'server_updated'
    | 'resources_updated'
    | 'member_added'
    | 'member_removed'
    | 'member_role_updated'
    | 'backup_progress'
    | 'console_output'
    | 'install_started'
    | 'install_output'
    | 'install_completed'
    | 'credits_updated'
    | 'afk_stats';
  data: unknown;
}

/** Typed union of every SSE update the dashboard can receive. */
export type DashboardLiveUpdate =
  | ServerCreatedUpdate
  | ServerDeletedUpdate
  | ServerStatusUpdate
  | ServerStatsUpdate
  | OtherLiveUpdate;
