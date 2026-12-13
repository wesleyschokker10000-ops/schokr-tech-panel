import { PageSkeleton } from '@/components/ui/Skeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import type { ServerSummary } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import { ServerPageCrumb } from './ServerPageCrumb';

const loadMonacoEditor = () => import('./FileMonacoEditor');
const FileMonacoEditor = React.lazy(loadMonacoEditor);

function normaliseFilePath(path: string) {
  if (!path) return '/';
  const cleaned = path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  const withLeading = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLeading === '' ? '/' : withLeading;
}

function getNameFromPath(path: string) {
  const normalised = normaliseFilePath(path);
  if (normalised === '/') return '/';
  const trimmed = normalised.replace(/\/$/, '');
  const idx = trimmed.lastIndexOf('/');
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}

const extensionToLanguage: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  json: 'json',
  md: 'markdown',
  mdx: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  ymlt: 'yaml',
  toml: 'toml',
  ini: 'ini',
  env: 'dotenv',
  html: 'html',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  cs: 'csharp',
  cpp: 'cpp',
  cc: 'cpp',
  c: 'c',
  h: 'c',
  sh: 'shell',
  bash: 'shell',
  sql: 'sql',
  php: 'php',
  // default falls back to plaintext
};

function detectLanguage(path: string) {
  const name = getNameFromPath(path);
  const idx = name.lastIndexOf('.');
  if (idx === -1) return 'plaintext';
  const ext = name.slice(idx + 1).toLowerCase();
  return extensionToLanguage[ext] || 'plaintext';
}

export function FileEditorPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const cachedServers = selectedTenantId ? cache.servers[selectedTenantId] : undefined;
  const { notify } = useAlert();

  const path = normaliseFilePath(searchParams.get('path') || '/');
  const [content, setContent] = useState<string>('');
  const [initialContent, setInitialContent] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const isDirty = content !== initialContent;
  const [, setServer] = useState<ServerSummary | null>(null);
  const [, setLoadingServer] = useState<boolean>(false);
  const [overrideLanguage] = useState<string | null>(null);

  const detectedLanguage = useMemo(() => detectLanguage(path), [path]);
  const language = overrideLanguage || detectedLanguage;
  const isImage = useMemo(() => {
    const ext = (path.split('.').pop() || '').toLowerCase();
    return new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']).has(ext);
  }, [path]);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const isDark = useMemo(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  }, []);

  useEffect(() => {
    if (!isImage) void loadMonacoEditor();
  }, [isImage]);

  useEffect(() => {
    if (!selectedTenantId || !serverId) return;
    let cancelled = false;
    async function loadServer() {
      try {
        setLoadingServer(true);
        const servers = cachedServers || (await api.servers.list(selectedTenantId!)).items;
        if (cancelled) return;
        const found = servers.find((item) => item.id === serverId);
        setServer(found || null);
      } catch {
        // ignore name failures
      } finally {
        if (!cancelled) setLoadingServer(false);
      }
    }
    void loadServer();
    return () => {
      cancelled = true;
    };
  }, [api, selectedTenantId, serverId, cachedServers]);

  useEffect(() => {
    if (!selectedTenantId || !serverId || !path) return;
    let cancelled = false;
    async function fetchContents() {
      try {
        setLoading(true);
        setError(null);
        if (isImage) {
          // For images, fetch a download URL instead of file contents
          const { url } = await api.servers.fileDownloadUrl(selectedTenantId!, serverId!, path);
          if (cancelled) return;
          setImageUrl(url);
          setContent('');
          setInitialContent('');
        } else {
          const res = await api.servers.fileContents(selectedTenantId!, serverId!, path);
          if (cancelled) return;
          setImageUrl(null);
          setContent(res.content || '');
          setInitialContent(res.content || '');
        }
      } catch (e) {
        if (cancelled) return;
        const message = (e as Error)?.message || 'Failed to load file';
        setError(message);
        notify({ type: 'error', title: 'File', description: message });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void fetchContents();
    return () => {
      cancelled = true;
    };
  }, [api, selectedTenantId, serverId, path, notify, isImage]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!isDirty) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  const handleBack = useCallback(() => {
    if (saving) return;
    void navigate(`/server/${serverId}/files`);
  }, [navigate, saving, serverId]);

  const handleSave = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setSaving(true);
    try {
      await api.servers.writeFile(selectedTenantId, serverId, path, content ?? '');
      setInitialContent(content ?? '');
      notify({ type: 'success', title: 'File saved' });
    } catch (e) {
      const message = (e as Error)?.message || 'Failed to save file';
      notify({ type: 'error', title: 'Save file', description: message });
    } finally {
      setSaving(false);
    }
  }, [api, selectedTenantId, serverId, path, content, notify]);

  const breadcrumbs = useMemo(() => {
    const norm = normaliseFilePath(path);
    const parts = norm.split('/').filter(Boolean);
    let current = '';
    const crumbs = parts.map((part) => {
      current = `${current}/${part}`.replace(/\/{2,}/g, '/');
      return { label: part, path: current };
    });
    return crumbs;
  }, [path]);

  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section={
          <button type="button" className="hover:underline decoration-dotted" onClick={handleBack}>
            Files
          </button>
        }
        trailing={breadcrumbs.map((crumb, i) => (
          <React.Fragment key={crumb.path}>
            <span className="text-neutral-400">/</span>
            {i === breadcrumbs.length - 1 ? (
              <span className="px-2.5 font-semibold text-neutral-900 dark:text-neutral-100">{crumb.label}</span>
            ) : (
              <button
                type="button"
                className="px-2.5 hover:underline decoration-dotted text-neutral-700 dark:text-neutral-300"
                onClick={() => navigate(`/server/${serverId}/files?path=${encodeURIComponent(crumb.path)}`)}
              >
                {crumb.label}
              </button>
            )}
          </React.Fragment>
        ))}
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button size="sm" variant="ghost" onClick={handleBack} disabled={saving}>
              Back
            </Button>
            {!isImage ? (
              <Button size="sm" onClick={handleSave} isLoading={saving} disabled={!isDirty && !saving}>
                Save
              </Button>
            ) : null}
          </div>
        }
      />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            {isImage ? 'Viewing' : 'Editing'} {getNameFromPath(path)}
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            {path} · {language}
          </p>
        </div>
      </div>

      {/* Editor / Image Viewer */}
      {loading ? (
        <PageSkeleton layout="editor" />
      ) : error ? (
        <div className="text-sm text-red-500">{error}</div>
      ) : isImage && imageUrl ? (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 overflow-hidden bg-neutral-50 dark:bg-neutral-900/40 grid place-items-center">
          <div className="p-4 w-full">
            <div className="flex items-center justify-between mb-3">
              <div className="text-sm text-neutral-600 dark:text-neutral-400">{path}</div>
              <div className="flex items-center gap-2">
                <a className="text-sm text-white hover:underline" href={imageUrl} target="_blank" rel="noreferrer">
                  Open in new tab
                </a>
                <a className="text-sm text-white hover:underline" href={imageUrl} download>
                  Download
                </a>
              </div>
            </div>
            <div className="w-full overflow-auto">
              <img
                src={imageUrl}
                alt={getNameFromPath(path)}
                className="mx-auto max-h-[70vh] object-contain rounded-md shadow-sm"
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="border border-neutral-200 dark:border-neutral-800 rounded-lg overflow-hidden">
          <React.Suspense fallback={<PageSkeleton layout="editor" />}>
            <FileMonacoEditor language={language} isDark={isDark} content={content} onChange={setContent} />
          </React.Suspense>
        </div>
      )}
    </div>
  );
}

export default FileEditorPage;
