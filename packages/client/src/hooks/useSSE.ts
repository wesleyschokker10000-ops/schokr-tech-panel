import type { ServerLastActivity } from '@/api/types';
/**
 * Server-Sent Events Hook
 * Provides real-time updates for tenants
 */
import { useEffect, useState, useCallback, useRef } from 'react';
import { z } from 'zod';

/**
 * Payload (`data`) shape broadcast for each live update event.
 *
 * Keys mirror packages/server/lib/sse-broadcast.ts (LiveUpdateType); the
 * payload shapes mirror the server's broadcast call sites exactly:
 * - tenant/member/credits events: packages/server/lib/tenants/sse.ts
 * - server_created / server_deleted: packages/server/modules/servers/index.ts
 * - console/stats/status/install events: packages/server/lib/console-relay.ts
 * - afk_stats: packages/server/lib/rewards/helpers.ts
 *
 * Events with no broadcaster on the server today keep `unknown` payloads.
 */
export interface SSEEventPayloads {
  tenant_created: { id: string; name: string; packageId: string; ownerUserId: string };
  tenant_updated: unknown;
  tenant_deleted: { tenantId: string };
  server_created: {
    id: string;
    pteroServerId: number;
    name: string;
    memoryMb: number;
    diskMb: number;
    cpuPercent: number;
  };
  server_deleted: { id: string; pteroServerId: number };
  server_updated: { id: string; serverId?: string; lastActivity?: ServerLastActivity };
  resources_updated: unknown;
  member_added: { userId: string; role: string; actorUserId: string };
  member_removed: { userId: string; actorUserId: string };
  member_role_updated: { userId: string; role: string; actorUserId: string };
  backup_progress: unknown;
  console_output: { serverId: string; line: string };
  console_connection: { serverId: string; state: 'connecting' | 'connected' | 'failed' };
  /** `stats` is JSON relayed from Wings; parsed shape is not guaranteed. */
  server_stats: { serverId: string; stats: unknown };
  server_status: { serverId: string; status: string };
  install_started: { serverId: string };
  install_output: { serverId: string; output: string };
  install_completed: { serverId: string };
  credits_updated: { tenantId: string; balanceCents: number };
  afk_stats: {
    activeCount: number;
    ratePerMinuteCents: number;
    partyMultiplier: number;
    estimatedPerMinuteCents: number;
  };
}

/** Discriminated union of every live update event (mirrors the server's LiveUpdateData). */
export type SSEUpdate = {
  [K in keyof SSEEventPayloads]: {
    type: K;
    tenantId?: string;
    data: SSEEventPayloads[K];
    userId?: string;
  };
}[keyof SSEEventPayloads];

/** Common envelope fields shared by every live update (mirrors the server's LiveUpdateData). */
const envelope = {
  tenantId: z.string().optional(),
  userId: z.string().optional(),
};

/** Builds one union member; loose objects keep additive server fields from breaking old clients. */
function eventSchema<T extends SSEUpdate['type'], S extends z.ZodType>(type: T, data: S) {
  return z.looseObject({ type: z.literal(type), data, ...envelope });
}

/**
 * Runtime validator for the wire payloads (`event.data` off the EventSource).
 * Mirrors `SSEUpdate`/`SSEEventPayloads` above; malformed events are dropped.
 */
const sseUpdateSchema = z.discriminatedUnion('type', [
  eventSchema(
    'tenant_created',
    z.looseObject({ id: z.string(), name: z.string(), packageId: z.string(), ownerUserId: z.string() }),
  ),
  eventSchema('tenant_updated', z.unknown()),
  eventSchema('tenant_deleted', z.looseObject({ tenantId: z.string() })),
  eventSchema(
    'server_created',
    z.looseObject({
      id: z.string(),
      pteroServerId: z.number(),
      name: z.string(),
      memoryMb: z.number(),
      diskMb: z.number(),
      cpuPercent: z.number(),
    }),
  ),
  eventSchema('server_deleted', z.looseObject({ id: z.string(), pteroServerId: z.number() })),
  eventSchema(
    'server_updated',
    z.looseObject({
      id: z.string(),
      serverId: z.string().optional(),
      lastActivity: z
        .looseObject({
          action: z.string(),
          createdAt: z.string(),
          actor: z
            .looseObject({
              id: z.string(),
              email: z.string().nullable(),
              username: z.string().nullable(),
              avatarUrl: z.string().nullable(),
            })
            .nullable(),
        })
        .optional(),
    }),
  ),
  eventSchema('resources_updated', z.unknown()),
  eventSchema('member_added', z.looseObject({ userId: z.string(), role: z.string(), actorUserId: z.string() })),
  eventSchema('member_removed', z.looseObject({ userId: z.string(), actorUserId: z.string() })),
  eventSchema('member_role_updated', z.looseObject({ userId: z.string(), role: z.string(), actorUserId: z.string() })),
  eventSchema('backup_progress', z.unknown()),
  eventSchema(
    'console_connection',
    z.looseObject({ serverId: z.string(), state: z.enum(['connecting', 'connected', 'failed']) }),
  ),
  eventSchema('console_output', z.looseObject({ serverId: z.string(), line: z.string() })),
  eventSchema('server_stats', z.looseObject({ serverId: z.string(), stats: z.unknown() })),
  eventSchema('server_status', z.looseObject({ serverId: z.string(), status: z.string() })),
  eventSchema('install_started', z.looseObject({ serverId: z.string() })),
  eventSchema('install_output', z.looseObject({ serverId: z.string(), output: z.string() })),
  eventSchema('install_completed', z.looseObject({ serverId: z.string() })),
  eventSchema('credits_updated', z.looseObject({ tenantId: z.string(), balanceCents: z.number() })),
  eventSchema(
    'afk_stats',
    z.looseObject({
      activeCount: z.number(),
      ratePerMinuteCents: z.number(),
      partyMultiplier: z.number(),
      estimatedPerMinuteCents: z.number(),
    }),
  ),
]);

