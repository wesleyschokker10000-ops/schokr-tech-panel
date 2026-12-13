import type { SoftwareOverview, SoftwareBuild, SoftwareSelection } from '@heliactyl/types/software';
import type {
  AddonEnvironment,
  AddonInventory,
  AddonKind,
  AddonPlan,
  AddonProject,
  AddonVersion,
} from '@heliactyl/types/addons';
import type { ApiRequest } from '../transport';
import type {
  ActivityEntry,
  AnalyticsResponse,
  Allocation,
  Backup,
  FileEntry,
  Schedule,
  ScheduleTask,
  ServerDetails,
  ServerSettings,
  ServerSummary,
  StartupConfig,
} from '../types';

/** servers HTTP endpoints; authentication and response handling are shared by the transport. */
export function createServersApi(request: ApiRequest) {
  const addonsPath = (tenant: string, id: string) => `api/tenants/${tenant}/servers/${id}/addons`;
  return {
    software: (tenant: string, id: string) => request<SoftwareOverview>(`api/tenants/${tenant}/servers/${id}/software`),
    softwareVersions: (tenant: string, id: string, key: string) =>
      request<{ items: string[] }>(`api/tenants/${tenant}/servers/${id}/software/${encodeURIComponent(key)}/versions`),
    softwareBuilds: (tenant: string, id: string, key: string, game: string) =>
      request<{ items: SoftwareBuild[] }>(
        `api/tenants/${tenant}/servers/${id}/software/${encodeURIComponent(key)}/builds?gameVersion=${encodeURIComponent(game)}`,
      ),
    installSoftware: (tenant: string, id: string, selection: SoftwareSelection) =>
      request<{ ok: boolean; software: string; gameVersion: string; build: string }>(
        `api/tenants/${tenant}/servers/${id}/software`,
        { method: 'POST', body: JSON.stringify({ ...selection, confirmed: true }) },
      ),
    addonSaveGameVersion: (tenant: string, id: string, gameVersion: string) =>
      request<AddonEnvironment>(`${addonsPath(tenant, id)}/game-version`, {
        method: 'POST',
        body: JSON.stringify({ gameVersion }),
      }),
    addonEnvironment: (tenant: string, id: string) =>
      request<AddonEnvironment>(`${addonsPath(tenant, id)}/environment`),
    addonInstalled: (tenant: string, id: string, kind: AddonKind) =>
      request<AddonInventory>(`${addonsPath(tenant, id)}/installed?kind=${kind}`),
    addonSearch: (tenant: string, id: string, query: URLSearchParams) =>
      request<{ items: AddonProject[]; total: number }>(`${addonsPath(tenant, id)}/search?${query}`),
    addonVersions: (tenant: string, id: string, project: string, query: URLSearchParams) =>
      request<{ items: AddonVersion[] }>(`${addonsPath(tenant, id)}/versions/${encodeURIComponent(project)}?${query}`),
    addonPlan: (tenant: string, id: string, body: { kind: AddonKind; gameVersion: string; versionId: string }) =>
      request<AddonPlan>(`${addonsPath(tenant, id)}/plan`, { method: 'POST', body: JSON.stringify(body) }),
    addonInstall: (
      tenant: string,
      id: string,
      body: { kind: AddonKind; gameVersion: string; versionId: string; expectedVersions: string[] },
    ) =>
      request<{ ok: boolean; backupDirectory: string | null }>(`${addonsPath(tenant, id)}/install`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    addonUninstall: (tenant: string, id: string, kind: AddonKind, filename: string) =>
      request<{ ok: boolean; backupDirectory: string }>(`${addonsPath(tenant, id)}/uninstall`, {
        method: 'POST',
        body: JSON.stringify({ kind, filename }),
      }),
    list: (tenantId: string) => request<{ items: ServerSummary[] }>(`api/tenants/${tenantId}/servers`),
    create: (
      tenantId: string,
      data: { name: string; eggId: number; memoryMb: number; diskMb: number; cpuPercent: number; location: string },
    ) =>
      request<{ id: string; pteroServerId: number; name: string }>(`api/tenants/${tenantId}/servers`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    delete: (tenantId: string, id: string, keepSnapshots = true) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}`, {
        method: 'DELETE',
        body: JSON.stringify({ keepSnapshots }),
      }),
    analytics: (tenantId: string, id: string, from: number, to: number) =>
      request<AnalyticsResponse>(`api/tenants/${tenantId}/servers/${id}/analytics?from=${from}&to=${to}`),
    lifecycle: (tenantId: string, id: string) =>
      request<{ status: string | null; transferring: boolean; installing: boolean }>(
        `api/tenants/${tenantId}/servers/${id}/lifecycle`,
      ),
    details: (tenantId: string, id: string) => request<ServerDetails>(`api/tenants/${tenantId}/servers/${id}/details`),
    power: (tenantId: string, id: string, signal: 'start' | 'stop' | 'restart' | 'kill') =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/power`, {
        method: 'POST',
        body: JSON.stringify({ signal }),
      }),
    filesList: (tenantId: string, id: string, path = '/') =>
      request<{ directory: string; items: FileEntry[] }>(
        `api/tenants/${tenantId}/servers/${id}/files?path=${encodeURIComponent(path)}`,
      ),
    fileContents: (tenantId: string, id: string, path: string) =>
      request<{ path: string; content: string }>(
        `api/tenants/${tenantId}/servers/${id}/files/contents?path=${encodeURIComponent(path)}`,
      ),
    createDirectory: (tenantId: string, id: string, path: string, name: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/directories`, {
        method: 'POST',
        body: JSON.stringify({ path, name }),
      }),
    writeFile: (tenantId: string, id: string, path: string, content: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/write`, {
        method: 'POST',
        body: JSON.stringify({ path, content }),
      }),
    deleteFiles: (tenantId: string, id: string, paths: string[]) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/delete`, {
        method: 'POST',
        body: JSON.stringify({ paths }),
      }),
    renamePath: (tenantId: string, id: string, from: string, to: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/rename`, {
        method: 'POST',
        body: JSON.stringify({ from, to }),
      }),
    duplicatePath: (tenantId: string, id: string, location: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/copy`, {
        method: 'POST',
        body: JSON.stringify({ location }),
      }),
    compress: (tenantId: string, id: string, files: string[], root = '/') =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/compress`, {
        method: 'POST',
        body: JSON.stringify({ root, files }),
      }),
    decompress: (tenantId: string, id: string, file: string, root = '/') =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/files/decompress`, {
        method: 'POST',
        body: JSON.stringify({ root, file }),
      }),
    fileDownloadUrl: (tenantId: string, id: string, path: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/servers/${id}/files/download?path=${encodeURIComponent(path)}`),
    getUploadUrl: (tenantId: string, id: string, directory: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/servers/${id}/files/uploads/url`, {
        method: 'POST',
        body: JSON.stringify({ directory }),
      }),
    backupsList: (tenantId: string, id: string) =>
      request<{ items: Backup[] }>(`api/tenants/${tenantId}/servers/${id}/backups`),
    createBackup: (tenantId: string, id: string, payload: { name?: string }) =>
      request<Backup>(`api/tenants/${tenantId}/servers/${id}/backups`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    backupDownloadUrl: (tenantId: string, id: string, backupId: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/servers/${id}/backups/${backupId}/download`, {
        method: 'POST',
      }),
    deleteBackup: (tenantId: string, id: string, backupId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/backups/${backupId}`, { method: 'DELETE' }),
    snapshotsGet: (tenantId: string, id: string) =>
      request<{
        configured: boolean;
        enabled: boolean;
        hourUtc: number;
        lastRunAt: string | null;
        pausedReason: string | null;
        limit: number;
        used: number;
        slotPriceCents: number;
        dailyPriceCents: number;
        items: Array<{
          id: string;
          name: string;
          status: string;
          sizeBytes: number;
          createdAt: string;
          completedAt: string | null;
        }>;
      }>(`api/tenants/${tenantId}/servers/${id}/snapshots`),
    snapshotsCreate: (tenantId: string, id: string) =>
      request<{ id: string }>(`api/tenants/${tenantId}/servers/${id}/snapshots`, { method: 'POST' }),
    snapshotsEnable: (tenantId: string, id: string, hourUtc = 3) =>
      request<{ enabled: boolean; hourUtc: number }>(`api/tenants/${tenantId}/servers/${id}/snapshots/enable`, {
        method: 'POST',
        body: JSON.stringify({ hourUtc }),
      }),
    snapshotsDisable: (tenantId: string, id: string) =>
      request<{ enabled: boolean }>(`api/tenants/${tenantId}/servers/${id}/snapshots/disable`, { method: 'POST' }),
    snapshotsBuySlot: (tenantId: string, id: string) =>
      request<{ limit: number }>(`api/tenants/${tenantId}/servers/${id}/snapshots/slots`, { method: 'POST' }),
    snapshotDownloadUrl: (tenantId: string, id: string, snapshotId: string) =>
      request<{ url: string }>(`api/tenants/${tenantId}/servers/${id}/snapshots/${snapshotId}/download`, {
        method: 'POST',
      }),
    snapshotRestore: (tenantId: string, id: string, snapshotId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/snapshots/${snapshotId}/restore`, {
        method: 'POST',
      }),
    snapshotDelete: (tenantId: string, id: string, snapshotId: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/snapshots/${snapshotId}`, { method: 'DELETE' }),
    settings: (tenantId: string, id: string) =>
      request<ServerSettings>(`api/tenants/${tenantId}/servers/${id}/settings`),
    transferTargets: (tenantId: string, id: string) =>
      request<{
        currentNodeId: number;
        targets: Array<{ id: number; name: string; fqdn: string; locationId: number; freeAllocations: number }>;
      }>(`api/tenants/${tenantId}/servers/${id}/settings/transfer-targets`),
    cancelTransfer: (tenantId: string, id: string) =>
      request<{ status: string }>(`api/tenants/${tenantId}/servers/${id}/settings/transfer/cancel`, { method: 'POST' }),
    transfer: (tenantId: string, id: string, nodeId: number) =>
      request<{ status: string; targetNodeId: number }>(`api/tenants/${tenantId}/servers/${id}/settings/transfer`, {
        method: 'POST',
        body: JSON.stringify({ nodeId }),
      }),
    updateSettings: (tenantId: string, id: string, payload: { name?: string; description?: string }) =>
      request<ServerSettings>(`api/tenants/${tenantId}/servers/${id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    reinstall: (tenantId: string, id: string) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/settings/reinstall`, { method: 'POST' }),
    updateResources: (
      tenantId: string,
      id: string,
      payload: { memoryMb: number; diskMb: number; cpuPercent: number },
    ) =>
      request<{ memoryMb: number; diskMb: number; cpuPercent: number }>(
        `api/tenants/${tenantId}/servers/${id}/resources`,
        { method: 'PATCH', body: JSON.stringify(payload) },
      ),
    startup: (tenantId: string, id: string) => request<StartupConfig>(`api/tenants/${tenantId}/servers/${id}/startup`),
    updateStartup: (
      tenantId: string,
      id: string,
      payload: { startup?: string; dockerImage?: string; variables?: Array<{ key: string; value: string }> },
    ) =>
      request<StartupConfig>(`api/tenants/${tenantId}/servers/${id}/startup`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    networkAllocations: (tenantId: string, id: string) =>
      request<{
        items: Allocation[];
        slots: {
          included?: number;
          purchased: number;
          available: number;
          assigned: number;
          limit: number;
          priceCents: number;
        };
      }>(`api/tenants/${tenantId}/servers/${id}/network/allocations`),
    assignAllocationSlots: (tenantId: string, id: string, assigned: number) =>
      request<{ assigned: number; limit: number }>(`api/tenants/${tenantId}/servers/${id}/network/slots`, {
        method: 'PATCH',
        body: JSON.stringify({ assigned }),
      }),
    createNetworkAllocation: (tenantId: string, id: string) =>
      request<{ items: Allocation[] }>(`api/tenants/${tenantId}/servers/${id}/network/allocations`, {
        method: 'POST',
      }),
    setPrimaryNetworkAllocation: (tenantId: string, id: string, allocationId: number) =>
      request<{ items: Allocation[] }>(
        `api/tenants/${tenantId}/servers/${id}/network/allocations/${allocationId}/primary`,
        { method: 'POST' },
      ),
    deleteNetworkAllocation: (tenantId: string, id: string, allocationId: number) =>
      request<{ items: Allocation[] }>(`api/tenants/${tenantId}/servers/${id}/network/allocations/${allocationId}`, {
        method: 'DELETE',
      }),
    activity: (tenantId: string, id: string) =>
      request<{ items: ActivityEntry[] }>(`api/tenants/${tenantId}/servers/${id}/activity`),
    // Schedules
    schedulesList: (tenantId: string, id: string) =>
      request<{ items: Schedule[] }>(`api/tenants/${tenantId}/servers/${id}/schedules`),
    schedulesCreate: (
      tenantId: string,
      id: string,
      body: {
        name: string;
        minute: string;
        hour: string;
        day_of_month: string;
        month: string;
        day_of_week: string;
        is_active?: boolean;
      },
    ) =>
      request<Schedule>(`api/tenants/${tenantId}/servers/${id}/schedules`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    scheduleGet: (tenantId: string, id: string, scheduleId: number) =>
      request<Schedule>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}`),
    scheduleUpdate: (
      tenantId: string,
      id: string,
      scheduleId: number,
      body: {
        name: string;
        minute: string;
        hour: string;
        day_of_month: string;
        month: string;
        day_of_week: string;
        is_active?: boolean;
      },
    ) =>
      request<Schedule>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    scheduleDelete: (tenantId: string, id: string, scheduleId: number) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}`, { method: 'DELETE' }),
    scheduleCreateTask: (
      tenantId: string,
      id: string,
      scheduleId: number,
      body: { action: string; payload: string; time_offset: string | number },
    ) =>
      request<ScheduleTask>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}/tasks`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    scheduleUpdateTask: (
      tenantId: string,
      id: string,
      scheduleId: number,
      taskId: number,
      body: { action: string; payload: string; time_offset: string | number },
    ) =>
      request<ScheduleTask>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}/tasks/${taskId}`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    scheduleDeleteTask: (tenantId: string, id: string, scheduleId: number, taskId: number) =>
      request<{ ok: boolean }>(`api/tenants/${tenantId}/servers/${id}/schedules/${scheduleId}/tasks/${taskId}`, {
        method: 'DELETE',
      }),
  };
}
