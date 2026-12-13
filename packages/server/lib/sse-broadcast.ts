import { EventEmitter } from 'node:events';

export type LiveUpdateType =
  | 'tenant_created'
  | 'tenant_updated'
  | 'tenant_deleted'
  | 'server_created'
  | 'server_deleted'
  | 'server_updated'
  | 'resources_updated'
  | 'member_added'
  | 'member_removed'
  | 'member_role_updated'
  | 'backup_progress'
  | 'console_output'
  | 'console_connection'
  | 'server_stats'
  | 'server_status'
  | 'install_started'
  | 'install_output'
  | 'install_completed'
  | 'credits_updated'
  | 'afk_stats';

export interface LiveUpdateData {
  type: LiveUpdateType;
  tenantId?: string;
  data: unknown;
  userId?: string;
}

interface SSEClient {
  userId: string;
  tenantIds: Set<string>;
  writeToClient: (data: LiveUpdateData) => void;
  close?: () => void;
  accept?: (data: LiveUpdateData) => boolean;
  authorize?: (data: LiveUpdateData) => Promise<boolean>;
  pending: Promise<void>;
  pendingCount: number;
}

export class SSEBroadcaster extends EventEmitter {
  private clients: Map<string, SSEClient> = new Map();
  private clientsByTenant: Map<string, Set<string>> = new Map();
  private messageQueue: Map<string, LiveUpdateData[]> = new Map();
  private queueSize = 100;

  registerClient(
    clientId: string,
    userId: string,
    tenantIds: string[],
    client: {
      write: (data: LiveUpdateData) => void;
      authorize?: (data: LiveUpdateData) => Promise<boolean>;
      close?: () => void;
      accept?: (data: LiveUpdateData) => boolean;
    },
  ): void {
    this.clients.set(clientId, {
      userId,
      tenantIds: new Set(tenantIds),
      writeToClient: client.write,
      close: client.close,
      accept: client.accept,
      authorize: client.authorize,
      pending: Promise.resolve(),
      pendingCount: 0,
    });

    for (const tenantId of tenantIds) {
      let set = this.clientsByTenant.get(tenantId);
      if (!set) {
        set = new Set();
        this.clientsByTenant.set(tenantId, set);
      }
      set.add(clientId);

      const queued = this.messageQueue.get(tenantId) || [];
      for (const msg of queued) {
        try {
          this.dispatch(clientId, msg);
        } catch (error) {
          console.error('[SSE] Failed to send queued message:', error);
        }
      }
    }
  }

  unregisterClient(clientId: string): void {
    const c = this.clients.get(clientId);
    if (c) {
      for (const tenantId of c.tenantIds) {
        const set = this.clientsByTenant.get(tenantId);
        if (set) {
          set.delete(clientId);
          if (set.size === 0) {
            this.clientsByTenant.delete(tenantId);
            this.messageQueue.delete(tenantId);
          }
        }
      }
    }
    this.clients.delete(clientId);
  }

  private disconnectClient(clientId: string): void {
    const client = this.clients.get(clientId);
    this.unregisterClient(clientId);
    client?.close?.();
  }

  private dispatch(clientId: string, update: LiveUpdateData): void {
    const client = this.clients.get(clientId);
    if (!client) return;
    if (client.accept && !client.accept(update)) return;
    if (!client.authorize) {
      client.writeToClient(update);
      return;
    }
    // A slow consumer must not retain an unlimited chain of authorization queries and log messages.
    if (client.pendingCount >= 500) {
      this.disconnectClient(clientId);
      return;
    }
    client.pendingCount++;
    client.pending = client.pending
      .then(async () => {
        if (this.clients.get(clientId) !== client) return;
        if ((await client.authorize!(update)) && this.clients.get(clientId) === client) client.writeToClient(update);
      })
      .catch((error) => {
        console.error('[SSE] Delivery failed:', error);
        this.disconnectClient(clientId);
      })
      .finally(() => {
        client.pendingCount--;
      });
  }

  broadcast(update: LiveUpdateData): void {
    const dispatchedClientIds = new Set<string>();

    if (update.tenantId) {
      const subscribers = this.clientsByTenant.get(update.tenantId);
      if (subscribers) {
        // Replay log text only; historical lifecycle/connection events are not current server state.
        if (update.type === 'console_output' || update.type === 'install_output') {
          const queue = this.messageQueue.get(update.tenantId) || [];
          queue.push(update);
          if (queue.length > this.queueSize) queue.shift();
          this.messageQueue.set(update.tenantId, queue);
        }

        for (const clientId of subscribers) {
          const client = this.clients.get(clientId);
          if (client) {
            try {
              this.dispatch(clientId, update);
              dispatchedClientIds.add(clientId);
            } catch (error) {
              console.error('[SSE] Error sending to client:', error);
              this.disconnectClient(clientId);
            }
          }
        }
      }
    } else {
      for (const [clientId, client] of this.clients) {
        if (update.userId && update.userId !== client.userId) continue;
        try {
          this.dispatch(clientId, update);
          dispatchedClientIds.add(clientId);
        } catch (error) {
          console.error('[SSE] Error sending to client:', error);
          this.disconnectClient(clientId);
        }
      }
    }

    // Targeted user updates should reach that user even if the tenant subscription is stale.
    if (update.userId) {
      for (const [clientId, client] of this.clients) {
        if (client.userId !== update.userId) continue;
        if (dispatchedClientIds.has(clientId)) continue;
        try {
          this.dispatch(clientId, update);
        } catch (error) {
          console.error('[SSE] Error sending targeted update:', error);
          this.disconnectClient(clientId);
        }
      }
    }

    try {
      this.emit('update', update);
    } catch (error) {
      console.error('[SSE] Observer failed:', error);
    }
  }
}

export function createSSEBroadcaster(): SSEBroadcaster {
  return new SSEBroadcaster();
}
