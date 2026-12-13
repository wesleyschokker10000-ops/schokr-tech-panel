import { extractAttributeUrl, mapBackup } from './mappers';
import type { PteroHttp } from './http';
import type {
  PteroBackupAttributes,
  PteroClient,
  PteroItemResponse,
  PteroListResponse,
  PteroSignedUrlResponse,
} from './types';

export function createBackupOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  | 'listServerBackups'
  | 'createServerBackup'
  | 'getServerBackupDetails'
  | 'getServerBackupDownloadUrl'
  | 'deleteServerBackup'
  | 'restoreServerBackup'
> {
  const { clientGet, clientPost, clientDelete } = http;

  return {
    async listServerBackups(serverIdentifier: string) {
      const data: PteroItemResponse<PteroBackupAttributes>[] = [];
      for (let page = 1; page <= 10; page++) {
        const json = await clientGet<PteroListResponse<PteroBackupAttributes>>(
          `/servers/${serverIdentifier}/backups?per_page=50&page=${page}`,
        );
        data.push(...(Array.isArray(json?.data) ? json.data : []));
        if (page >= (json.meta?.pagination?.total_pages ?? 1)) break;
      }
      return data.map((entry) => mapBackup(entry?.attributes ?? {}));
    },
    async createServerBackup(serverIdentifier: string, options?: { name?: string }) {
      const body: Record<string, unknown> = {};
      if (options?.name) body.name = options.name;
      const json = await clientPost<PteroItemResponse<PteroBackupAttributes>>(
        `/servers/${serverIdentifier}/backups`,
        body,
      );
      return mapBackup(json?.attributes ?? json ?? {}, { name: options?.name });
    },
    async getServerBackupDetails(serverIdentifier: string, backupUuid: string) {
      const json = await clientGet<PteroItemResponse<PteroBackupAttributes>>(
        `/servers/${serverIdentifier}/backups/${backupUuid}`,
      );
      return mapBackup(json?.attributes ?? json ?? {}, { uuid: backupUuid });
    },
    async getServerBackupDownloadUrl(serverIdentifier: string, backupUuid: string) {
      const json = await clientGet<PteroSignedUrlResponse>(
        `/servers/${serverIdentifier}/backups/${backupUuid}/download`,
      );
      return extractAttributeUrl(json, 'backup download');
    },
    async deleteServerBackup(serverIdentifier: string, backupUuid: string) {
      await clientDelete(`/servers/${serverIdentifier}/backups/${backupUuid}`);
    },
    async restoreServerBackup(serverIdentifier: string, backupUuid: string, truncate: boolean) {
      await clientPost(`/servers/${serverIdentifier}/backups/${backupUuid}/restore`, { truncate });
    },
  };
}
