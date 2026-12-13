import { createTeamSnapshot, syncTeamSnapshots, snapshotStorageConfigured, withSnapshotLock } from './team-snapshots';
import { getTeamPlan, snapshotPool } from './plus';
import { reconcileAllPlusLocationAccess } from './plus-location';
import type { TenantServerRow } from './servers/queries';
import type { ServerConfig } from '../../types/index';
import type { HeliaDBClient } from '../db/index';
import type { PteroClient } from './ptero';
import type { AuditService } from './audit';
import { runEconomyAbuseScan } from './economy';
import { changeWalletBalance, operationId, runEconomyOperation, WalletError } from './wallet/service';
import { AUTOMATIC_SNAPSHOT_DAILY_CENTS } from './servers/constants';

export interface JobsDeps {
  config: ServerConfig;
  client: HeliaDBClient;
  ptero: PteroClient;
  audit: AuditService;
}

export interface Jobs {
  syncEggsJob: () => Promise<void>;
  reconcileServersJob: () => Promise<void>;
  snapshotsJob: () => Promise<void>;
  plusLocationGraceJob: () => Promise<void>;
  cleanupSessionsJob: () => Promise<void>;
  /** Schedule all background jobs (no-op when config.jobs.enabled is false). */
  start: () => void;
  /** Cancel all scheduled timers. */
  stop: () => Promise<void>;
}

/** Subset of `servers` columns read by the reconcile job. */
interface ServerReconcileRow {
  id: string;
  tenantId: string;
  pteroServerId: number;
  locationId: number;
}

interface SnapshotJobRow extends TenantServerRow {
  id: string;
  tenantId: string;
  pteroIdentifier: string;
  pteroServerId: number;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  snapshotSlots: number;
  lastRunAt: string | Date | null;
}

