import { randomUUID } from 'node:crypto';
import {
  S3Client,
  HeadObjectCommand,
  CopyObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CreateMultipartUploadCommand,
  UploadPartCopyCommand,
  CompleteMultipartUploadCommand,
  AbortMultipartUploadCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { HeliaDBClient } from '../db';
import type { PteroClient } from './ptero';
import type { TenantServerRow } from './servers/queries';
import { resolveAllocationAndLimits } from './servers/queries';
import { snapshotPool } from './plus';
import { CLOUD_SNAPSHOT_PREFIX } from './servers/constants';
import { WalletError } from './wallet/service';

export interface TeamSnapshot {
  id: string;
  tenantId: string;
  serverId: string | null;
  serverName: string;
  name: string;
  objectKey: string | null;
  providerBackupId: string | null;
  status: string;
  sizeBytes: number;
  createdAt: string;
  completedAt: string | null;
}
export function snapshotStorage() {
  const endpoint = process.env.SNAPSHOT_S3_ENDPOINT;
  const bucket = process.env.SNAPSHOT_S3_BUCKET;
  const accessKeyId = process.env.SNAPSHOT_S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.SNAPSHOT_S3_SECRET_ACCESS_KEY;
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey)
    throw new WalletError('Offsite snapshot storage is unavailable', 409);
  return {
    bucket,
    endpoint,
    s3: new S3Client({
      endpoint,
      region: process.env.SNAPSHOT_S3_REGION || 'auto',
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    }),
  };
}
export const snapshotStorageConfigured = () =>
  !!(
    process.env.SNAPSHOT_S3_ENDPOINT &&
    process.env.SNAPSHOT_S3_BUCKET &&
    process.env.SNAPSHOT_S3_ACCESS_KEY_ID &&
    process.env.SNAPSHOT_S3_SECRET_ACCESS_KEY
  );

const locks = new Set<string>();
export async function withSnapshotLock<T>(serverId: string, fn: () => Promise<T>): Promise<T> {
  if (locks.has(serverId))
    throw new WalletError('A snapshot operation is already in progress. Please try again shortly.', 409);
  locks.add(serverId);
  try {
    return await fn();
  } finally {
    locks.delete(serverId);
  }
}

async function copyObject(source: string, destination: string) {
  const { s3, bucket } = snapshotStorage();
  const head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: source }));
  const bytes = Number(head.ContentLength);
  if (!Number.isSafeInteger(bytes) || bytes < 1) throw new Error('Invalid source snapshot size');
  const copySource = `${bucket}/${source}`.split('/').map(encodeURIComponent).join('/');
  if (bytes <= 5 * 1024 ** 3)
    await s3.send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: destination,
        CopySource: copySource,
        CopySourceIfMatch: head.ETag,
        ContentType: 'application/gzip',
        MetadataDirective: 'REPLACE',
      }),
    );
  else {
    const upload = await s3.send(
      new CreateMultipartUploadCommand({ Bucket: bucket, Key: destination, ContentType: 'application/gzip' }),
    );
    try {
      const parts = [];
      const chunk = Math.max(128 * 1024 ** 2, Math.ceil(bytes / 9999));
      for (let offset = 0, part = 1; offset < bytes; offset += chunk, part++) {
        const copied = await s3.send(
          new UploadPartCopyCommand({
            Bucket: bucket,
            Key: destination,
            UploadId: upload.UploadId,
            PartNumber: part,
            CopySource: copySource,
            CopySourceIfMatch: head.ETag,
            CopySourceRange: `bytes=${offset}-${Math.min(bytes - 1, offset + chunk - 1)}`,
          }),
        );
        parts.push({ PartNumber: part, ETag: copied.CopyPartResult?.ETag });
      }
      await s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: destination,
          UploadId: upload.UploadId,
          MultipartUpload: { Parts: parts },
        }),
      );
    } catch (error) {
      await s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: destination, UploadId: upload.UploadId }));
      throw error;
    }
  }
  const target = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: destination }));
  if (Number(target.ContentLength) !== bytes) throw new Error('Archived snapshot size does not match source');
  return bytes;
}