interface UseSSEOptions {
  tenantIds?: string[];
  serverIds?: string[];
  onUpdate?: (update: SSEUpdate) => void;
  onError?: (error: Error) => void;
}

export function useSSE(options: UseSSEOptions = {}) {
  const { tenantIds, serverIds, onUpdate, onError } = options;
  const [retry, setRetry] = useState(0);
  const reconnect = useCallback(() => setRetry((value) => value + 1), []);
  const [isConnected, setIsConnected] = useState(false);
  const connectedRef = useRef(false);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handshakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const onUpdateRef = useRef(onUpdate);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onUpdateRef.current = onUpdate;
    onErrorRef.current = onError;
  });

  const serverFilter = [...new Set(serverIds || [])].toSorted().join(',');
  const tenantFilter = Array.isArray(tenantIds) ? [...new Set(tenantIds)].toSorted().join(',') : null;
  useEffect(() => {
    const hasTenantFilter = tenantFilter !== null;
    const subscribedTenants = tenantFilter ? tenantFilter.split(',') : [];
    if (hasTenantFilter && subscribedTenants.length === 0) {
      return;
    }

    let disposed = false;

    const clearTimers = () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (handshakeTimeoutRef.current) {
        clearTimeout(handshakeTimeoutRef.current);
        handshakeTimeoutRef.current = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed) return;
      clearTimers();
      const base = Math.min(30000, 1000 * 2 ** reconnectAttemptRef.current);
      reconnectAttemptRef.current += 1;
      const delay = base * (0.5 + Math.random() * 0.5);
      reconnectTimeoutRef.current = setTimeout(connect, delay);
    };

    const connect = () => {
      try {
        if (disposed) return;

        // Close any previous stream before creating a new one.
        if (eventSourceRef.current) {
          eventSourceRef.current.close();
          eventSourceRef.current = null;
        }

        // Get token from localStorage
        const token = (() => {
          try {
            return localStorage.getItem('manhattan_token');
          } catch {
            return null;
          }
        })();

        // Build query params
        const params = new URLSearchParams();
        if (serverFilter) params.set('servers', serverFilter);
        if (token) {
          params.append('token', token);
        }
        if (hasTenantFilter && subscribedTenants.length > 0) {
          params.append('tenants', subscribedTenants.join(','));
        }

        const url = `/api/core/updates/subscribe${params.toString() ? '?' + params.toString() : ''}`;
        connectedRef.current = false;
        const eventSource = new EventSource(url, { withCredentials: true });

        // If we don't receive the initial "connected" payload quickly, recycle the stream.
        handshakeTimeoutRef.current = setTimeout(() => {
          if (disposed) return;
          if (!connectedRef.current) {
            setIsConnected(false);
            eventSource.close();
            scheduleReconnect();
          }
        }, 12000);

        eventSource.addEventListener('message', (event) => {
          if (disposed || eventSourceRef.current !== eventSource) return;
          try {
            // Boundary parse: payload is JSON straight off the wire.
            const raw: unknown = JSON.parse(event.data);
            const isConnectedHandshake =
              typeof raw === 'object' && raw !== null && 'type' in raw && raw.type === 'connected';
            if (isConnectedHandshake) {
              if (handshakeTimeoutRef.current) {
                clearTimeout(handshakeTimeoutRef.current);
                handshakeTimeoutRef.current = null;
              }
              connectedRef.current = true;
              reconnectAttemptRef.current = 0;
              setIsConnected(true);
              return;
            }
            // Defensive validation: malformed or unrecognised events are dropped.
            const parsed = sseUpdateSchema.safeParse(raw);
            if (parsed.success) {
              onUpdateRef.current?.(parsed.data);
            }
          } catch (e) {
            console.error('[useSSE] Failed to parse message:', e);
          }
        });

        eventSource.addEventListener('error', (event) => {
          if (disposed || eventSourceRef.current !== eventSource) return;
          console.error('[useSSE] Connection error:', event);
          connectedRef.current = false;
          setIsConnected(false);
          eventSource.close();
          scheduleReconnect();
        });

        eventSourceRef.current = eventSource;
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        onErrorRef.current?.(err);
        console.error('[useSSE] Failed to connect:', err);
        scheduleReconnect();
      }
    };

    connect();

    return () => {
      disposed = true;
      clearTimers();
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
      connectedRef.current = false;
      setIsConnected(false);
    };
  }, [tenantFilter, serverFilter, retry]);

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    if (handshakeTimeoutRef.current) {
      clearTimeout(handshakeTimeoutRef.current);
      handshakeTimeoutRef.current = null;
    }
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
      connectedRef.current = false;
      setIsConnected(false);
    }
  }, []);

  return {
    isConnected,
    reconnect,
    disconnect,
  };
}
