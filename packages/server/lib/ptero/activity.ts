import type { PteroHttp } from './http';
import type { PteroActivityAttributes, PteroClient, PteroListResponse } from './types';

export function createActivityOps(http: PteroHttp): Pick<PteroClient, 'listServerActivity'> {
  const { clientGet } = http;

  return {
    async listServerActivity(serverIdentifier: string) {
      const json = await clientGet<PteroListResponse<PteroActivityAttributes>>(`/servers/${serverIdentifier}/activity`);
      const data = Array.isArray(json?.data) ? json.data : [];
      return data.map((entry) => {
        const attrs: Partial<PteroActivityAttributes> = entry?.attributes ?? {};
        return {
          uuid: String(attrs.uuid ?? attrs.id ?? crypto.randomUUID()),
          action: String(attrs.event ?? attrs.action ?? 'unknown'),
          description: attrs.description != null ? String(attrs.description) : '',
          occurredAt: attrs.timestamp ?? attrs.created_at ?? new Date().toISOString(),
          ip: attrs.ip != null ? String(attrs.ip) : attrs.ip_address != null ? String(attrs.ip_address) : null,
          metadata: attrs.metadata && typeof attrs.metadata === 'object' ? attrs.metadata : null,
          raw: entry,
        };
      });
    },
  };
}
