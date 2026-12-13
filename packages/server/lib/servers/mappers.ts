/**
 * Data mapping functions for server resources
 */
import type { AppEnv } from '../hono-env';
import type { ServerActivityRecord, ServerStartupConfig } from '../ptero';
import type { PteroActivityAttributes } from '../ptero/types';

export interface NetworkAllocationResponse {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
  displayHost: string;
  displayAddress: string;
}

export function mapNetworkAllocation(allocation: {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isDefault: boolean;
}): NetworkAllocationResponse {
  const ip = allocation.ip;
  const alias = allocation.ipAlias && allocation.ipAlias.trim() ? allocation.ipAlias.trim() : null;
  const host = alias ?? ip;
  const displayAddress = `${host}:${allocation.port}`;
  return {
    id: Number(allocation.id),
    ip,
    ipAlias: alias,
    port: Number(allocation.port),
    notes: allocation.notes ?? null,
    isPrimary: Boolean(allocation.isDefault),
    displayHost: host,
    displayAddress,
  };
}

export interface ServerActivityResponse {
  uuid: string;
  action: string;
  description: string;
  ip: string | null;
  occurredAt: string;
  context: Record<string, unknown> | null;
}

export function mapServerActivity(activity: ServerActivityRecord): ServerActivityResponse {
  const rawAttributes: Partial<PteroActivityAttributes> =
    activity.raw && typeof activity.raw === 'object'
      ? ((activity.raw as { attributes?: PteroActivityAttributes }).attributes ?? {})
      : {};
  const properties = rawAttributes && typeof rawAttributes.properties === 'object' ? rawAttributes.properties : {};
  const declaredMetadata = activity.metadata && typeof activity.metadata === 'object' ? activity.metadata : {};
  const combinedContext = { ...properties, ...declaredMetadata };
  const context = Object.keys(combinedContext).length > 0 ? combinedContext : null;
  return {
    uuid: activity.uuid,
    action: activity.action,
    description: activity.description,
    ip: activity.ip ?? null,
    occurredAt: activity.occurredAt,
    context,
  };
}

type DBClient = AppEnv['Variables']['db']['client'];

export interface StartupServerRow {
  id: string;
  tenantId: string;
  name?: string | null;
  pteroServerId: number;
  pteroIdentifier: string;
  eggId: number | null;
  dockerImage: string | null;
}

/** Columns of the `eggs` table consumed when building startup responses. */
interface EggStartupRow {
  eggId: number;
  name: string;
  dockerImage: string;
  startup: string;
  /** `json` column: arrives as a JSON string (sqlite) or decoded object. */
  environment: string | Record<string, string> | null;
}

export interface StartupVariableResponse {
  key: string;
  name: string;
  description: string;
  value: string;
  defaultValue: string;
  isEditable: boolean;
  rules: string | null;
}