/** Archive provider backups under an independent team prefix before the panel can delete them. */
export async function syncTeamSnapshots(
  client: HeliaDBClient,
  ptero: PteroClient,
  server: TenantServerRow,
  archive = true,
) {
  await snapshotPool(client, server.tenantId);
  const backups = await ptero.listServerBackups(server.pteroIdentifier);
  for (const backup of backups.filter((b) => b.name.startsWith(CLOUD_SNAPSHOT_PREFIX))) {
    const [known] = await client`SELECT * FROM team_snapshots WHERE providerBackupId = ${backup.uuid}`;
    const marker = backup.name.slice(CLOUD_SNAPSHOT_PREFIX.length);
    const [pending] = known
      ? [known]
      : await client`SELECT * FROM team_snapshots WHERE id = ${marker} AND tenantId = ${server.tenantId} AND serverId = ${server.id}`;
    const id = String(pending?.id || randomUUID());
    if (!pending)
      await client`INSERT INTO team_snapshots ${client([{ id, tenantId: server.tenantId, serverId: server.id, serverName: server.name, name: marker, providerBackupId: backup.uuid, createdAt: backup.createdAt }])} ON CONFLICT(providerBackupId) DO NOTHING`;
    else if (!pending.providerBackupId)
      await client`UPDATE team_snapshots SET providerBackupId = ${backup.uuid} WHERE id = ${id}`;
    if (pending?.objectKey || !backup.completedAt) continue;
    if (backup.successful === false || !backup.bytes) {
      await client`UPDATE team_snapshots SET status = 'failed' WHERE id = ${id}`;
      continue;
    }
    if (!archive) continue;
    const storage = snapshotStorage();
    const url = new URL(await ptero.getServerBackupDownloadUrl(server.pteroIdentifier, backup.uuid));
    if (url.origin !== new URL(storage.endpoint).origin)
      throw new Error('Snapshot storage endpoint does not match panel');
    let key = decodeURIComponent(url.pathname).replace(/^\//, '');
    if (key.startsWith(storage.bucket + '/')) key = key.slice(storage.bucket.length + 1);
    if (!key.includes(backup.uuid)) throw new Error('Unexpected provider snapshot key');
    const objectKey = `team-snapshots/${server.tenantId}/${id}.tar.gz`;
    const bytes = await copyObject(key, objectKey);
    await client`UPDATE team_snapshots SET objectKey = ${objectKey}, status = 'completed', sizeBytes = ${bytes}, completedAt = ${backup.completedAt} WHERE id = ${id}`;
  }
}
export async function createTeamSnapshot(
  client: HeliaDBClient,
  ptero: PteroClient,
  server: TenantServerRow,
  automatic = false,
) {
  return withSnapshotLock(server.id, async () => {
    await syncTeamSnapshots(client, ptero, server, false);
    const id = randomUUID();
    await client.begin(async (handle) => {
      const tx = handle as HeliaDBClient;
      await tx`UPDATE team_snapshot_pools SET slots = slots WHERE tenantId = ${server.tenantId}`;
      const pool = await snapshotPool(tx, server.tenantId);
      if (pool.used >= pool.limit) throw new WalletError('Your team snapshot storage is full', 409);
      await tx`INSERT INTO team_snapshots ${tx([{ id, tenantId: server.tenantId, serverId: server.id, serverName: server.name, name: `${automatic ? 'Automatic' : 'Snapshot'} · ${new Date().toISOString()}` }])}`;
    });
    try {
      const { allocationId, featureLimits } = await resolveAllocationAndLimits(ptero, server);
      if (!allocationId) throw new Error('Primary allocation could not be resolved');
      const pool = await snapshotPool(client, server.tenantId);
      await ptero.updateServerBuild(server.pteroServerId, {
        allocation: allocationId,
        memory: server.memoryMb,
        disk: server.diskMb,
        cpu: server.cpuPercent,
        feature_limits: {
          databases: featureLimits?.databases ?? 0,
          allocations: featureLimits?.allocations ?? 1,
          backups: Math.max(featureLimits?.backups ?? 0, pool.limit + 3),
        },
      });
    } catch (error) {
      await client`DELETE FROM team_snapshots WHERE id = ${id}`;
      throw error;
    }
    // Keep ambiguous provider requests reserved: reconciliation matches their unique name on retry.
    const backup = await ptero.createServerBackup(server.pteroIdentifier, { name: `${CLOUD_SNAPSHOT_PREFIX}${id}` });
    await client`UPDATE team_snapshots SET providerBackupId = ${backup.uuid} WHERE id = ${id}`;
    return { id };
  });
}
export async function snapshotDownload(snapshot: TeamSnapshot) {
  if (snapshot.status !== 'completed' || !snapshot.objectKey) throw new WalletError('Snapshot is not ready yet', 409);
  const { s3, bucket } = snapshotStorage();
  return getSignedUrl(
    s3,
    new GetObjectCommand({
      Bucket: bucket,
      Key: snapshot.objectKey,
      ResponseContentDisposition: `attachment; filename="snapshot-${snapshot.id}.tar.gz"`,
    }),
    { expiresIn: 900 },
  );
}
export async function deleteTeamSnapshot(
  client: HeliaDBClient,
  ptero: PteroClient,
  snapshot: TeamSnapshot,
  cancelPending = false,
) {
  if (!cancelPending && snapshot.status === 'processing')
    throw new WalletError('Wait for this snapshot to finish before deleting it', 409);
  if (snapshot.serverId && snapshot.providerBackupId) {
    const [server] = await client`SELECT pteroIdentifier FROM servers WHERE id = ${snapshot.serverId}`;
    if (server) {
      try {
        await ptero.deleteServerBackup(String(server.pteroIdentifier), snapshot.providerBackupId);
      } catch (error) {
        if (!(error instanceof Error && /404/.test(error.message))) throw error;
      }
    }
  }
  if (snapshot.objectKey) {
    const { s3, bucket } = snapshotStorage();
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: snapshot.objectKey }));
  }
  await client`DELETE FROM team_snapshots WHERE id = ${snapshot.id} AND tenantId = ${snapshot.tenantId}`;
}

