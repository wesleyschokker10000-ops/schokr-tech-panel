import type { PteroHttp } from './http';
import type {
  PteroClient,
  PteroEggVariableAttributes,
  PteroMaybeWrapped,
  PteroServerAttributes,
  PteroServerContainer,
  PteroServerRelationships,
  ServerStartupVariable,
} from './types';

type PteroStartupVariableEntry = PteroMaybeWrapped<PteroEggVariableAttributes>;

/**
 * `GET /servers/:id?include=egg,variables` response; the code tolerates the
 * attributes/relationships appearing at several nesting levels.
 */
interface PteroStartupServerResponse {
  object?: string;
  attributes?: PteroServerAttributes;
  data?: {
    object?: string;
    attributes?: PteroServerAttributes;
    relationships?: PteroServerRelationships;
  };
  relationships?: PteroServerRelationships;
  meta?: { startup_variables?: PteroStartupVariableEntry[] };
}

export function createStartupOps(
  http: PteroHttp,
): Pick<PteroClient, 'getServerStartup' | 'updateServerStartup' | 'updateServerBuild'> {
  const { appGet, appPatch } = http;

  return {
    async getServerStartup(serverId) {
      const json = await appGet<PteroStartupServerResponse>(`/servers/${serverId}?include=egg,variables`);
      const root =
        json?.attributes && Object.keys(json).length === 2 && json.object
          ? json
          : json?.data && json.data.attributes
            ? json.data
            : json;
      const attrs: Partial<PteroServerAttributes> = root?.attributes ?? {};
      const container: Partial<PteroServerContainer> = attrs.container ?? {};
      const rawEnvironment = container.environment ?? attrs.environment ?? {};
      const resolvedEnv = (rawEnvironment && typeof rawEnvironment === 'object' ? rawEnvironment : {}) || {};
      const environment: Record<string, string> = {};
      Object.entries(resolvedEnv).forEach(([key, value]) => {
        environment[String(key)] = value == null ? '' : String(value);
      });

      const relationships: PteroServerRelationships =
        root?.relationships ?? json?.relationships ?? json?.data?.relationships ?? attrs.relationships ?? {};
      let variableEntries: PteroStartupVariableEntry[] = [];
      if (Array.isArray(relationships?.variables)) {
        variableEntries = relationships.variables;
      } else if (Array.isArray(relationships?.variables?.data)) {
        variableEntries = relationships.variables.data;
      } else if (Array.isArray(json?.meta?.startup_variables)) {
        variableEntries = json.meta.startup_variables;
      }

      const hiddenVariableKeys = new Set<string>();
      const variableMap = new Map<string, ServerStartupVariable>();
      const pushVariable = (variable: Partial<ServerStartupVariable>) => {
        if (!variable.key) return;
        const key = variable.key;
        const existing = variableMap.get(key) ?? {
          id: variable.id ?? key,
          key,
          name: variable.name ?? key,
          description: variable.description ?? '',
          defaultValue: variable.defaultValue ?? '',
          serverValue: variable.serverValue ?? environment[key] ?? '',
          rules: variable.rules ?? null,
          isEditable: variable.isEditable ?? true,
          isViewable: variable.isViewable ?? !hiddenVariableKeys.has(key),
        };
        const merged: ServerStartupVariable = {
          ...existing,
          ...variable,
          key,
          serverValue: variable.serverValue ?? existing.serverValue ?? environment[key] ?? '',
          defaultValue: variable.defaultValue ?? existing.defaultValue ?? '',
          isEditable: variable.isEditable ?? existing.isEditable ?? true,
          isViewable: hiddenVariableKeys.has(key) ? false : (variable.isViewable ?? existing.isViewable ?? true),
        };
        variableMap.set(key, merged);
      };

      variableEntries.forEach((entry) => {
        const attr: Partial<PteroEggVariableAttributes> = entry?.attributes ?? entry ?? {};
        const key = attr.env_variable ?? attr.variable ?? attr.key ?? (typeof entry === 'string' ? entry : undefined);
        if (!key) return;
        const isViewable =
          attr.user_viewable !== false &&
          attr.user_viewable !== 0 &&
          attr.user_viewable !== '0' &&
          attr.is_visible !== false;
        if (!isViewable) {
          hiddenVariableKeys.add(String(key));
        }
        pushVariable({
          id: attr.id ?? key,
          key: String(key),
          name: attr.name ?? attr.friendly_name ?? String(key),
          description: attr.description ?? '',
          defaultValue: attr.default_value != null ? String(attr.default_value) : '',
          serverValue: attr.server_value != null ? String(attr.server_value) : (environment[String(key)] ?? ''),
          rules: attr.rules ?? null,
          // Legacy panels may return 0/1 or '0'/'1' here instead of booleans;
          // downstream consumers guard with `typeof === 'boolean'` checks, so
          // the raw value is preserved as-is (see lib/servers/mappers.ts).
          isEditable: (attr.is_editable ?? attr.user_editable ?? attr.user_viewable ?? true) as boolean,
          isViewable,
        });
      });

      Object.keys(environment).forEach((key) => {
        if (!variableMap.has(key)) {
          pushVariable({
            key,
            serverValue: environment[key],
            defaultValue: '',
            description: '',
            name: key,
            isEditable: true,
            isViewable: !hiddenVariableKeys.has(key),
          });
        }
      });

      const variables = Array.from(variableMap.values())
        .filter((variable) => variable.isViewable)
        .toSorted((a, b) => a.name.localeCompare(b.name));

      // Hidden (user_viewable=false) values must not leave this module via the
      // environment map either; writers needing the full env read `raw`
      const visibleEnvironment: Record<string, string> = { ...environment };
      hiddenVariableKeys.forEach((key) => {
        delete visibleEnvironment[key];
      });

      const image =
        (container.image != null ? String(container.image) : undefined) ??
        (attrs.image != null ? String(attrs.image) : undefined) ??
        (attrs.docker_image != null ? String(attrs.docker_image) : '') ??
        '';

      const eggRelationship = relationships?.egg;
      const eggRelationshipData = eggRelationship?.data ?? eggRelationship?.attributes ?? null;
      const eggAttributes = eggRelationshipData?.attributes ?? eggRelationshipData;
      const dockerImages = Object.fromEntries(
        Object.entries(eggAttributes?.docker_images ?? {}).filter(
          ([label, candidate]) => label.trim() && typeof candidate === 'string' && candidate.trim(),
        ),
      );
      const eggIdRaw =
        (eggRelationshipData &&
          (eggRelationshipData.id ??
            eggRelationshipData.egg_id ??
            eggRelationshipData?.attributes?.id ??
            eggRelationshipData?.attributes?.egg_id)) ??
        attrs.egg ??
        attrs.eggId ??
        attrs.egg_id ??
        null;
      const eggId = eggIdRaw == null ? null : typeof eggIdRaw === 'number' ? eggIdRaw : Number(eggIdRaw);

      return {
        startup:
          container.startup_command != null
            ? String(container.startup_command)
            : container.startup != null
              ? String(container.startup)
              : attrs.startup != null
                ? String(attrs.startup)
                : '',
        dockerImage: image,
        dockerImages,
        eggId: Number.isFinite(eggId) ? eggId : null,
        environment: visibleEnvironment,
        variables,
        raw: json,
      };
    },
    async updateServerStartup(serverId, payload) {
      const body: Record<string, unknown> = {};
      if (payload.startup !== undefined) body.startup = payload.startup;
      if (payload.image !== undefined) body.image = payload.image;
      if (payload.environment !== undefined) body.environment = payload.environment;
      if (payload.eggId !== undefined) body.egg = payload.eggId;
      if (payload.skipScripts !== undefined) body.skip_scripts = payload.skipScripts;
      await appPatch(`/servers/${serverId}/startup`, body);
    },
    async updateServerBuild(serverId, payload) {
      const body: Record<string, unknown> = {
        ...(payload.allocation != null ? { allocation: Number(payload.allocation) } : {}),
        memory: Number(payload.memory),
        disk: Number(payload.disk),
        cpu: Number(payload.cpu),
        swap: payload.swap != null ? Number(payload.swap) : 0,
        io: payload.io != null ? Number(payload.io) : 500,
        ...(payload.threads !== undefined ? { threads: payload.threads } : {}),
        ...(payload.feature_limits ? { feature_limits: payload.feature_limits } : {}),
      };
      await appPatch(`/servers/${serverId}/build`, body);
    },
  };
}
