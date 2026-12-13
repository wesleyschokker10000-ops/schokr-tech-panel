import { StatusBadge } from '@/components/ui/Badge';
import { PageSkeleton, LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { DropdownScrollArea } from '@/components/ui/DropdownScrollArea';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import type { Backup, ServerSummary } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { ValidatedInput as Input, ValidatedForm } from '@/components/ui/ValidatedInput';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { useAlert } from '@/components/ui/Alert';
import { Checkbox } from '@/components/ui/Checkbox';
import {
  ArrowLeftIcon,
  ArrowPathIcon,
  DocumentPlusIcon,
  CloudArrowDownIcon,
  TrashIcon,
  EllipsisVerticalIcon,
} from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { ServerPageCrumb } from './ServerPageCrumb';
type BackupMetadata = {
  strategy?: string;
  fileCount?: number;
  directoryCount?: number;
  sourceBytes?: number;
  error?: string;
  requestedBy?: string;
  requestedAt?: string;
};
interface BackupRecord {
  id: string;
  name: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  sizeBytes: number | null;
  checksumSha256: string | null;
  createdAt: string;
  completedAt: string | null;
  metadata?: BackupMetadata | null;
}

/**
 * List item as returned by the backups route. `metadata` is never sent by the
 * server today (see packages/server/modules/servers/routes/backups.ts), so it
 * is declared optional to keep the historical `item.metadata ?? null` read.
 */
type BackupListItem = Backup & {
  metadata?: BackupMetadata | null;
};
function formatBytes(bytes: number | null | undefined) {
  if (bytes == null || Number.isNaN(bytes)) return '—';
  const thresh = 1024;
  if (Math.abs(bytes) < thresh) {
    return `${bytes} B`;
  }
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let u = -1;
  let value = bytes;
  do {
    value /= thresh;
    ++u;
  } while (Math.abs(value) >= thresh && u < units.length - 1);
  return `${value.toFixed(1)} ${units[u]}`;
}
function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}
export function BackupsPage() {
  const { serverId } = useParams<{
    serverId: string;
  }>();
  const navigate = useNavigate();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const cachedServers = selectedTenantId ? cache.servers[selectedTenantId] : undefined;
  const { notify } = useAlert();
  const [server, setServer] = useState<ServerSummary | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [backupName, setBackupName] = useState('');
  const [deleteState, setDeleteState] = useState<BackupRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadState, setDownloadState] = useState<string | null>(null);

  // Selection state and row actions
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const allRowIds = useMemo(() => backups.map((b) => b.id), [backups]);
  const isAllSelected = useMemo(() => {
    return allRowIds.length > 0 && allRowIds.every((id) => selectedIds.has(id));
  }, [allRowIds, selectedIds]);
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);
  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      if (allRowIds.length === 0) return new Set();
      if (prev.size === 0 || !allRowIds.every((id) => prev.has(id))) {
        return new Set(allRowIds);
      }
      return new Set();
    });
  }, [allRowIds]);
  const toggleSelectId = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top: number;
  } | null>(null);
  const [menuBackup, setMenuBackup] = useState<BackupRecord | null>(null);
  const [massDeleteOpen, setMassDeleteOpen] = useState(false);
  const [massDeleting, setMassDeleting] = useState(false);
  const sortedBackups = useMemo(() => {
    return [...backups].toSorted((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [backups]);
  const completedCount = useMemo(() => backups.filter((b) => b.status === 'completed').length, [backups]);
  const loadServer = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    try {
      setLoadingServer(true);
      setServerError(null);
      const servers = cachedServers || (await api.servers.list(selectedTenantId)).items;
      const found = servers.find((item) => item.id === serverId);
      if (!found) {
        setServerError('Server not found');
        return;
      }
      setServer(found);
    } catch (error) {
      setServerError((error as Error)?.message || 'Failed to load server');
    } finally {
      setLoadingServer(false);
    }
  }, [api, selectedTenantId, serverId, cachedServers]);
  const loadBackups = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    try {
      setLoadingList(true);
      setListError(null);
      const res = await api.servers.backupsList(selectedTenantId, serverId);
      const rows: BackupListItem[] = res.items || [];
      const items: BackupRecord[] = rows.map((item) => ({
        id: item.id,
        name: item.name,
        status: item.status,
        sizeBytes: item.sizeBytes ?? null,
        checksumSha256: item.checksumSha256 ?? null,
        createdAt: item.createdAt,
        completedAt: item.completedAt ?? null,
        metadata: item.metadata ?? null,
      }));
      setBackups(items);
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to load backups';
      setListError(message);
      notify({
        type: 'error',
        title: 'Backups',
        description: message,
      });
    } finally {
      setLoadingList(false);
    }
  }, [api, selectedTenantId, serverId, notify]);
  useEffect(() => {
    void loadServer();
  }, [loadServer]);
  useEffect(() => {
    if (!server) return;
    void loadBackups();
  }, [server, loadBackups]);
  const handleRefresh = () => {
    void loadBackups();
  };
  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId) return;
    setCreating(true);
    try {
      await api.servers.createBackup(
        selectedTenantId,
        serverId,
        backupName.trim()
          ? {
              name: backupName.trim(),
            }
          : {},
      );
      notify({
        type: 'success',
        title: 'Backup created',
      });
      setCreateOpen(false);
      setBackupName('');
      await loadBackups();
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to create backup';
      notify({
        type: 'error',
        title: 'Create backup',
        description: message,
      });
    } finally {
      setCreating(false);
    }
  };
  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId || !deleteState) return;
    setDeleting(true);
    try {
      await api.servers.deleteBackup(selectedTenantId, serverId, deleteState.id);
      notify({
        type: 'success',
        title: 'Backup deleted',
      });
      setDeleteState(null);
      await loadBackups();
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to delete backup';
      notify({
        type: 'error',
        title: 'Delete backup',
        description: message,
      });
    } finally {
      setDeleting(false);
    }
  };
  const handleDownload = async (backup: BackupRecord) => {
    if (!selectedTenantId || !serverId) return;
    setDownloadState(backup.id);
    try {
      const res = await api.servers.backupDownloadUrl(selectedTenantId, serverId, backup.id);
      if (res.url) {
        window.open(res.url, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to generate download link';
      notify({
        type: 'error',
        title: 'Download backup',
        description: message,
      });
    } finally {
      setDownloadState(null);
    }
  };
  const handleMassDelete = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setMassDeleting(true);
    try {
      const results = await Promise.allSettled(
        ids.map((id) => api.servers.deleteBackup(selectedTenantId, serverId, id)),
      );
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed === 0) {
        notify({
          type: 'success',
          title: 'Deleted selected backups',
        });
      } else if (failed === results.length) {
        notify({
          type: 'error',
          title: 'Delete failed',
          description: 'Could not delete selected backups.',
        });
      } else {
        notify({
          type: 'warning',
          title: 'Partially deleted',
          description: `Some backups could not be deleted (${failed} failed).`,
        });
      }
      clearSelection();
      await loadBackups();
      setMassDeleteOpen(false);
    } catch (error) {
      const message = (error as Error)?.message || 'Failed to delete selected';
      notify({
        type: 'error',
        title: 'Delete',
        description: message,
      });
    } finally {
      setMassDeleting(false);
    }
  }, [api, selectedTenantId, serverId, selectedIds, notify, clearSelection, loadBackups]);
  if (loadingServer) {
    return <PageSkeleton title="Backups" layout="table" />;
  }
  if (serverError || !server) {
    return (
      <div className="max-w-xl mx-auto text-center space-y-4">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{serverError || 'Server unavailable'}</p>
        <Button variant="ghost" onClick={() => navigate('/servers')}>
          <ArrowLeftIcon className="h-4 w-4 mr-1" />
          Back to servers
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Backups"
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button variant="ghost" size="md" onClick={handleRefresh} disabled={loadingList}>
              <ArrowPathIcon className={cn('h-4 w-4', loadingList && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Backups</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Create and manage server backups.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button
            size="md"
            className="w-full sm:w-auto"
            onClick={() => {
              setCreateOpen(true);
              setBackupName('');
            }}
            disabled={completedCount >= 3}
          >
            <DocumentPlusIcon className="h-5 w-5 mr-1.5" />
            New backup
          </Button>
        </div>
      </div>
      {completedCount >= 3 ? (
        <div className="rounded-md border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          Backup limit reached (3). Delete an existing backup to create a new one.
        </div>
      ) : null}

      {/* Floating mass actions bar (portal) */}
      {selectedIds.size > 0 &&
        createPortal(
          <div
            className={cn(
              'fixed inset-x-0 bottom-0 z-[95] transition-all duration-200 ease-out',
              selectedIds.size > 0 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
            )}
            aria-live="polite"
          >
            <div className="mx-auto max-w-2xl px-3 pb-[env(safe-area-inset-bottom)]">
              <div className="rounded-t-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-2xl backdrop-blur px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-neutral-700 dark:text-neutral-300">
                    <span className="font-medium">{selectedIds.size}</span> selected
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="md" variant="destructive" onClick={() => setMassDeleteOpen(true)}>
                      <TrashIcon className="h-4 w-4 mr-1" />
                      Delete selected
                    </Button>
                    <Button size="md" variant="ghost" onClick={clearSelection}>
                      Clear
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Backups table */}
      <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
        <div className="overflow-hidden">
          <table className="min-w-full w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col
                style={{
                  width: '45%',
                }}
              />
              <col
                style={{
                  width: '15%',
                }}
              />
              <col
                style={{
                  width: '20%',
                }}
              />
              <col
                style={{
                  width: '10%',
                }}
              />
              <col
                style={{
                  width: '10%',
                }}
              />
            </colgroup>
            <thead className="bg-neutral-100 dark:bg-transparent">
              <tr>
                <th className="pl-4 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  <div className="inline-flex items-center gap-2">
                    <Checkbox
                      className="-ml-1"
                      checked={isAllSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all"
                    />
                    Name
                  </div>
                </th>
                <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Size
                </th>
                <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Created
                </th>
                <th className="pl-3 pr-6 py-2 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 tracking-tight">
                  Status
                </th>
                <th className="relative px-6 py-2">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
          </table>
        </div>
        <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
          {loadingList && !sortedBackups.length ? (
            <LoadingList label="Loading backups…" />
          ) : sortedBackups.length > 0 ? (
            <table className="min-w-full w-full table-fixed border-separate border-spacing-0">
              <colgroup>
                <col
                  style={{
                    width: '45%',
                  }}
                />
                <col
                  style={{
                    width: '15%',
                  }}
                />
                <col
                  style={{
                    width: '20%',
                  }}
                />
                <col
                  style={{
                    width: '10%',
                  }}
                />
                <col
                  style={{
                    width: '10%',
                  }}
                />
              </colgroup>
              <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-700">
                {sortedBackups.map((backup) => {
                  const statusToShow = backup.status;
                  const isChecked = selectedIds.has(backup.id);
                  return (
                    <tr
                      key={backup.id}
                      className="relative hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
                    >
                      <td className="pl-4 pr-6 py-2 whitespace-nowrap">
                        <div className="flex items-center gap-3 text-sm">
                          <span>
                            <Checkbox
                              className="-ml-1"
                              checked={isChecked}
                              onChange={() => toggleSelectId(backup.id)}
                              aria-label={`Select ${backup.name}`}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-neutral-900 dark:text-neutral-100 font-medium">
                              {backup.name}
                            </div>
                            {backup.checksumSha256 ? (
                              <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                Checksum: {backup.checksumSha256.slice(0, 16)}…
                              </div>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td className="pl-3 pr-6 py-2 whitespace-nowrap text-sm text-neutral-600 dark:text-neutral-400">
                        {formatBytes(backup.sizeBytes)}
                      </td>
                      <td className="pl-3 pr-6 py-2 whitespace-nowrap text-sm text-neutral-600 dark:text-neutral-400">
                        {formatDate(backup.createdAt)}
                      </td>
                      <td className="pl-3 pr-6 py-2 whitespace-nowrap">
                        <StatusBadge status={statusToShow} />
                      </td>
                      <td
                        className="px-6 py-2 whitespace-nowrap text-right text-sm"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="relative flex items-center justify-end">
                          <Button
                            variant="ghost"
                            size="md"
                            className="text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100"
                            onClick={(e) => {
                              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                              const menuWidth = 200;
                              const padding = 8;
                              const preferredLeft = rect.left;
                              const left = Math.min(
                                window.innerWidth - padding - menuWidth,
                                Math.max(padding, preferredLeft),
                              );
                              const preferredTop = rect.bottom + 8;
                              const top = Math.min(window.innerHeight - padding - 10, Math.max(padding, preferredTop));
                              setMenuPosition({
                                left,
                                top,
                              });
                              setMenuBackup(backup);
                              setOpenMenuId((prev: string | null) => (prev === backup.id ? null : backup.id));
                            }}
                            aria-haspopup="menu"
                            aria-expanded={false}
                            aria-label="Open actions"
                          >
                            <EllipsisVerticalIcon className="w-5 h-5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <EmptyState embedded title="No backups yet" icon={<CloudArrowDownIcon />} />
          )}
        </div>
        {listError ? <div className="mt-2 text-xs text-red-500">{listError}</div> : null}
      </div>

      <Modal
        open={createOpen}
        onClose={() => (creating ? null : setCreateOpen(false))}
        title="Create backup"
        subtitle="Optionally name your backup"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => (creating ? null : setCreateOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={creating}>
              Create
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleCreate} />}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label className="text-xs font-medium text-neutral-700 dark:text-neutral-200">Name</label>
            <Input
              id="backup-name"
              maxLength={191}
              value={backupName}
              onChange={(e) => setBackupName(e.target.value)}
              placeholder="Optional"
              autoFocus
              disabled={creating}
            />
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Leave blank to auto-generate.</p>
          </div>
        </div>
      </Modal>

      <Modal
        open={!!deleteState}
        onClose={() => (deleting ? null : setDeleteState(null))}
        title="Delete backup"
        subtitle="This action is irreversible"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => (deleting ? null : setDeleteState(null))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="destructive" isLoading={deleting}>
              Delete
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleDelete} />}
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Are you sure you want to delete <span className="font-semibold">{deleteState?.name}</span>?
          </p>
        </div>
      </Modal>

      {/* Mass delete confirm */}
      <Modal
        open={massDeleteOpen}
        onClose={() => (massDeleting ? null : setMassDeleteOpen(false))}
        title="Delete selected"
        subtitle="This action is irreversible"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (massDeleting ? null : setMassDeleteOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="button" size="md" variant="destructive" isLoading={massDeleting} onClick={handleMassDelete}>
              Delete
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Are you sure you want to delete <span className="font-semibold">{selectedIds.size}</span> selected item
            {selectedIds.size === 1 ? '' : 's'}?
          </p>
        </div>
      </Modal>

      {/* Row actions menu (portal) */}
      {openMenuId && menuPosition && menuBackup
        ? createPortal(
            <>
              <div
                className="fixed inset-0 z-[80]"
                onClick={() => {
                  setOpenMenuId(null);
                  setMenuBackup(null);
                }}
              />
              <div
                className="fixed z-[90] w-52 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-1 animate-dropdown-in"
                role="menu"
                style={{
                  left: menuPosition.left,
                  top: menuPosition.top,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <DropdownScrollArea>
                  <button
                    className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    role="menuitem"
                    onClick={() => {
                      const b = menuBackup;
                      setOpenMenuId(null);
                      setMenuBackup(null);
                      if (b) void handleDownload(b);
                    }}
                    disabled={menuBackup.status !== 'completed' || downloadState === menuBackup.id}
                  >
                    {downloadState === menuBackup.id ? (
                      <ArrowPathIcon className="w-4 h-4 animate-spin" />
                    ) : (
                      <CloudArrowDownIcon className="w-4 h-4" />
                    )}
                    <span className="text-sm font-medium">Download</span>
                  </button>
                  <button
                    className="w-full inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30"
                    role="menuitem"
                    onClick={() => {
                      const b = menuBackup;
                      setOpenMenuId(null);
                      setMenuBackup(null);
                      if (b) setDeleteState(b);
                    }}
                    disabled={menuBackup.status === 'processing' || menuBackup.status === 'pending'}
                  >
                    <TrashIcon className="w-4 h-4" />
                    <span className="text-sm font-medium">Delete</span>
                  </button>
                </DropdownScrollArea>
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
export default BackupsPage;
