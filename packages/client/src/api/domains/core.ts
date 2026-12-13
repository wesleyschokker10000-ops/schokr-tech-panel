import type { ApiRequest } from '../transport';
import type { EggInfo, LocationInfo, NodeInfo } from '../types';

/** core HTTP endpoints; authentication and response handling are shared by the transport. */
export function createCoreApi(request: ApiRequest) {
  return {
    locations: () => request<{ items: LocationInfo[] }>('api/core/locations'),
    eggs: () => request<{ items: EggInfo[] }>('api/core/eggs'),
    nodes: (locationSlug?: string) =>
      request<{ items: NodeInfo[] }>(
        `api/core/nodes${locationSlug ? `?location=${encodeURIComponent(locationSlug)}` : ''}`,
      ),
  };
}
