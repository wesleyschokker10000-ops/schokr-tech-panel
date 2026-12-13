import type { PteroHttp } from './http';
import type {
  PteroClient,
  PteroItemResponse,
  PteroListResponse,
  PteroServerAttributes,
  PteroServerRelationships,
  PteroSftpDetails,
  PteroWebSocketCredentialsResponse,
} from './types';

/** `POST /servers` response; tolerates both wrapped and bare shapes. */
type PteroCreatedServerResponse = PteroServerAttributes & { attributes?: PteroServerAttributes };

/** `GET /servers/:id?include=node`; relationships read at both nesting levels. */
type PteroServerDetailsResponse = PteroItemResponse<PteroServerAttributes> & {
  relationships?: PteroServerRelationships;
};

export function createServerOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  | 'setServerSuspended'
  | 'createServer'
  | 'deleteServer'
  | 'fetchAllServers'
  | 'getWebSocketCredentials'
  | 'sendPowerSignal'
  | 'sendCommand'
  | 'getServerDetails'
  | 'getServerLifecycle'
  | 'updateServerDetails'
  | 'reinstallServerByIdentifier'
> {
  const { appGet, appPost, appPatch, appDelete, clientGet, clientPost } = http;

  return {
    async setServerSuspended(id, suspended) {
      await appPost(`/servers/${id}/${suspended ? 'suspend' : 'unsuspend'}`, {});
    },
    async createServer(spec) {
      const json = await appPost<PteroCreatedServerResponse>('/servers', spec);
      return {
        id: json?.attributes?.id ?? json?.id,
        uuid: json?.attributes?.uuid ?? json?.uuid,
        identifier: json?.attributes?.identifier ?? json?.identifier,
        name: json?.attributes?.name ?? json?.name,
      };
    },
    async deleteServer(serverId) {
      await appDelete(`/servers/${serverId}`);
    },
    async fetchAllServers() {
      const result: PteroServerAttributes[] = [];
      let pages = 1;
      for (let page = 1; page <= pages; page++) {
        const json = await appGet<PteroListResponse<PteroServerAttributes>>(`/servers?page=${page}&per_page=100`);
        result.push(...(json.data ?? []).map((d) => d.attributes));
        pages = Math.max(1, Number(json.meta?.pagination?.total_pages ?? 1));
        if (!Number.isInteger(pages) || pages > 10000) throw new Error('Invalid panel pagination');
      }
      return result;
    },
    async getWebSocketCredentials(serverIdentifier: string) {
      const json = await clientGet<PteroWebSocketCredentialsResponse>(`/servers/${serverIdentifier}/websocket`);
      return {
        token: json.data?.token || json.token,
        socket: json.data?.socket || json.socket,
      };
    },
    async sendPowerSignal(serverIdentifier: string, signal: 'start' | 'stop' | 'restart' | 'kill') {
      const body = { signal };
      await clientPost(`/servers/${serverIdentifier}/power`, body);
    },
    async sendCommand(serverIdentifier: string, command: string) {
      const body = { command };
      await clientPost(`/servers/${serverIdentifier}/command`, body);
    },
    async getServerLifecycle(serverIdentifier) {
      // The client server view is explicitly accessible during transfers/installations.
      // Unlike resources/websocket endpoints, it reads panel metadata without contacting Wings.
      const json = await clientGet<{
        attributes: { status?: string | null; is_transferring?: boolean; is_installing?: boolean };
      }>(`/servers/${serverIdentifier}`);
      const attrs = json.attributes;
      return {
        status: attrs.status ?? null,
        transferring: attrs.is_transferring === true,
        installing:
          attrs.status === 'installing' || (attrs.is_installing === true && attrs.status !== 'install_failed'),
      };
    },
    async getServerDetails(serverId) {
      const json = await appGet<PteroServerDetailsResponse>(`/servers/${serverId}?include=node`);
      const attrs: Partial<PteroServerAttributes> = json?.attributes ?? {};
      const sftp: Partial<PteroSftpDetails> = attrs?.sftp_details ?? {};
      const nodeRel =
        json?.relationships?.node?.attributes ?? json?.attributes?.relationships?.node?.attributes ?? null;
      const nodeAttributes = nodeRel
        ? {
            id: nodeRel.id ?? null,
            name: nodeRel.name ?? null,
            fqdn: nodeRel.fqdn ?? null,
            scheme: nodeRel.scheme ?? null,
            public: nodeRel.public ?? null,
          }
        : {
            id: attrs.node ?? null,
            // nodeRel is null on this branch, so `nodeRel?.name ?? null` always
            // evaluated to null; written literally to satisfy the narrowed type.
            name: null,
            fqdn: null,
            scheme: null,
            public: null,
          };
      const resolvedHost = (() => {
        const candidate = sftp?.ip ?? sftp?.host ?? '';
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          return candidate.trim();
        }
        if (typeof candidate === 'number') {
          return String(candidate);
        }
        if (nodeAttributes.fqdn && String(nodeAttributes.fqdn).trim().length > 0) {
          return String(nodeAttributes.fqdn).trim();
        }
        return '';
      })();
      const resolvedPort = sftp.port != null ? Number(sftp.port) : 2022;
      const resolvedUrl = (() => {
        if (!resolvedHost) return '';
        const hasScheme = typeof resolvedHost === 'string' && resolvedHost.startsWith('sftp://');
        const base = hasScheme ? resolvedHost : `sftp://${resolvedHost}`;
        const withoutScheme = hasScheme ? resolvedHost.slice('sftp://'.length) : resolvedHost;
        const hasExplicitPort = /:[0-9]+$/.test(withoutScheme);
        if (hasExplicitPort) {
          return base;
        }
        return `${base}:${resolvedPort}`;
      })();
      return {
        name: String(attrs.name ?? ''),
        description: attrs.description != null ? String(attrs.description) : '',
        sftp: {
          host: resolvedHost,
          port: resolvedPort,
          username: String(attrs.uuidShort ?? attrs.identifier ?? ''),
          url: resolvedUrl,
        },
        node: nodeAttributes,
        raw: json,
      };
    },
    async updateServerDetails(serverId, payload) {
      const body = {
        name: payload.name,
        user: payload.userId,
        description: payload.description ?? '',
        external_id: payload.externalId ?? null,
      };
      await appPatch(`/servers/${serverId}/details`, body);
    },
    async reinstallServerByIdentifier(serverIdentifier: string) {
      await clientPost(`/servers/${serverIdentifier}/settings/reinstall`, {});
    },
  };
}
