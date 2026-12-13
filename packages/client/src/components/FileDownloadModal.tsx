import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
interface FileDownloadModalProps {
  open: boolean;
  onClose: () => void;
  serverId: string;
  filePath: string;
}
export default function FileDownloadModal(props: FileDownloadModalProps) {
  const { open, onClose, serverId, filePath } = props;
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const [progress, setProgress] = useState(0);
  const [bytesDone, setBytesDone] = useState(0);
  const [bytesTotal, setBytesTotal] = useState<number | null>(null);
  const [speedBps, setSpeedBps] = useState(0);
  const [status, setStatus] = useState<'idle' | 'fetching' | 'saving' | 'done' | 'error' | 'cancelled'>('idle');
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const filename = useMemo(() => {
    const parts = filePath.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : 'download';
  }, [filePath]);
  useEffect(() => {
    if (!open) {
      setProgress(0);
      setBytesDone(0);
      setBytesTotal(null);
      setSpeedBps(0);
      setStatus('idle');
      setError(null);
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    if (!selectedTenantId || !serverId || !filePath) return;
    let cancelled = false;
    void (async () => {
      setStatus('fetching');
      try {
        const { url } = await api.servers.fileDownloadUrl(selectedTenantId, serverId, filePath);
        if (cancelled) return;
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const startedAt = Date.now();
        const res = await fetch(url, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const total = Number(res.headers.get('content-length')) || null;
        setBytesTotal(total);
        const reader = res.body?.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await (reader as ReadableStreamDefaultReader<Uint8Array>).read();
          if (done) break;
          if (cancelled) return;
          if (value) {
            chunks.push(value);
            loaded += value.byteLength;
            setBytesDone(loaded);
            const elapsed = Math.max(1, Date.now() - startedAt);
            setSpeedBps((loaded * 1000) / elapsed);
            if (total) setProgress(Math.round((loaded / total) * 100));
          }
        }
        if (cancelled) return;
        setStatus('saving');
        const blob = new Blob(chunks as BlobPart[]);
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(objectUrl);
        setStatus('done');
        // Auto-close after a short delay
        setTimeout(() => onCloseRef.current(), 400);
      } catch (e) {
        if (cancelled) return;
        if ((e as Error)?.name === 'AbortError') {
          setStatus('cancelled');
        } else {
          setStatus('error');
          setError((e as Error)?.message || 'Download failed');
        }
      }
    })();
    return () => {
      cancelled = true;
      abortRef.current?.abort();
    };
  }, [open, selectedTenantId, serverId, filePath, api.servers, filename]);
  return (
    <Modal
      open={open}
      onClose={() => {
        if (status === 'fetching' || status === 'saving') {
          abortRef.current?.abort();
        }
        onClose();
      }}
      title="Downloading"
      subtitle={filePath}
      footer={
        status === 'fetching' || status === 'saving' ? (
          <ModalFooter>
            <Button
              variant="ghost"
              size="md"
              onClick={() => {
                abortRef.current?.abort();
              }}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
          </ModalFooter>
        ) : (
          <ModalFooter>
            <Button variant="ghost" size="md" onClick={onClose}>
              Close
            </Button>
          </ModalFooter>
        )
      }
    >
      <div className="space-y-3">
        <div className="text-sm text-neutral-600 dark:text-neutral-300">
          {bytesTotal
            ? `${Math.round(bytesDone / 1024)} / ${Math.round(bytesTotal / 1024)} KiB`
            : `${Math.round(bytesDone / 1024)} KiB`}
          <span className="mx-2">•</span>
          {speedBps > 0 ? `${(speedBps / 1024).toFixed(1)} KiB/s` : '—'}
          <span className="mx-2">•</span>
          {status === 'fetching'
            ? 'Downloading...'
            : status === 'saving'
              ? 'Saving...'
              : status === 'done'
                ? 'Completed'
                : status === 'cancelled'
                  ? 'Cancelled'
                  : error
                    ? 'Error'
                    : 'Idle'}
        </div>
        <div className="h-2 w-full rounded-full bg-neutral-200 dark:bg-neutral-800 overflow-hidden">
          <div
            className="h-full bg-white transition-all"
            style={{
              width: `${bytesTotal ? progress : bytesDone > 0 ? 5 : 0}%`,
            }}
          />
        </div>
      </div>
    </Modal>
  );
}
