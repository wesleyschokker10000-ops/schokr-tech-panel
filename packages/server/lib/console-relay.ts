import WebSocket from 'ws';
import type { LiveUpdateType, SSEBroadcaster } from './sse-broadcast';
import type { PteroClient } from './ptero';

type RelayKey = string; // `${tenantId}:${serverId}`

/** Wings websocket frame: `{ event, args }`. Parsed from JSON, so fields are untrusted. */
interface WingsSocketMessage {
  event?: unknown;
  args?: unknown[];
}

interface RelayEntry {
  key: RelayKey;
  tenantId: string;
  serverId: string;
  pteroIdentifier: string;
  ws: WebSocket | null;
  authenticated: boolean;
  closing: boolean;
  reconnectTimer: NodeJS.Timeout | null;
  lastActivityAt: number;
  listeners: number;
  initialLogsDone: boolean;
  logsBuffer: string[];
  idleTimer: NodeJS.Timeout | null;
  // Simple adjacent-duplicate guard
  lastPublishedLine?: string | null;
  lastPublishedAt?: number;
}

export class ConsoleRelayManager {
  private relays: Map<RelayKey, RelayEntry> = new Map();
  private connecting = new Map<RelayKey, Promise<void>>();
  private sseBroadcaster: SSEBroadcaster;
  private ptero: PteroClient;
  private static IDLE_MS = 10 * 60 * 1000; // 10 minutes

  private scheduleReconnect(entry: RelayEntry, delayMs: number): void {
    if (entry.closing || entry.listeners <= 0 || this.relays.get(entry.key) !== entry) return;
    if (entry.reconnectTimer) clearTimeout(entry.reconnectTimer);
    entry.reconnectTimer = setTimeout(() => {
      entry.reconnectTimer = null;
      if (entry.closing || entry.listeners <= 0 || this.relays.get(entry.key) !== entry) return;
      this.startRelay({
        tenantId: entry.tenantId,
        serverId: entry.serverId,
        pteroIdentifier: entry.pteroIdentifier,
      }).catch((error) => {
        console.error('[ConsoleRelay] Reconnect failed:', error);
        this.scheduleReconnect(entry, Math.min(delayMs * 2, 30_000));
      });
    }, delayMs);
  }

  constructor(sseBroadcaster: SSEBroadcaster, ptero: PteroClient) {
    this.sseBroadcaster = sseBroadcaster;
    this.ptero = ptero;
  }

  /** Close every relay and cancel reconnects when the application shuts down. */
  async close(): Promise<void> {
    for (const entry of this.relays.values()) {
      entry.listeners = 1;
      await this.detach(entry.tenantId, entry.serverId);
    }
  }

  private makeKey(tenantId: string, serverId: string): RelayKey {
    return `${tenantId}:${serverId}`;
  }

  async attach(tenantId: string, serverId: string, pteroIdentifier: string): Promise<void> {
    const key = this.makeKey(tenantId, serverId);
    const existing = this.relays.get(key);
    if (existing) {
      existing.listeners = Math.max(0, existing.listeners || 0) + 1;
      existing.lastActivityAt = Date.now();
      this.resetIdleTimer(existing);
      // If already connected, request fresh stats and logs each attach to guarantee history on every page load
      if (existing.ws && existing.ws.readyState === WebSocket.OPEN && existing.authenticated) {
        try {
          existing.ws.send(JSON.stringify({ event: 'send stats', args: [null] }));
          this.publish('console_connection', tenantId, { serverId, state: 'connected' });
        } catch {}
        // History is replayed to the new SSE subscriber by the broadcaster, never to every viewer.
        return;
      }
    }
    const connecting = this.startRelay({ tenantId, serverId, pteroIdentifier });
    if (!existing) {
      // Reserve the viewer before credential fetching can yield or a detach can run.
      const entry = this.relays.get(key);
      if (entry) entry.listeners += 1;
    }
    await connecting;
  }

