import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import Spinner from '@/components/ui/Spinner';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { useTenants } from '@/providers/TenantProvider';
import { cn } from '@/utils/cn';
interface FileUploadModalProps {
  open: boolean;
  onClose: () => void;
  serverId: string;
  directory: string;
  initialFiles?: File[];
  onAnyChange?: (status: { uploading: boolean; completed: number; total: number }) => void;
  onAllComplete?: () => void;
}
interface UploadTask {
  id: string;
  file: File;
  uploadedBytes: number;
  totalBytes: number;
  progress: number;
  speedBps: number;
  status: 'pending' | 'uploading' | 'completed' | 'error' | 'cancelled';
  error?: string;
  startedAt?: number;
  lastUpdateAt?: number;
  xhr?: XMLHttpRequest;
}
export function FileUploadModal(props: FileUploadModalProps) {
  const { open, onClose, serverId, directory, initialFiles, onAnyChange, onAllComplete } = props;
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const [tasks, setTasks] = useState<UploadTask[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [announcedComplete, setAnnouncedComplete] = useState(false);
  const totalStats = useMemo(() => {
    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'completed').length;
    const uploading = tasks.some((t) => t.status === 'uploading' || t.status === 'pending');
    const bytesDone = tasks.reduce((acc, t) => acc + (t.uploadedBytes || 0), 0);
    const bytesTotal = tasks.reduce((acc, t) => acc + (t.totalBytes || 0), 0);
    return {
      total,
      completed,
      uploading,
      bytesDone,
      bytesTotal,
    };
  }, [tasks]);
  useEffect(() => {
    if (onAnyChange)
      onAnyChange({
        uploading: totalStats.uploading,
        completed: totalStats.completed,
        total: totalStats.total,
      });
  }, [totalStats, onAnyChange]);

  // Announce completion only once per open cycle and auto-close
  useEffect(() => {
    if (!open) return;
    const anyTasks = tasks.length > 0;
    const hasActive = tasks.some((t) => t.status === 'pending' || t.status === 'uploading');
    const allDone = anyTasks && !hasActive && tasks.every((t) => t.status === 'completed');
    if (allDone && !announcedComplete) {
      setAnnouncedComplete(true);
      onAllComplete?.();
      if (typeof onClose === 'function') onClose();
    }
    if (hasActive && announcedComplete) {
      // new work appeared; reset flag
      setAnnouncedComplete(false);
    }
  }, [open, tasks, announcedComplete, onAllComplete, onClose]);
  useEffect(() => {
    if (!open) {
      setTasks([]);
      setAnnouncedComplete(false);
      return;
    }
    if (initialFiles && initialFiles.length > 0) {
      enqueueFiles(initialFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const enqueueFiles = useCallback((files: File[]) => {
    const now = Date.now();
    const newTasks: UploadTask[] = files.map((f) => ({
      id: `${now}-${Math.random().toString(36).slice(2)}`,
      file: f,
      uploadedBytes: 0,
      totalBytes: f.size,
      progress: 0,
      speedBps: 0,
      status: 'pending',
    }));
    setTasks((prev) => [...prev, ...newTasks]);
  }, []);
  const handlePickMore = useCallback(() => {
    inputRef.current?.click();
  }, []);
  const handleFilesPicked = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files || []);
      if (files.length) enqueueFiles(files);
      e.target.value = '';
    },
    [enqueueFiles],
  );
  const startUpload = useCallback(
    async (task: UploadTask) => {
      if (!selectedTenantId || !serverId) return;
      // Per-file upload URL for robustness
      let uploadUrl = '';
      try {
        const res = await api.servers.getUploadUrl(selectedTenantId, serverId, directory || '/');
        uploadUrl = res.url;
      } catch (e) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status: 'error',
                  error: (e as Error)?.message || 'Failed to get upload URL',
                }
              : t,
          ),
        );
        notify({
          type: 'error',
          title: 'Upload',
          description: (e as Error)?.message || 'Failed to get upload URL',
        });
        return;
      }
      const xhr = new XMLHttpRequest();
      const startedAt = Date.now();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                status: 'uploading',
                startedAt,
                lastUpdateAt: startedAt,
                xhr,
              }
            : t,
        ),
      );
      xhr.upload.onprogress = (ev) => {
        const uploaded = ev.loaded;
        const total = ev.total || task.totalBytes;
        const now = Date.now();
        const elapsed = Math.max(1, now - (startedAt || now));
        const speed = (uploaded * 1000) / elapsed;
        const progress = total > 0 ? Math.min(100, Math.round((uploaded / total) * 100)) : 0;
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  uploadedBytes: uploaded,
                  totalBytes: total,
                  progress,
                  speedBps: speed,
                  lastUpdateAt: now,
                }
              : t,
          ),
        );
      };
      xhr.onreadystatechange = async () => {
        if (xhr.readyState === 4) {
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              const result = await api.servers.filesList(selectedTenantId, serverId, directory || '/');
              const present = result.items.some(
                (item) => item.isFile && item.name === task.file.name && item.size === task.file.size,
              );
              if (!present) throw new Error('Upload completed, but the file is not present in this directory.');
            } catch (error) {
              const message = (error as Error).message || 'Could not verify the uploaded file.';
              setTasks((prev) =>
                prev.map((t) =>
                  t.id === task.id
                    ? {
                        ...t,
                        status: 'error',
                        error: message,
                      }
                    : t,
                ),
              );
              return;
            }
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id
                  ? {
                      ...t,
                      status: 'completed',
                      progress: 100,
                      uploadedBytes: t.totalBytes,
                    }
                  : t,
              ),
            );
          } else if (xhr.status !== 0) {
            let msg = `Upload failed (HTTP ${xhr.status})`;
            try {
              const detail = JSON.parse(xhr.responseText) as {
                error?: string;
              };
              if (typeof detail.error === 'string') msg = detail.error.slice(0, 180);
            } catch {}
            setTasks((prev) =>
              prev.map((t) =>
                t.id === task.id
                  ? {
                      ...t,
                      status: 'error',
                      error: msg,
                    }
                  : t,
              ),
            );
          }
        }
      };
      xhr.onerror = () => {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status: 'error',
                  error: 'Network error',
                }
              : t,
          ),
        );
      };
      xhr.onabort = () => {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status: 'cancelled',
                }
              : t,
          ),
        );
      };
      try {
        xhr.open('POST', uploadUrl);
        const form = new FormData();
        // Wings expects the multipart field named "files" (even for one file).
        form.append('files', task.file, task.file.name);
        xhr.send(form);
      } catch (e) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status: 'error',
                  error: (e as Error)?.message || 'Upload failed to start',
                }
              : t,
          ),
        );
      }
    },
    [api.servers, directory, notify, selectedTenantId, serverId],
  );
  const startAll = useCallback(async () => {
    const pending = tasks.filter((t) => t.status === 'pending');
    for (const t of pending) {
      // staggered start: waits 10ms between kicking off each upload, so uploads run concurrently
      await new Promise<void>((resolve) => {
        void startUpload(t);
        // Resolve after a microtask to keep UI responsive; completion tracked by state
        setTimeout(() => resolve(), 10);
      });
    }
  }, [tasks, startUpload]);
  useEffect(() => {
    const hasPending = tasks.some((t) => t.status === 'pending');
    const hasUploading = tasks.some((t) => t.status === 'uploading');
    if (open && !hasUploading && hasPending) {
      void startAll();
    }
  }, [open, tasks, startAll]);
  const handleCancelTask = useCallback((taskId: string) => {
    setTasks((prev) => {
      const t = prev.find((x) => x.id === taskId);
      if (t?.xhr && (t.status === 'uploading' || t.status === 'pending')) {
        try {
          t.xhr.abort();
        } catch {}
      }
      return prev.map((x) =>
        x.id === taskId
          ? {
              ...x,
              status: 'cancelled',
            }
          : x,
      );
    });
  }, []);
  const handleCancelAll = useCallback(() => {
    setTasks((prev) => {
      prev.forEach((t) => {
        if (t?.xhr && (t.status === 'uploading' || t.status === 'pending')) {
          try {
            t.xhr.abort();
          } catch {}
        }
      });
      return prev.map((t) => ({
        ...t,
        status: t.status === 'completed' ? t.status : 'cancelled',
      }));
    });
  }, []);
  const canClose = useMemo(() => tasks.every((t) => t.status !== 'uploading' && t.status !== 'pending'), [tasks]);
  const overallProgress = useMemo(() => {
    if (!tasks.length) return 0;
    const total = tasks.reduce((acc, t) => acc + (t.totalBytes || 0), 0);
    const done = tasks.reduce((acc, t) => acc + (t.uploadedBytes || 0), 0);
    return total > 0 ? Math.round((done / total) * 100) : 0;
  }, [tasks]);
  return (
    <Modal
      open={open}
      onClose={() => (canClose ? onClose() : null)}
      title="Upload files"
      subtitle={`Destination: ${directory || '/'}`}
      footer={
        <ModalFooter>
          <Button
            variant="ghost"
            size="md"
            onClick={() => (canClose ? onClose() : null)}
            disabled={!canClose}
            data-dialog-cancel="true"
          >
            Close
          </Button>
        </ModalFooter>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="text-sm text-neutral-600 dark:text-neutral-300">
            {totalStats.completed}/{totalStats.total} completed
            {totalStats.bytesTotal > 0 ? (
              <span className="ml-2 text-neutral-500">
                {Math.round(totalStats.bytesDone / 1024)} KiB / {Math.round(totalStats.bytesTotal / 1024)} KiB
              </span>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <input ref={inputRef} type="file" multiple className="hidden" onChange={handleFilesPicked} />
            <Button variant="secondary" size="md" onClick={handlePickMore}>
              Add more
            </Button>
            <Button variant="ghost" size="md" onClick={handleCancelAll}>
              Cancel all
            </Button>
          </div>
        </div>

        <div className="h-2 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
          <div
            className="h-full bg-white transition-all"
            style={{
              width: `${overallProgress}%`,
            }}
          />
        </div>

        <div className="max-h-80 overflow-auto rounded-md border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800">
          {tasks.map((t) => {
            const speed = t.speedBps > 0 ? `${(t.speedBps / 1024).toFixed(1)} KiB/s` : '—';
            const statusText =
              t.status === 'pending'
                ? 'Queued'
                : t.status === 'uploading'
                  ? 'Uploading'
                  : t.status === 'completed'
                    ? 'Completed'
                    : t.status === 'cancelled'
                      ? 'Cancelled'
                      : 'Error';
            return (
              <div key={t.id} className="p-3 bg-white dark:bg-neutral-900">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {t.file.name}
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-500">
                      {Math.round((t.uploadedBytes || 0) / 1024)} / {Math.round((t.totalBytes || 0) / 1024)} KiB
                      <span className="mx-1">•</span>
                      {speed}
                      <span className="mx-1">•</span>
                      {statusText}
                      {t.error ? <span className="ml-1 text-red-500">{t.error}</span> : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {t.status === 'uploading' ? <Spinner /> : null}
                    {t.status === 'uploading' || t.status === 'pending' ? (
                      <Button size="sm" variant="ghost" onClick={() => handleCancelTask(t.id)}>
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
                  <div
                    className={cn('h-full transition-all', t.status === 'error' ? 'bg-red-500' : 'bg-white')}
                    style={{
                      width: `${t.progress}%`,
                    }}
                  />
                </div>
              </div>
            );
          })}
          {tasks.length === 0 ? <div className="p-6 text-center text-sm text-neutral-500">No files queued.</div> : null}
        </div>
      </div>
    </Modal>
  );
}
export default FileUploadModal;
