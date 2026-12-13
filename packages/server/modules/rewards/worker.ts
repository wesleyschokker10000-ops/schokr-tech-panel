import type { ServerModuleContext } from '../../lib/modules';
import { accrueAfk } from '../../lib/rewards/afk';
import { AFK_INTERVAL_MS } from '@heliactyl/economy';
import type { SSEBroadcaster } from '../../lib/sse-broadcast';

/** Own the timer per application instance; stopping an app stops its reward worker. */
export function initializeAFKWorker({
  db,
  config,
  broadcaster,
}: Pick<ServerModuleContext, 'db' | 'config'> & { broadcaster?: SSEBroadcaster }) {
  let pending: Promise<void> | null = null;
  let stopped = false;
  const tick = () => {
    if (stopped) return Promise.resolve();
    if (pending) return pending;
    pending = accrueAfk(db.client, Date.now(), config.oauth?.discord?.enabled === true)
      .then(async (awarded) => {
        if (!awarded || !broadcaster) return;
        const wallets = await db.client<Array<{ id: string; creditsCents: number }>>`
          SELECT DISTINCT t.id, t.creditsCents FROM tenants t
          JOIN afk_sessions a ON a.tenantId = t.id WHERE a.expiresAt >= ${Date.now()}`;
        for (const wallet of wallets) {
          broadcaster.broadcast({
            type: 'credits_updated',
            tenantId: wallet.id,
            data: { tenantId: wallet.id, balanceCents: Number(wallet.creditsCents) },
          });
        }
      })
      .catch((error: unknown) => console.error('[Rewards] AFK accrual failed:', error))
      .finally(() => {
        pending = null;
      });
    return pending;
  };
  const timer =
    config.jobs?.enabled === false
      ? null
      : setInterval(() => {
          void tick();
        }, AFK_INTERVAL_MS);
  timer?.unref();
  return {
    tick,
    stop: async () => {
      stopped = true;
      if (timer) clearInterval(timer);
      await pending;
    },
  };
}