  async detach(tenantId: string, serverId: string): Promise<void> {
    const key = this.makeKey(tenantId, serverId);
    const entry = this.relays.get(key);
    if (!entry) return;
    entry.listeners = Math.max(0, (entry.listeners || 0) - 1);
    if (entry.listeners <= 0) {
      entry.closing = true;
      if (entry.reconnectTimer) {
        clearTimeout(entry.reconnectTimer);
        entry.reconnectTimer = null;
      }
      if (entry.idleTimer) {
        clearTimeout(entry.idleTimer);
        entry.idleTimer = null;
      }
      if (entry.ws) {
        try {
          entry.ws.terminate();
        } catch {}
      }
      this.relays.delete(key);
      this.connecting.delete(key);
    }
  }

  private async startRelay(params: { tenantId: string; serverId: string; pteroIdentifier: string }): Promise<void> {
    const key = this.makeKey(params.tenantId, params.serverId);
    const pending = this.connecting.get(key);
    if (pending) return pending;
    const opening = this.openRelay(params);
    this.connecting.set(key, opening);
    try {
      await opening;
    } finally {
      if (this.connecting.get(key) === opening) this.connecting.delete(key);
    }
  }

  private async openRelay(params: { tenantId: string; serverId: string; pteroIdentifier: string }): Promise<void> {
    const { tenantId, serverId, pteroIdentifier } = params;
    const key = this.makeKey(tenantId, serverId);
    const entry: RelayEntry = this.relays.get(key) || {
      key,
      tenantId,
      serverId,
      pteroIdentifier,
      ws: null,
      authenticated: false,
      closing: false,
      reconnectTimer: null,
      lastActivityAt: Date.now(),
      listeners: 0,
      initialLogsDone: false,
      logsBuffer: [],
      idleTimer: null,
    };
    if (entry.ws && (entry.ws.readyState === WebSocket.OPEN || entry.ws.readyState === WebSocket.CONNECTING)) return;
    this.relays.set(key, entry);

    let creds: { token: string; socket: string };
    try {
      creds = await this.ptero.getWebSocketCredentials(pteroIdentifier);
    } catch (e) {
      console.error('[ConsoleRelay] Failed to fetch websocket credentials:', e);
      this.publish('console_connection', tenantId, { serverId, state: 'failed' });
      this.scheduleReconnect(entry, 1500);
      throw e;
    }

    if (entry.closing || this.relays.get(key) !== entry) return;
    // Establish connection
    const ws = new WebSocket(creds.socket, { handshakeTimeout: 12_000 });
    const authTimeout = setTimeout(() => {
      if (!entry.authenticated) ws.terminate();
    }, 12_000);
    authTimeout.unref();
    entry.ws = ws;
    entry.authenticated = false;
    this.publish('console_connection', tenantId, { serverId, state: 'connecting' });
    entry.lastActivityAt = Date.now();
    // New websocket connection — treat as initial to request logs once
    entry.initialLogsDone = false;
    let refreshing = false;

    const refreshCredentials = async () => {
      if (refreshing || entry.closing || entry.ws !== ws) return;
      refreshing = true;
      try {
        const fresh = await this.ptero.getWebSocketCredentials(pteroIdentifier);
        if (entry.closing || entry.ws !== ws || ws.readyState !== WebSocket.OPEN) return;
        if (fresh.socket !== creds.socket) {
          ws.close();
          return;
        }
        creds = fresh;
        ws.send(JSON.stringify({ event: 'auth', args: [fresh.token] }));
      } catch (error) {
        console.warn('[ConsoleRelay] Credential renewal failed:', error);
        if (entry.ws === ws) ws.close();
      } finally {
        refreshing = false;
      }
    };

    const sendAuth = () => {
      try {
        ws.send(JSON.stringify({ event: 'auth', args: [creds.token] }));
      } catch {}
    };

    ws.on('open', sendAuth);

    ws.on('message', (raw) => {
      entry.lastActivityAt = Date.now();
      this.resetIdleTimer(entry);
      let msg: WingsSocketMessage | null;
      try {
        msg = JSON.parse(raw.toString()) as WingsSocketMessage | null;
      } catch {
        return;
      }
      const evt = String(msg?.event || '');
      const arg0 = msg?.args?.[0];

      // Broadcast real-time updates to clients via SSE based on event types
      switch (evt) {
        case 'token expiring':
          void refreshCredentials();
          break;
        case 'token expired':
        case 'jwt error':
          ws.close();
          break;
        case 'auth success':
          clearTimeout(authTimeout);
          entry.authenticated = true;
          this.publish('console_connection', tenantId, { serverId, state: 'connected' });
          // Request initial stats and logs
          try {
            ws.send(JSON.stringify({ event: 'send stats', args: [null] }));
          } catch {}
          if (!entry.initialLogsDone) {
            try {
              ws.send(JSON.stringify({ event: 'send logs', args: [null] }));
            } catch {}
            entry.initialLogsDone = true;
          }
          break;
        case 'status':
          if (typeof arg0 === 'string') {
            this.publish('server_status', tenantId, { serverId, status: arg0 });
          }
          break;
        case 'console output':
          if (typeof arg0 === 'string') {
            // Append to rolling buffer (last 30)
            entry.logsBuffer.push(arg0);
            if (entry.logsBuffer.length > 30) entry.logsBuffer.splice(0, entry.logsBuffer.length - 30);
            // Adjacent duplicate suppression (identical line seen very recently)
            const now = Date.now();
            const isDuplicate =
              entry.lastPublishedLine === arg0 &&
              entry.lastPublishedAt != null &&
              now - (entry.lastPublishedAt || 0) <= 1000;
            if (!isDuplicate) {
              this.publish('console_output', tenantId, { serverId, line: arg0 });
              entry.lastPublishedLine = arg0;
              entry.lastPublishedAt = now;
            }
          }
          break;
        case 'stats': {
          let stats: unknown = null;
          if (typeof arg0 === 'string') {
            try {
              stats = JSON.parse(arg0);
            } catch {
              stats = null;
            }
          } else if (arg0 && typeof arg0 === 'object') {
            stats = arg0;
          }
          if (stats) {
            this.publish('server_stats', tenantId, { serverId, stats });
          }
          break;
        }
        case 'transfer logs':
          if (typeof arg0 === 'string') {
            this.publish('console_output', tenantId, { serverId, line: `[transfer] ${arg0}` });
          }
          break;
        case 'transfer status':
          if (typeof arg0 === 'string') {
            this.publish('console_output', tenantId, { serverId, line: `[transfer status] ${arg0}` });
          }
          break;
        case 'install started':
          this.publish('install_started', tenantId, { serverId });
          break;
        case 'install output':
          if (typeof arg0 === 'string') {
            // Adjacent duplicate suppression for install stream as well
            const now = Date.now();
            const isDuplicate =
              entry.lastPublishedLine === arg0 &&
              entry.lastPublishedAt != null &&
              now - (entry.lastPublishedAt || 0) <= 1000;
            if (!isDuplicate) {
              this.publish('install_output', tenantId, { serverId, output: arg0 });
              entry.lastPublishedLine = arg0;
              entry.lastPublishedAt = now;
            }
          }
          break;
        case 'install completed':
          this.publish('install_completed', tenantId, { serverId });
          break;
        case 'daemon message':
          if (typeof arg0 === 'string') {
            this.publish('console_output', tenantId, { serverId, line: arg0 });
          }
          break;
        case 'daemon error':
          if (typeof arg0 === 'string') {
            this.publish('console_output', tenantId, { serverId, line: `[daemon error] ${arg0}` });
          }
          break;
        default:
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (entry.closing || entry.ws !== ws) return;
      entry.ws = null;
      entry.authenticated = false;
      this.publish('console_connection', tenantId, { serverId, state: 'connecting' });
      this.scheduleReconnect(entry, 1500);
    });
    ws.on('error', () => {
      if (entry.closing || entry.ws !== ws) return;
      try {
        ws.close();
      } catch {}
      this.scheduleReconnect(entry, 1500);
    });
  }

  private publish(type: LiveUpdateType, tenantId: string, data: unknown) {
    this.sseBroadcaster.broadcast({
      type,
      tenantId,
      data,
    });
  }

  private resetIdleTimer(entry: RelayEntry) {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
    }
    entry.idleTimer = setTimeout(() => {
      // Close the websocket after the idle timeout to save resources; attach() reconnects on demand
      if (entry.ws) {
        const ws = entry.ws;
        entry.ws = null;
        try {
          ws.terminate();
        } catch {}
        this.scheduleReconnect(entry, 1500);
      }
    }, ConsoleRelayManager.IDLE_MS);
  }
}
