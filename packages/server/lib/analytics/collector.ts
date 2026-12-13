import type { HeliaDBClient, HeliaDB } from '../../db';
import type { PteroClient } from '../ptero';
import { MINUTE, type AnalyticsState, type Observation } from './types';
import { recordObservations, pruneAnalytics } from './store';

interface NodeReading {
  state?: string;
  is_suspended?: boolean;
  utilization?: {
    cpu_absolute?: number;
    memory_bytes?: number;
    disk_bytes?: number;
    uptime?: number;
    network?: { rx_bytes?: number; tx_bytes?: number };
  };
  configuration?: { uuid?: string };
}
interface ServerRow {
  id: string;
  pteroServerId: number;
}
const metric = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
export function observationFromReading(
  serverId: string,
  nodeId: number | null,
  at: number,
  reading?: NodeReading,
  panelStatus?: string | null,
): Observation {
  const state: AnalyticsState =
    panelStatus === 'installing'
      ? 'installing'
      : panelStatus === 'suspended' || reading?.is_suspended
        ? 'suspended'
        : reading && ['running', 'offline', 'starting', 'stopping'].includes(reading.state ?? '')
          ? (reading.state as AnalyticsState)
          : 'unknown';
  const usage = reading?.utilization;
  const known =
    !!usage &&
    ['running', 'offline', 'starting', 'stopping'].includes(state) &&
    [usage.cpu_absolute, usage.memory_bytes, usage.disk_bytes].every((value) => metric(value) !== null);
  return {
    serverId,
    nodeId,
    at,
    state,
    cpu: known ? metric(usage.cpu_absolute) : null,
    memory: known ? metric(usage.memory_bytes) : null,
    disk: known ? metric(usage.disk_bytes) : null,
    rxTotal: known ? metric(usage.network?.rx_bytes) : null,
    txTotal: known ? metric(usage.network?.tx_bytes) : null,
    uptime: known ? metric(usage.uptime) : null,
  };
}

export function createAnalyticsCollector({
  client,
  adapter,
  ptero,
  enabled,
}: {
  client: HeliaDBClient;
  adapter: HeliaDB['adapter'];
  ptero: PteroClient;
  enabled: boolean;
}) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: Promise<void> | undefined;
  let stopped = false;
  let lastPrune = 0;
  const abort = new AbortController();
  const connections = new Map<number, { until: number; baseUrl: string; token: string }>();
  async function collect() {
    if (active) return active;
    active = (async () => {
      const at = Date.now();
      const ours = (await client`SELECT id, pteroServerId FROM servers`) as ServerRow[];
      if (!ours.length || stopped) return;
      const [panel, nodes] = await Promise.all([ptero.fetchAllServers(), ptero.listNodes()]);
      const ourIds = new Set(ours.map((server) => server.pteroServerId));
      const relevant = new Set(panel.filter((server) => ourIds.has(server.id)).map((server) => Number(server.node)));
      const readings = new Map<number, Map<string, NodeReading>>();
      await Promise.allSettled(
        nodes
          .filter((node) => relevant.has(node.id))
          .map(async (node) => {
            try {
              let connection = connections.get(node.id);
              if (!connection || connection.until < Date.now()) {
                connection = { ...(await ptero.getNodeConnection(node.id)), until: Date.now() + 5 * MINUTE };
                connections.set(node.id, connection);
              }
              const response = await fetch(`${connection.baseUrl}/api/servers`, {
                headers: { Authorization: `Bearer ${connection.token}` },
                signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]),
              });
              if (!response.ok) throw new Error(`Node returned ${response.status}`);
              const data: unknown = await response.json();
              if (!Array.isArray(data)) throw new Error('Invalid node metrics response');
              const map = new Map<string, NodeReading>();
              for (const item of data as NodeReading[])
                if (item?.configuration?.uuid) map.set(item.configuration.uuid, item);
              readings.set(node.id, map);
            } catch {
              connections.delete(node.id);
              // An unreachable node is missing data, never evidence that all its servers stopped.
              console.warn(`[Analytics] Node ${node.id} metrics unavailable`);
            }
          }),
      );
      if (stopped) return;
      const byId = new Map(panel.map((server) => [server.id, server]));
      const observations = ours.map((server) => {
        const upstream = byId.get(server.pteroServerId);
        const nodeId = upstream?.node != null ? Number(upstream.node) : null;
        return observationFromReading(
          server.id,
          nodeId,
          at,
          upstream && nodeId != null ? readings.get(nodeId)?.get(upstream.uuid) : undefined,
          upstream?.status,
        );
      });
      await recordObservations(client, adapter, observations);
      if (Date.now() - lastPrune > 60 * MINUTE) {
        await pruneAnalytics(client);
        lastPrune = Date.now();
      }
    })().finally(() => {
      active = undefined;
    });
    return active;
  }
  async function tick() {
    try {
      await collect();
    } catch (error) {
      console.warn('[Analytics] Collection failed:', error instanceof Error ? error.message : 'Unknown error');
    } finally {
      if (!stopped)
        timer = setTimeout(
          () => {
            void tick();
          },
          MINUTE - (Date.now() % MINUTE) + 100,
        );
    }
  }
  return {
    collect,
    start() {
      if (!enabled || timer || active || stopped) return;
      void tick();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      abort.abort();
      await active?.catch(() => {});
    },
  };
}