/** Recover a legacy backup whose source panel server no longer has a console record. */
export async function archiveDetachedSnapshot(
  client: HeliaDBClient,
  ptero: PteroClient,
  snapshot: TeamSnapshot,
  sourceIdentifier: string,
) {
  if (!snapshot.providerBackupId || snapshot.objectKey) return;
  const backup = await ptero.getServerBackupDetails(sourceIdentifier, snapshot.providerBackupId);
  if (!backup.completedAt || backup.successful === false) return;
  const storage = snapshotStorage();
  const url = new URL(await ptero.getServerBackupDownloadUrl(sourceIdentifier, backup.uuid));
  if (url.origin !== new URL(storage.endpoint).origin) throw new Error('Unexpected snapshot storage endpoint');
  let key = decodeURIComponent(url.pathname).replace(/^\//, '');
  if (key.startsWith(storage.bucket + '/')) key = key.slice(storage.bucket.length + 1);
  if (!key.includes(backup.uuid)) throw new Error('Unexpected snapshot object key');
  const objectKey = `team-snapshots/${snapshot.tenantId}/${snapshot.id}.tar.gz`;
  const bytes = await copyObject(key, objectKey);
  await client`UPDATE team_snapshots SET objectKey = ${objectKey}, status = 'completed', sizeBytes = ${bytes}, completedAt = ${backup.completedAt} WHERE id = ${snapshot.id}`;
}