export async function buildStartupResponse(
  client: DBClient,
  ptero: AppEnv['Variables']['ptero'],
  serverRow: StartupServerRow,
  startupOverride?: ServerStartupConfig | null,
) {
  const startupInfo = startupOverride ?? (await ptero.getServerStartup(serverRow.pteroServerId));

  let eggRow: EggStartupRow | null = null;
  if (serverRow.eggId != null) {
    const [row] = (await client`
      SELECT eggId, name, dockerImage, startup, environment
      FROM eggs
      WHERE eggId = ${serverRow.eggId}
      LIMIT 1
    `) as [EggStartupRow?];
    eggRow = row ?? null;
  }

  const parseEnvironment = (input: unknown): Record<string, string> => {
    if (!input) return {};
    if (typeof input === 'string') {
      try {
        const parsed = JSON.parse(input);
        if (parsed && typeof parsed === 'object') {
          return Object.entries(parsed as Record<string, unknown>).reduce<Record<string, string>>(
            (acc, [key, value]) => {
              acc[String(key)] = value == null ? '' : String(value);
              return acc;
            },
            {},
          );
        }
      } catch {
        return {};
      }
    }
    if (typeof input === 'object') {
      return Object.entries(input as Record<string, unknown>).reduce<Record<string, string>>((acc, [key, value]) => {
        acc[String(key)] = value == null ? '' : String(value);
        return acc;
      }, {});
    }
    return {};
  };

  const eggEnvironment = parseEnvironment(eggRow?.environment);
  const panelEnvironment = parseEnvironment(startupInfo.environment);

  const combinedEnvironment: Record<string, string> = {};
  Object.entries(eggEnvironment).forEach(([key, value]) => {
    combinedEnvironment[key] = value;
  });
  Object.entries(panelEnvironment).forEach(([key, value]) => {
    combinedEnvironment[key] = value;
  });

  const hiddenVariableKeys = new Set<string>();
  const variableMap = new Map<string, StartupVariableResponse>();
  const ensureVariable = (key: string): StartupVariableResponse => {
    const existing = variableMap.get(key);
    if (existing) return existing;
    const entry: StartupVariableResponse = {
      key,
      name: key,
      description: '',
      value: combinedEnvironment[key] ?? '',
      defaultValue: '',
      isEditable: true,
      rules: null,
    };
    variableMap.set(key, entry);
    return entry;
  };

  startupInfo.variables.forEach((variable) => {
    const key = variable.key;
    if (!key) return;
    if (!variable.isViewable) {
      hiddenVariableKeys.add(key);
      return;
    }
    const entry = ensureVariable(key);
    if (variable.name) entry.name = variable.name;
    if (variable.description) entry.description = variable.description;
    if (variable.serverValue != null) entry.value = String(variable.serverValue);
    if (variable.defaultValue != null) entry.defaultValue = String(variable.defaultValue);
    if (variable.rules != null) entry.rules = String(variable.rules);
    if (typeof variable.isEditable === 'boolean') entry.isEditable = variable.isEditable;
  });

  Object.entries(eggEnvironment).forEach(([key, value]) => {
    if (hiddenVariableKeys.has(key)) return;
    const entry = ensureVariable(key);
    if (!entry.defaultValue) entry.defaultValue = value;
  });

  Object.entries(panelEnvironment).forEach(([key, value]) => {
    if (hiddenVariableKeys.has(key)) return;
    const entry = ensureVariable(key);
    entry.value = value;
  });

  Object.keys(combinedEnvironment).forEach((key) => {
    if (hiddenVariableKeys.has(key)) return;
    ensureVariable(key);
  });

  const variables = Array.from(variableMap.values())
    .map((v) => ({
      key: v.key,
      name: v.name || v.key,
      description: v.description || '',
      value: v.value ?? '',
      defaultValue: v.defaultValue ?? '',
      isEditable: v.isEditable ?? true,
      rules: v.rules ?? null,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));

  const resolvedDockerImage = (() => {
    const panelImage = startupInfo.dockerImage?.trim?.();
    if (panelImage) return panelImage;
    if (serverRow.dockerImage && serverRow.dockerImage.trim()) return serverRow.dockerImage;
    if (eggRow?.dockerImage) return String(eggRow.dockerImage);
    return '';
  })();

  const resolvedStartup = (() => {
    const panelStartup = startupInfo.startup?.trim?.();
    if (panelStartup) return panelStartup;
    if (eggRow?.startup) return String(eggRow.startup);
    return '';
  })();

  return {
    server: {
      id: serverRow.id,
      name: serverRow.name ?? null,
    },
    startup: resolvedStartup,
    dockerImage: resolvedDockerImage,
    dockerImages: startupInfo.dockerImages ?? {},
    environment: combinedEnvironment,
    variables,
    egg: {
      id: serverRow.eggId ?? startupInfo.eggId ?? null,
      name: eggRow?.name ?? null,
    },
  };
}