export function createJobs({ config, client, ptero, audit }: JobsDeps): Jobs {
  async function syncEggsJob() {
    try {
      const eggs = await ptero.fetchEggs();
      // naive replace strategy
      await client`DELETE FROM eggs`;
      const eggRows = eggs.map((e) => ({
        id: e.id,
        nestId: e.nestId,
        eggId: e.eggId,
        name: e.name,
        dockerImage: e.dockerImage,
        startup: e.startup,
        environment: typeof e.environment === 'string' ? e.environment : JSON.stringify(e.environment || {}),
      }));
      if (eggRows.length > 0) {
        await client`INSERT INTO eggs ${client(eggRows)}`;
      }
      console.log('[Jobs] Eggs synced:', eggs.length);
    } catch (e) {
      console.warn('[Jobs] Egg sync failed:', (e as Error).message);
    }
  }

  async function reconcileServersJob() {
    try {
      const panelServers = await ptero.fetchAllServers();
      const nodes = await ptero.listNodes();
      const ours = await (client`SELECT id, tenantId, pteroServerId, locationId FROM servers` as Promise<
        ServerReconcileRow[]
      >);
      const panelById = new Map(panelServers.map((s) => [s.id, s]));
      const locationByNode = new Map(nodes.map((node) => [node.id, node.locationId]));
      for (const s of ours) {
        const panelServer = panelById.get(s.pteroServerId);
        if (!panelServer) {
          // audit drift; do not auto-delete
          await audit.log('00000000-0000-0000-0000-000000000000', 'account:update', 'system', {
            metadata: { serverMissingOnPanel: s.id },
          });
          continue;
        }
        const actualLocation = locationByNode.get(Number(panelServer.node));
        if (actualLocation && actualLocation !== Number(s.locationId) && !panelServer.status) {
          await client`UPDATE servers SET locationId = ${actualLocation} WHERE id = ${s.id}`;
        }
      }
      console.log('[Jobs] Reconcile complete');
    } catch (e) {
      console.warn('[Jobs] Reconcile failed:', (e as Error).message);
    }
  }

  async function plusLocationGraceJob() {
    try {
      await reconcileAllPlusLocationAccess(client, ptero, audit);
    } catch (e) {
      console.warn('[Jobs] Plus location grace failed:', (e as Error).message);
    }
  }

  async function cleanupSessionsJob() {
    try {
      const res = (await client`DELETE FROM user_sessions WHERE expiresAt < ${new Date().toISOString()}`) as
        | { count?: number }
        | null
        | undefined;
      const removed = Number(res?.count || 0);
      if (removed > 0) {
        console.log('[Jobs] Expired sessions purged:', removed);
      }
    } catch (e) {
      console.warn('[Jobs] Session cleanup failed:', (e as Error).message);
    }
  }

  async function snapshotsJob() {
    if (!config.cloudSnapshots?.enabled || !snapshotStorageConfigured()) return;
    try {
      const pending = await client<
        TenantServerRow[]
      >`SELECT s.* FROM servers s WHERE EXISTS (SELECT 1 FROM team_snapshots ts WHERE ts.serverId = s.id AND ts.status = 'processing')`;
      for (const server of pending) {
        try {
          await withSnapshotLock(server.id, () => syncTeamSnapshots(client, ptero, server));
        } catch (error) {
          console.warn('[Snapshots] Archive retry pending for', server.id, (error as Error).message);
        }
      }
      const now = new Date();
      const servers = await (client`
        SELECT s.*, ss.lastRunAt
        FROM servers s
        JOIN server_snapshot_settings ss ON ss.serverId = s.id
        WHERE ss.enabled = 1 AND ss.hourUtc <= ${now.getUTCHours()}
      ` as Promise<SnapshotJobRow[]>);
      const today = now.toISOString().slice(0, 10);
      const dayStart = `${today}T00:00:00.000Z`;
      for (const s of servers) {
        if (s.lastRunAt && new Date(s.lastRunAt).toISOString().slice(0, 10) === today) continue;
        const stamp = new Date().toISOString();
        const claimed =
          await client`UPDATE server_snapshot_settings SET lastRunAt = ${stamp}, updatedAt = ${stamp}, pausedReason = NULL WHERE serverId = ${s.id} AND enabled = 1 AND (lastRunAt IS NULL OR lastRunAt < ${dayStart})`;
        if (!Number(claimed?.count)) continue;
        let charged = false;
        try {
          const pool = await snapshotPool(client, s.tenantId);
          if (pool.used >= pool.limit) {
            await client`UPDATE server_snapshot_settings SET pausedReason = 'Team snapshot storage full' WHERE serverId = ${s.id}`;
            continue;
          }
          const plus = (await getTeamPlan(client, s.tenantId)).plus;
          if (!plus) {
            await runEconomyOperation(client, operationId(`snapshot-charge:${s.id}`, today), {}, (tx) =>
              changeWalletBalance(tx, {
                tenantId: s.tenantId,
                amountCents: -AUTOMATIC_SNAPSHOT_DAILY_CENTS,
                source: 'snapshot_charge',
                description: 'Daily snapshot',
                operationId: `snapshot:${s.id}:${today}`,
              }),
            );
            charged = true;
          }
          await createTeamSnapshot(client, ptero, s, true);
        } catch (e) {
          if (charged) {
            await runEconomyOperation(client, operationId(`snapshot-refund:${s.id}`, today), {}, (tx) =>
              changeWalletBalance(tx, {
                tenantId: s.tenantId,
                amountCents: AUTOMATIC_SNAPSHOT_DAILY_CENTS,
                source: 'snapshot_refund',
                description: 'Daily snapshot refund',
                operationId: `snapshot-refund:${s.id}:${today}`,
              }),
            );
          }
          const reason =
            e instanceof WalletError && !charged ? 'Insufficient credits' : 'Backup failed; review before retrying';
          // Retain today's claim: a lost panel response must not create and refund backups repeatedly.
          await client`UPDATE server_snapshot_settings SET enabled = 0, pausedReason = ${reason} WHERE serverId = ${s.id}`;
          console.warn('[Snapshots Job] Failed for server', s.id, (e as Error).message);
        }
      }
    } catch (e) {
      console.warn('[Snapshots Job] Error:', (e as Error).message);
    }
  }

  const timers: Array<ReturnType<typeof setInterval>> = [];
  const running = new Map<() => Promise<unknown>, Promise<void>>();
  let economyTimeout: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let started = false;

  function runJob(job: () => Promise<unknown>) {
    if (stopped || running.has(job)) return;
    const pending = Promise.resolve()
      .then(job)
      .then(() => {})
      .catch((error: unknown) => console.warn('[Jobs] Job failed:', error))
      .finally(() => {
        running.delete(job);
      });
    running.set(job, pending);
  }

  async function economyScan() {
    try {
      const result = await runEconomyAbuseScan(client);
      if (result.reviewsCreated > 0) console.warn('[Economy] Reviews created:', result.reviewsCreated);
    } finally {
      if (!stopped) scheduleEconomyScan();
    }
  }

  function scheduleEconomyScan() {
    const jitterMinutes = 2 + Math.floor(Math.random() * 5);
    economyTimeout = setTimeout(() => runJob(economyScan), jitterMinutes * 60 * 1000);
  }

  function start() {
    if (started || stopped || config.jobs?.enabled === false) return;
    started = true;
    const eggIntervalMin = config.jobs?.eggSyncIntervalMinutes ?? 10;
    const reconcileIntervalMin = config.jobs?.reconcileIntervalMinutes ?? 30;
    if (config.jobs?.startupRun !== false) {
      [syncEggsJob, reconcileServersJob, snapshotsJob, plusLocationGraceJob, cleanupSessionsJob, economyScan].forEach(
        runJob,
      );
    } else scheduleEconomyScan();
    timers.push(setInterval(() => runJob(syncEggsJob), eggIntervalMin * 60 * 1000));
    timers.push(setInterval(() => runJob(reconcileServersJob), reconcileIntervalMin * 60 * 1000));
    timers.push(setInterval(() => runJob(snapshotsJob), 60 * 1000));
    timers.push(setInterval(() => runJob(plusLocationGraceJob), 5 * 60 * 1000));
    timers.push(setInterval(() => runJob(cleanupSessionsJob), 60 * 60 * 1000));
  }

  async function stop() {
    stopped = true;
    for (const timer of timers) clearInterval(timer);
    if (economyTimeout) clearTimeout(economyTimeout);
    await Promise.all(running.values());
  }

  return { syncEggsJob, reconcileServersJob, snapshotsJob, plusLocationGraceJob, cleanupSessionsJob, start, stop };
}
