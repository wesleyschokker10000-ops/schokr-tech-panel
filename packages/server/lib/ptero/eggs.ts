import type { EggRecord } from '../../../types/index';
import type { PteroHttp } from './http';
import { PteroHttpError } from './http';
import type { PteroClient, PteroEggAttributes, PteroListResponse, PteroNestAttributes } from './types';

const PER_PAGE = 100;

export function createEggOps(http: PteroHttp): Pick<PteroClient, 'fetchEggs'> {
  const { appGet } = http;

  function environmentFor(egg: PteroEggAttributes): Record<string, string> {
    const environment: Record<string, string> = {};
    const variables = egg.relationships?.variables?.data ?? [];
    if (!Array.isArray(variables)) return environment;
    for (const variable of variables) {
      const attrs = variable.attributes;
      if (attrs?.env_variable && attrs?.default_value != null) {
        environment[attrs.env_variable] = String(attrs.default_value);
      }
    }
    return environment;
  }

  function recordFor(egg: PteroEggAttributes, nestId: number): EggRecord {
    return {
      id: crypto.randomUUID(),
      nestId,
      eggId: egg.id,
      name: egg.name,
      dockerImage: egg.docker_image,
      startup: egg.startup,
      environment: environmentFor(egg),
    };
  }

  /** Pterodactyl 2.0: nests are gone; eggs are listed directly and grouped by tags. */
  async function fetchV2Eggs(): Promise<EggRecord[]> {
    const eggs: EggRecord[] = [];
    let page = 1;
    let pages = 1;
    while (page <= pages) {
      const json = await appGet<PteroListResponse<PteroEggAttributes>>(
        `/eggs?page=${page}&per_page=${PER_PAGE}&include=variables`,
      );
      for (const entry of json.data ?? []) {
        const attrs = entry.attributes;
        if (!attrs) continue;
        eggs.push(recordFor(attrs, Number(attrs.legacy_nest_id ?? 0)));
      }
      pages = Math.max(1, Number(json.meta?.pagination?.total_pages ?? 1));
      if (!Number.isInteger(pages) || pages > 10_000) throw new Error('Invalid panel pagination');
      page++;
    }
    return eggs;
  }

  /** Pterodactyl 1.x: eggs live under nests. */
  async function fetchV1Eggs(): Promise<EggRecord[]> {
    const eggs: EggRecord[] = [];
    let nestPage = 1;
    let nestPages = 1;
    while (nestPage <= nestPages) {
      const nestsJson = await appGet<PteroListResponse<PteroNestAttributes>>(
        `/nests?page=${nestPage}&per_page=${PER_PAGE}`,
      );
      const nests = nestsJson?.data ?? [];
      for (const nest of nests) {
        const nestId = nest.attributes.id;
        let page = 1;
        let pages = 1;
        while (page <= pages) {
          const ejson = await appGet<PteroListResponse<PteroEggAttributes>>(
            `/nests/${nestId}/eggs?page=${page}&per_page=${PER_PAGE}&include=variables`,
          );
          for (const entry of ejson.data ?? []) {
            if (entry.attributes) eggs.push(recordFor(entry.attributes, nestId));
          }
          pages = Math.max(1, Number(ejson.meta?.pagination?.total_pages ?? 1));
          if (!Number.isInteger(pages) || pages > 10_000) throw new Error('Invalid panel pagination');
          page++;
        }
      }
      nestPages = Math.max(1, Number(nestsJson.meta?.pagination?.total_pages ?? 1));
      if (!Number.isInteger(nestPages) || nestPages > 10_000) throw new Error('Invalid panel pagination');
      nestPage++;
    }
    return eggs;
  }

  return {
    async fetchEggs() {
      try {
        return await fetchV2Eggs();
      } catch (error) {
        // A 2.0 panel returns 404 for the removed nest endpoints, and 1.x
        // returns 404 for the tag-era egg endpoint. Try the other shape once.
        if (error instanceof PteroHttpError && error.status === 404) return await fetchV1Eggs();
        throw error;
      }
    },
  };
}
