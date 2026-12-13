import { Checkbox } from '@/components/ui/Checkbox';
import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ValidatedForm, ValidatedInput as Input, ValidatedTextarea as Textarea } from '@/components/ui/ValidatedInput';
import { PageSkeleton, Skeleton, LoadingField } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeftIcon, ArrowPathIcon, TrashIcon } from '@heroicons/react/24/outline';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import CopyToClipboard from '@/components/ui/CopyToClipboard';
import { Tooltip } from '@/components/ui/Tooltip';
import { useApp } from '@/providers/AppProvider';
import { cn } from '@/utils/cn';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { ServerPageCrumb } from './ServerPageCrumb';
import type { NodeStats } from '@/components/create-server-wizard/types';
import { parseNodeName, formatBytes, formatPercent, getLoadLevel } from '@/components/create-server-wizard/helpers';
interface ServerSettingsResponse {
  id: string;
  name: string;
  description: string;
  sftp: {
    host: string;
    port: number;
    username: string;
    url?: string | null;
  };
  node?: {
    id: string | number | null;
    name: string | null;
    fqdn?: string | null;
    scheme?: string | null;
    public?: boolean | null;
  };
  pteroServerId: number;
  identifier: string;
  createdAt?: string;
}
interface ServerSummary {
  id: string;
  name?: string | null;
  identifier?: string | null;
}
interface MetadataField {
  key: string;
  label: string;
  value: string;
  mono: boolean;
  extra?: string | null;
  copy?: string | null;
}
export function SettingsPage() {
  const ritual = useBonusRitual('bonus-locksmith');
  const { serverId } = useParams<{
    serverId: string;
  }>();
  const navigate = useNavigate();
  const { token } = useAuth();
  const { selectedTenantId, tenants } = useTenants();
  const { config } = useApp();
  const { notify } = useAlert();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const [, setServer] = useState<ServerSummary | null>(null);
  const [settings, setSettings] = useState<ServerSettingsResponse | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [reinstallOpen, setReinstallOpen] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const [keepSnapshots, setKeepSnapshots] = useState(true);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletingServer, setDeletingServer] = useState(false);
  const [targetsLoading, setTargetsLoading] = useState(true);
  const [transferTargets, setTransferTargets] = useState<
    Array<{
      id: number;
      name: string;
      fqdn: string;
      freeAllocations: number;
    }>
  >([]);
  const [targetNodeId, setTargetNodeId] = useState<number | null>(null);
  const [transferring, setTransferring] = useState(false);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [nodeStats, setNodeStats] = useState<Record<number, NodeStats>>({});
  const [loadingStats, setLoadingStats] = useState<Record<number, boolean>>({});
  const fetchingRef = useRef<Set<number>>(new Set());
  const isOwner = tenants.find((tenant) => tenant.id === selectedTenantId)?.role === 'owner';
  const fetchSettings = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const settingsResponse = await api.servers.settings(selectedTenantId, serverId);
      setServer({
        id: settingsResponse.id,
        name: settingsResponse.name ?? null,
        identifier: settingsResponse.identifier ?? null,
      });
      setSettings(settingsResponse);
      setName(settingsResponse.name ?? '');
      setDescription(settingsResponse.description ?? '');
    } catch (err) {
      const message = (err as Error)?.message || 'Failed to load server settings';
      setServer(null);
      setSettings(null);
      setLoadError(message);
    } finally {
      setIsLoading(false);
    }
  }, [api, selectedTenantId, serverId]);
  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings]);
  useEffect(() => {
    if (!selectedTenantId || !serverId) return;
    let active = true;
    setTargetsLoading(true);
    api.servers
      .transferTargets(selectedTenantId, serverId)
      .then((result) => {
        if (!active) return;
        setTransferTargets(result.targets);
        if (result.targets.length && !targetNodeId) setTargetNodeId(result.targets[0]?.id ?? null);
      })
      .catch(() => {
        if (active) setTransferTargets([]);
      })
      .finally(() => {
        if (active) setTargetsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api.servers, selectedTenantId, serverId]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchNodeStats = useCallback(async (node: { id: number; fqdn: string }) => {
    if (fetchingRef.current.has(node.id)) return;
    fetchingRef.current.add(node.id);
    setLoadingStats((prev) => ({
      ...prev,
      [node.id]: true,
    }));
    try {
      const res = await fetch(`https://${node.fqdn}:8080/api/stats`, {
        headers: {
          Accept: 'application/json',
        },
      });
      if (res.ok) {
        const raw = (await res.json()) as {
          cpu?: {
            model?: string;
            threads?: number;
            used?: number;
          };
          memory?: {
            used?: number;
            total?: number;
          };
          disk?: {
            used?: number;
            total?: number;
          };
        };
        const stats: NodeStats = {
          stats: {
            cpu: raw.cpu,
            memory: {
              used: (raw.memory?.used || 0) * 1048576,
              total: (raw.memory?.total || 0) * 1048576,
            },
            disk: {
              used: (raw.disk?.used || 0) * 1048576,
              total: (raw.disk?.total || 0) * 1048576,
            },
          },
        };
        setNodeStats((prev) => ({
          ...prev,
          [node.id]: stats,
        }));
      }
    } catch {
      // stats unavailable
    } finally {
      fetchingRef.current.delete(node.id);
      setLoadingStats((prev) => {
        const { [node.id]: _, ...rest } = prev;
        return rest;
      });
    }
  }, []);
  const handleTransfer = async () => {
    if (!selectedTenantId || !serverId || !targetNodeId) return;
    setTransferConfirmOpen(false);
    setTransferring(true);
    try {
      await api.servers.transfer(selectedTenantId, serverId, targetNodeId);
      notify({
        type: 'success',
        title: 'Transfer started',
        description: 'The server will move to the new node shortly.',
      });
      await fetchSettings();
    } catch (err) {
      notify({
        type: 'error',
        title: 'Transfer failed',
        description: (err as Error).message || 'Could not start transfer',
      });
    } finally {
      setTransferring(false);
    }
  };
  const handleRefresh = useCallback(() => {
    void fetchSettings();
  }, [fetchSettings]);
  const hasChanges = useMemo(() => {
    if (!settings) return false;
    return name.trim() !== (settings.name ?? '') || description.trim() !== (settings.description ?? '');
  }, [description, name, settings]);
  const sftpDetails = useMemo(() => {
    const rawHost = settings?.sftp?.host?.trim() || '';
    const rawUrl = settings?.sftp?.url?.trim() || '';
    const rawUsername = settings?.sftp?.username?.trim() || '';
    const port = settings?.sftp?.port ?? 2022;
    const normalizedPrimaryHost = (() => {
      if (rawUrl) return rawUrl;
      if (!rawHost) return '';
      const hasScheme = rawHost.startsWith('sftp://');
      const hasPort = /:[0-9]+$/.test(hasScheme ? rawHost.replace(/^sftp:\/\//, '') : rawHost);
      if (hasScheme) return rawHost;
      if (hasPort) return `sftp://${rawHost}`;
      return `sftp://${rawHost}:${port}`;
    })();
    if (normalizedPrimaryHost) {
      return {
        hostLabel: normalizedPrimaryHost,
        hostCopy: normalizedPrimaryHost,
        usernameLabel: rawUsername || 'Not available',
        usernameCopy: rawUsername,
        port,
        hasHost: true,
        hasUsername: Boolean(rawUsername),
      };
    }
    let fallbackHost = '';
    if (settings?.node?.fqdn && settings.node.fqdn.trim()) {
      fallbackHost = `sftp://${settings.node.fqdn.trim()}:${port}`;
    } else if (typeof window !== 'undefined') {
      try {
        if (config.apiBaseUrl && config.apiBaseUrl !== '/') {
          const resolved = new URL(config.apiBaseUrl, window.location.origin);
          fallbackHost = `sftp://${resolved.hostname}:${port}`;
        } else {
          fallbackHost = `sftp://${window.location.hostname}:${port}`;
        }
      } catch {
        fallbackHost =
          typeof window.location?.hostname === 'string' && window.location.hostname
            ? `sftp://${window.location.hostname}:${port}`
            : '';
      }
    }
    const displayHost = fallbackHost || 'Not available';
    return {
      hostLabel: displayHost,
      hostCopy: fallbackHost,
      usernameLabel: rawUsername || 'Not available',
      usernameCopy: rawUsername,
      port,
      hasHost: Boolean(fallbackHost),
      hasUsername: Boolean(rawUsername),
    };
  }, [config.apiBaseUrl, settings]);
  const connectionFields = useMemo(() => {
    return [
      {
        key: 'host',
        label: 'Host',
        value: sftpDetails.hostLabel,
        copy: sftpDetails.hasHost ? sftpDetails.hostCopy : null,
        span: 1,
      },
      {
        key: 'port',
        label: 'Port',
        value: String(sftpDetails.port),
        copy: String(sftpDetails.port),
        span: 1,
      },
      {
        key: 'username',
        label: 'Username',
        value: sftpDetails.usernameLabel,
        copy: sftpDetails.hasUsername ? sftpDetails.usernameCopy : null,
        span: 2,
      },
    ];
  }, [sftpDetails]);
  const metadataFields = useMemo<MetadataField[]>(() => {
    if (!settings) return [];
    const fields: MetadataField[] = [
      {
        key: 'node',
        label: 'Node',
        value: settings.node?.name || 'Unknown node',
        extra: settings.node?.id ? `ID ${settings.node.id}` : null,
        mono: false,
      },
      {
        key: 'serverId',
        label: 'Server ID',
        value: String(settings.pteroServerId),
        copy: String(settings.pteroServerId),
        mono: true,
      },
      {
        key: 'identifier',
        label: 'Identifier',
        value: settings.identifier || 'Not assigned',
        copy: settings.identifier ? settings.identifier : null,
        mono: true,
      },
    ];
    if (settings.createdAt) {
      fields.push({
        key: 'created',
        label: 'Created',
        value: new Date(settings.createdAt).toLocaleString(),
        mono: false,
      });
    }
    return fields;
  }, [settings]);
  const handleCopyToast = useCallback(
    (label: string) => {
      notify({
        type: 'success',
        description: `${label} copied to clipboard.`,
      });
    },
    [notify],
  );
  const handleCopyError = useCallback(
    (label: string) => {
      notify({
        type: 'error',
        title: 'Copy failed',
        description: `Could not copy ${label}.`,
      });
    },
    [notify],
  );
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || !selectedTenantId || !serverId || !hasChanges) return;
    setSaving(true);
    try {
      const payload: {
        name?: string;
        description?: string;
      } = {};
      if (name.trim() !== settings.name) payload.name = name.trim();
      if (description.trim() !== settings.description) payload.description = description.trim();
      const updated = await api.servers.updateSettings(selectedTenantId, serverId, payload);
      setSettings(updated);
      setName(updated.name ?? '');
      setDescription(updated.description ?? '');
      notify({
        type: 'success',
        title: 'Server updated',
      });
    } catch (err) {
      const message = (err as Error)?.message || 'Failed to update server';
      notify({
        type: 'error',
        title: 'Update failed',
        description: message,
      });
    } finally {
      setSaving(false);
    }
  };
  const handleDeleteServer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId) return;
    setDeletingServer(true);
    try {
      await api.servers.delete(selectedTenantId, serverId, keepSnapshots);
      notify({
        type: 'success',
        title: 'Server deleted',
      });
      setDeleteOpen(false);
      void navigate('/servers');
    } catch (err) {
      const message = (err as Error)?.message || 'Failed to delete server';
      notify({
        type: 'error',
        title: 'Delete failed',
        description: message,
      });
    } finally {
      setDeletingServer(false);
    }
  };
  const handleReset = useCallback(() => {
    if (!settings) return;
    setName(settings.name ?? '');
    setDescription(settings.description ?? '');
  }, [settings]);
  const handleReinstall = async () => {
    if (!selectedTenantId || !serverId) return;
    setReinstalling(true);
    try {
      await api.servers.reinstall(selectedTenantId, serverId);
      notify({
        type: 'success',
        title: 'Reinstall triggered',
        description: 'The server reinstall process has been started.',
      });
      setReinstallOpen(false);
    } catch (err) {
      const message = (err as Error)?.message || 'Failed to trigger reinstall';
      notify({
        type: 'error',
        title: 'Reinstall failed',
        description: message,
      });
    } finally {
      setReinstalling(false);
    }
  };
  if (isLoading) {
    return <PageSkeleton title="Settings" layout="form" />;
  }
  if (loadError || !settings) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 text-center">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">Unable to load settings</h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{loadError || 'Server unavailable'}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="md" variant="ghost" onClick={handleRefresh} disabled={isLoading}>
            <ArrowPathIcon className={cn('h-4 w-4', isLoading && 'animate-spin')} />
            <span className="ml-2">Try again</span>
          </Button>
          <Button variant="ghost" onClick={() => navigate('/servers')}>
            <ArrowLeftIcon className="mr-2 h-4 w-4" />
            Back to servers
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Settings"
        actions={
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              size="md"
              variant="ghost"
              onClick={handleRefresh}
              disabled={isLoading}
              aria-label="Refresh settings"
            >
              <ArrowPathIcon className={cn('h-4 w-4', isLoading && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Settings</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Change some common settings for your server.</p>
        </div>
      </div>

      <Tabs defaultValue="general" className="w-full" onValueChange={(tab) => ritual(`tab:${tab}`)}>
        <div className="mb-3 overflow-x-auto -mx-2 px-2">
          <TabsList>
            <TabsTrigger value="general">
              <span className="font-medium">General</span>
            </TabsTrigger>
            <TabsTrigger value="danger">
              <span className="font-medium">Danger</span>
            </TabsTrigger>
            <TabsTrigger value="sftp">
              <span className="font-medium">SFTP</span>
            </TabsTrigger>
            <TabsTrigger value="transfer">
              <span className="font-medium">Transfer</span>
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="general">
          <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)]">
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Server profile</CardTitle>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Update how this server appears across the platform.
                </p>
              </CardHeader>
              <CardContent className="pt-4">
                <ValidatedForm id="server-profile-form" className="space-y-6" onSubmit={handleSave}>
                  <div className="grid gap-4">
                    <div className="space-y-2">
                      <Label className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                        Server name
                      </Label>
                      <Input
                        id="server-profile-name"
                        required
                        maxLength={191}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Server name"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">
                        Description
                      </Label>
                      <Textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        rows={4}
                        placeholder="Optional description"
                      />
                    </div>
                  </div>
                </ValidatedForm>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Server metadata</CardTitle>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">Just some useful debug information.</p>
              </CardHeader>
              <CardContent className="pt-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {metadataFields.map((field) => (
                    <div
                      key={field.key}
                      className="rounded-lg border border-neutral-200 bg-white/70 p-4 dark:border-neutral-800 dark:bg-neutral-900/40"
                    >
                      <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">{field.label}</div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-col">
                          <span
                            className={cn(
                              'truncate text-neutral-900 dark:text-neutral-100',
                              field.mono ? 'font-mono text-sm' : 'font-medium text-sm',
                            )}
                          >
                            {field.value}
                          </span>
                          {field.extra ? (
                            <span className="text-xs text-neutral-500 dark:text-neutral-400">{field.extra}</span>
                          ) : null}
                        </div>
                        {field.copy ? (
                          <CopyToClipboard
                            value={field.copy}
                            onCopy={() => {
                              handleCopyToast(field.label);
                              ritual(`copy:${field.key}`);
                            }}
                            onError={() => handleCopyError(field.label)}
                          />
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="transfer">
          <Card>
            <CardHeader className="pb-0">
              <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Transfer server</CardTitle>
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Move this server and its files to another node. It will be unavailable during the transfer.
              </p>
            </CardHeader>
            <CardContent className="pt-4">
              {targetsLoading ? (
                <LoadingField label="Loading transfer destinations…" />
              ) : transferTargets.length ? (
                <div className="space-y-5">
                  <div>
                    <p className="mb-2 text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      Choose a destination node
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {transferTargets.map((node) => {
                        const parsed = parseNodeName(node.name);
                        const stats = nodeStats[node.id];
                        const statsLoading = loadingStats[node.id];
                        const tooltipContent = (
                          <div className="space-y-3 min-w-[280px] max-w-[320px]">
                            <div className="space-y-1 border-b border-neutral-700 dark:border-neutral-300 pb-2">
                              <div className="font-semibold text-sm">{node.name}</div>
                              <div className="text-xs opacity-90">{node.fqdn}</div>
                            </div>
                            <div className="space-y-1">
                              <div className="text-xs font-semibold opacity-90">Free allocations</div>
                              <div className="text-xs">{node.freeAllocations}</div>
                            </div>
                            {statsLoading ? (
                              <div role="status" aria-label="Loading node statistics" className="min-w-48 space-y-2">
                                <Skeleton className="h-3 w-32" />
                                <Skeleton className="h-3 w-48" />
                                <Skeleton className="h-3 w-40" />
                              </div>
                            ) : stats ? (
                              <div className="space-y-3">
                                {stats.stats?.cpu && (
                                  <div className="space-y-1">
                                    <div className="text-xs font-semibold opacity-90">CPU</div>
                                    <div className="text-xs">Usage: {(stats.stats.cpu.used || 0).toFixed(1)}%</div>
                                  </div>
                                )}
                                {stats.stats?.memory && (
                                  <div className="space-y-1">
                                    <div className="text-xs font-semibold opacity-90">Memory</div>
                                    <div className="text-xs">
                                      {formatBytes(stats.stats.memory.used || 0)} /{' '}
                                      {formatBytes(stats.stats.memory.total || 0)}
                                    </div>
                                    <div className="text-xs opacity-75">
                                      {formatPercent(stats.stats.memory.used || 0, stats.stats.memory.total || 1)} used
                                    </div>
                                  </div>
                                )}
                                {stats.stats?.disk && (
                                  <div className="space-y-1">
                                    <div className="text-xs font-semibold opacity-90">Disk</div>
                                    <div className="text-xs">
                                      {formatBytes(stats.stats.disk.used || 0)} /{' '}
                                      {formatBytes(stats.stats.disk.total || 0)}
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="text-xs opacity-75">Stats unavailable</div>
                            )}
                          </div>
                        );
                        const loadInfo = stats
                          ? getLoadLevel(stats)
                          : {
                              level: 'unknown' as const,
                              message: 'Stats not loaded',
                            };
                        const loadColor =
                          loadInfo.level === 'high'
                            ? 'bg-red-500'
                            : loadInfo.level === 'medium'
                              ? 'bg-orange-500'
                              : loadInfo.level === 'low'
                                ? 'bg-emerald-500'
                                : 'bg-neutral-400 dark:bg-neutral-500';
                        const selected = targetNodeId === node.id;
                        return (
                          <Tooltip key={node.id} content={tooltipContent} placement="bottom">
                            <div
                              role="radio"
                              aria-checked={selected}
                              onClick={() => setTargetNodeId(node.id)}
                              onMouseEnter={() => fetchNodeStats(node)}
                              className={cn(
                                'relative inline-flex flex-col items-start rounded-lg w-13 h-13 p-2 px-3 transition-colors cursor-pointer',
                                'bg-neutral-100 dark:bg-neutral-800',
                                selected && 'ring-2 ring-orange-500 bg-orange-50 dark:bg-orange-500/10',
                              )}
                              style={{
                                fontFamily: 'IBM Plex Mono, monospace',
                              }}
                            >
                              <div className="text-sm text-neutral-700 dark:text-neutral-300 leading-tight">
                                {parsed.code}
                              </div>
                              {parsed.number && (
                                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 leading-tight mt-0.5">
                                  {parsed.number}
                                </div>
                              )}
                              <Tooltip content={loadInfo.message} placement="top">
                                <div
                                  className={cn(
                                    'absolute bottom-0 right-0 w-2.5 h-2.5 transition-colors rounded-tl rounded-br-lg',
                                    loadColor,
                                  )}
                                />
                              </Tooltip>
                            </div>
                          </Tooltip>
                        );
                      })}
                    </div>
                  </div>

                  {isOwner && (
                    <div className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white/70 p-4 dark:border-neutral-800/60 dark:bg-neutral-900/40">
                      <div className="text-sm text-neutral-600 dark:text-neutral-300">
                        {targetNodeId ? (
                          <>
                            Moving to{' '}
                            <span className="font-medium text-neutral-900 dark:text-neutral-100">
                              {transferTargets.find((n) => n.id === targetNodeId)?.name}
                            </span>
                          </>
                        ) : (
                          'Select a destination node to begin.'
                        )}
                      </div>
                      <Button
                        onClick={() => setTransferConfirmOpen(true)}
                        isLoading={transferring}
                        disabled={!targetNodeId}
                      >
                        Start transfer
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <EmptyState title="No other nodes are available yet" />
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="danger">
          <div className="space-y-4">
            <div className="rounded-lg bg-red-100 dark:bg-red-900/30 p-6">
              <div className="flex flex-col-reverse md:flex-row items-center md:items-start justify-between gap-6">
                <div className="w-full md:max-w-2xl">
                  <h2 className="text-lg font-semibold text-red-900 dark:text-red-100">Reinstall server</h2>
                  <p className="mt-1 text-sm text-red-700 dark:text-red-200">
                    Stops the server and runs installation scripts again. Some files may be deleted or modified.
                  </p>
                </div>
                <div className="shrink-0">
                  <Button variant="destructive" size="md" onClick={() => setReinstallOpen(true)}>
                    Reinstall server
                  </Button>
                </div>
              </div>
            </div>
            <div className="rounded-lg border border-red-300/60 dark:border-red-900/50 bg-white dark:bg-neutral-900 p-6">
              <div className="flex flex-col-reverse md:flex-row items-center md:items-start justify-between gap-6">
                <div className="w-full md:max-w-2xl">
                  <h2 className="text-lg font-semibold text-red-700 dark:text-red-300">Delete server</h2>
                  <p className="mt-1 text-sm text-red-600 dark:text-red-300/90">
                    Permanently deletes this server from this workspace. This action cannot be undone.
                  </p>
                </div>
                <div className="shrink-0">
                  <Button
                    variant="destructive"
                    size="md"
                    leftIcon={<TrashIcon className="h-4 w-4" />}
                    onClick={() => setDeleteOpen(true)}
                  >
                    Delete server
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="sftp">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)]">
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">SFTP connection</CardTitle>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Use these values to connect with your preferred client.
                </p>
              </CardHeader>
              <CardContent className="pt-4 space-y-4">
                <div className="grid gap-3 md:grid-cols-2">
                  {connectionFields.map((field) => (
                    <div
                      key={field.key}
                      className={cn(
                        'rounded-lg border border-neutral-200/80 bg-white/70 p-4 dark:border-neutral-800/60 dark:bg-neutral-900/40',
                        field.span === 2 ? 'md:col-span-2' : '',
                      )}
                    >
                      <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">{field.label}</div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="break-all font-mono text-sm text-neutral-900 dark:text-neutral-100">
                          {field.value || 'Not available'}
                        </span>
                        {field.copy ? (
                          <CopyToClipboard
                            value={field.copy}
                            onCopy={() => {
                              handleCopyToast(field.label);
                              ritual(`copy:${field.key}`);
                            }}
                            onError={() => handleCopyError(field.label)}
                          />
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Your SFTP password is managed on the Team page.
                </p>
              </CardContent>
            </Card>
          </div>
          <HiddenPumpkin id="bonus-locksmith" className="ml-auto mt-2 flex" />
          <HiddenPumpkin id="bramble" className="ml-auto mt-2 flex" />
        </TabsContent>
      </Tabs>

      {hasChanges &&
        createPortal(
          <div
            className={cn(
              'fixed inset-x-0 bottom-0 z-[95] transition-all duration-200 ease-out',
              hasChanges ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4 pointer-events-none',
            )}
            aria-live="polite"
          >
            <div className="mx-auto max-w-2xl px-3 pb-[env(safe-area-inset-bottom)]">
              <div className="rounded-t-lg border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-neutral-900/95 shadow-2xl backdrop-blur px-3 py-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-neutral-700 dark:text-neutral-300">You have unsaved changes.</div>
                  <div className="flex items-center gap-2">
                    <Button size="md" variant="ghost" onClick={handleReset} disabled={saving}>
                      Reset
                    </Button>
                    <Button size="md" type="submit" form="server-profile-form" isLoading={saving}>
                      Save changes
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      <Modal
        open={reinstallOpen}
        onClose={() => (reinstalling ? null : setReinstallOpen(false))}
        title="Reinstall server"
        footer={
          <ModalFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (reinstalling ? null : setReinstallOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button size="sm" variant="destructive" isLoading={reinstalling} onClick={handleReinstall}>
              Reinstall
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4 text-sm">
          <p>
            This action stops the server and reruns the installation scripts. Some files may be deleted or modified.
            Continue?
          </p>
        </div>
      </Modal>

      <Modal
        open={transferConfirmOpen}
        onClose={() => (transferring ? null : setTransferConfirmOpen(false))}
        title="Transfer server"
        subtitle="Back up before you move"
        footer={
          <ModalFooter>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => (transferring ? null : setTransferConfirmOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button size="sm" isLoading={transferring} onClick={handleTransfer}>
              Start transfer
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4 text-sm">
          <p className="text-neutral-700 dark:text-neutral-300">
            You are about to move <span className="font-medium text-neutral-900 dark:text-neutral-100">{name}</span> to{' '}
            <span className="font-medium text-neutral-900 dark:text-neutral-100">
              {transferTargets.find((n) => n.id === targetNodeId)?.name ?? 'another node'}
            </span>
            .
          </p>
          <div className="rounded-lg border border-amber-300/60 bg-amber-50 p-3.5 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
            <p className="font-semibold">There is a chance of data loss.</p>
            <p className="mt-1 text-sm">
              Please <span className="font-medium underline underline-offset-2">back up any important files</span>{' '}
              before continuing. The server will be temporarily unavailable while its data moves.
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => (deletingServer ? null : setDeleteOpen(false))}
        title="Delete server"
        subtitle="This action is irreversible"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => (deletingServer ? null : setDeleteOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              variant="destructive"
              isLoading={deletingServer}
              leftIcon={<TrashIcon className="h-4 w-4" />}
            >
              Delete
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleDeleteServer} />}
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Are you sure you want to permanently delete this server? This will remove it from this workspace.
          </p>
          <div className="flex items-start gap-3 text-sm">
            <Checkbox
              checked={keepSnapshots}
              onChange={setKeepSnapshots}
              ariaLabel="Keep offsite snapshots in the team library"
              className="mt-1 shrink-0"
            />
            <span>
              Keep offsite snapshots in the team's library
              <span className="mt-1 block text-xs text-neutral-500">
                You can download or restore retained snapshots to another server. Uncheck to permanently delete them.
              </span>
            </span>
          </div>
        </div>
      </Modal>
    </div>
  );
}
export default SettingsPage;
