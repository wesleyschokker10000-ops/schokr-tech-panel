import type { PteroHttp } from './http';
import type { PteroClient, PteroListResponse, PteroMaybeWrapped, PteroNodeAttributes } from './types';

export function createNodeOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  'listNodes' | 'getNodeConnection' | 'listNodeAllocations' | 'transferServer' | 'cancelServerTransfer'
> {
  const { appGet, appPost } = http;
  const connections = new Map<number, { until: number; value: { baseUrl: string; token: string } }>();

  return {
    async getNodeConnection(nodeId: number) {
      const cached = connections.get(nodeId);
      if (cached && cached.until > Date.now()) return cached.value;
      const [node, configuration] = await Promise.all([
        appGet<{ attributes?: PteroNodeAttributes; data?: { attributes?: PteroNodeAttributes } }>(`/nodes/${nodeId}`),
        appGet<{ token?: string }>(`/nodes/${nodeId}/configuration`),
      ]);
      const attrs = node.attributes ?? node.data?.attributes;
      const scheme = attrs?.scheme;
      const fqdn = attrs?.fqdn;
      const port = Number(attrs?.daemon_listen);
      if (!configuration.token || !fqdn || scheme !== 'https' || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error('Invalid node connection details');
      }
      const url = new URL(`${scheme}://${fqdn}:${port}`);
      if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
        throw new Error('Invalid node address');
      const value = { baseUrl: url.origin, token: configuration.token };
      connections.set(nodeId, { until: Date.now() + 60_000, value });
      return value;
    },
    async listNodeAllocations(nodeId: number) {
      const allocations: Array<{ id: number; ip: string; port: number; assigned: boolean }> = [];
      let page = 1;
      let pages = 1;
      while (page <= pages) {
        const json = await appGet<PteroListResponse<{ id: number; ip: string; port: number; assigned?: boolean }>>(
          `/nodes/${nodeId}/allocations?page=${page}&per_page=100`,
        );
        for (const item of json.data ?? []) {
          const a = item.attributes;
          allocations.push({ id: Number(a.id), ip: String(a.ip), port: Number(a.port), assigned: Boolean(a.assigned) });
        }
        pages = Math.max(1, Number(json.meta?.pagination?.total_pages ?? 1));
        if (!Number.isInteger(pages) || pages > 10_000) throw new Error('Invalid panel pagination');
        page++;
      }
      return allocations;
    },
    async cancelServerTransfer(serverId: number) {
      await appPost(`/servers/${serverId}/altare-transfer/cancel`, {});
    },
    async transferServer(serverId: number, nodeId: number, allocationId: number, additional: number[]) {
      await appPost(`/servers/${serverId}/altare-transfer`, {
        node_id: nodeId,
        allocation_id: allocationId,
        allocation_additional: additional,
      });
    },
    async listNodes() {
      const data: PteroMaybeWrapped<PteroNodeAttributes>[] = [];
      let page = 1;
      let pages = 1;
      while (page <= pages) {
        const json = await appGet<PteroListResponse<PteroNodeAttributes>>(`/nodes?page=${page}&per_page=100`);
        data.push(...(Array.isArray(json?.data) ? json.data : []));
        pages = Math.max(1, Number(json.meta?.pagination?.total_pages ?? 1));
        if (!Number.isInteger(pages) || pages > 10_000) throw new Error('Invalid panel pagination');
        page++;
      }
      return data.map((item: PteroMaybeWrapped<PteroNodeAttributes>) => {
        const attrs = item.attributes ?? item;
        return {
          id: Number(attrs.id ?? 0),
          uuid: String(attrs.uuid ?? ''),
          name: String(attrs.name ?? ''),
          locationId: Number(attrs.location_id ?? 0),
          fqdn: String(attrs.fqdn ?? ''),
          scheme: String(attrs.scheme ?? 'https'),
          behindProxy: Boolean(attrs.behind_proxy ?? false),
          maintenanceMode: Boolean(attrs.maintenance_mode ?? false),
          memory: Number(attrs.memory ?? 0),
          memoryOverallocate: Number(attrs.memory_overallocate ?? 0),
          disk: Number(attrs.disk ?? 0),
          diskOverallocate: Number(attrs.disk_overallocate ?? 0),
          uploadSize: Number(attrs.upload_size ?? 100),
          daemonListen: Number(attrs.daemon_listen ?? 8080),
          daemonSftp: Number(attrs.daemon_sftp ?? 2022),
          daemonBase: String(attrs.daemon_base ?? '/var/lib/pterodactyl/volumes'),
          createdAt: String(attrs.created_at ?? new Date().toISOString()),
          updatedAt: String(attrs.updated_at ?? new Date().toISOString()),
        };
      });
    },
  };
}
