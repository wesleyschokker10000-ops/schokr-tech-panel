import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { PageSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Textarea } from '@/components/ui/Textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { Label } from '@/components/ui/Label';
import { ArrowLeftIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { Select } from '@/components/ui/Select';
import { ServerPageCrumb } from './ServerPageCrumb';

type StartupVariable = {
  key: string;
  name: string;
  description: string;
  value: string;
  defaultValue: string;
  isEditable: boolean;
  rules: string | null;
};

type StartupResponse = {
  server?: { id: string; name: string | null };
  startup: string;
  dockerImage: string;
  dockerImages?: Record<string, string>;
  variables: StartupVariable[];
  environment: Record<string, string>;
  egg?: { id: number | null; name: string | null };
};

export function StartupPage() {
  const ritual = useBonusRitual('bonus-echo');
  const { serverId } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { selectedTenantId } = useTenants();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();

  const [data, setData] = useState<StartupResponse | null>(null);
  const [startup, setStartup] = useState('');
  const [dockerImage, setDockerImage] = useState('');
  const [variables, setVariables] = useState<StartupVariable[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dockerOptions = useMemo(
    () =>
      Array.from(
        new Set([...(data?.dockerImage ? [data.dockerImage] : []), ...Object.values(data?.dockerImages ?? {})]),
      ),
    [data],
  );
  const [dockerImageMode, setDockerImageMode] = useState<'default' | 'custom'>('custom');
  const [modeInitialized, setModeInitialized] = useState(false);

  const loadData = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.servers.startup(selectedTenantId, serverId);
      setData(response);
      setStartup(response.startup ?? '');
      setDockerImage(response.dockerImage ?? '');
      setVariables(Array.isArray(response.variables) ? response.variables : []);
      setModeInitialized(false);
    } catch (err) {
      setError((err as Error)?.message || 'Failed to load startup configuration');
    } finally {
      setLoading(false);
    }
  }, [api.servers, selectedTenantId, serverId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!data) return;
    if (modeInitialized) return;
    const normalized = (data.dockerImage ?? '').trim();
    if (normalized && dockerOptions.includes(normalized)) {
      setDockerImageMode('default');
      setDockerImage(normalized);
    } else {
      setDockerImageMode('custom');
    }
    setModeInitialized(true);
  }, [data, dockerOptions, modeInitialized]);

  const hasChanges = useMemo(() => {
    if (!data) return false;
    const trimmedStartup = startup.trim();
    const trimmedDocker = dockerImage.trim();
    if (trimmedStartup !== (data.startup ?? '').trim()) return true;
    if (trimmedDocker !== (data.dockerImage ?? '').trim()) return true;
    if (variables.length !== data.variables.length) return true;
    for (let i = 0; i < variables.length; i++) {
      if (variables[i].value !== data.variables[i].value) {
        return true;
      }
    }
    return false;
  }, [data, dockerImage, startup, variables]);

  const handleVariableChange = useCallback((key: string, value: string) => {
    setVariables((prev) => prev.map((variable) => (variable.key === key ? { ...variable, value } : variable)));
  }, []);

  const handleReset = useCallback(() => {
    if (!data) return;
    setStartup(data.startup ?? '');
    setDockerImage(data.dockerImage ?? '');
    setVariables(data.variables ?? []);
    setModeInitialized(false);
  }, [data]);

  const handleRefresh = useCallback(() => {
    void loadData();
  }, [loadData]);

  const handleSubmit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!selectedTenantId || !serverId || !data) return;
      setSaving(true);
      try {
        const payload = {
          startup: startup.trim(),
          dockerImage: dockerImage.trim(),
          variables: variables.map((variable) => ({
            key: variable.key,
            value: variable.value,
          })),
        };
        const updated = await api.servers.updateStartup(selectedTenantId, serverId, payload);
        setData(updated);
        setStartup(updated.startup ?? '');
        setDockerImage(updated.dockerImage ?? '');
        setVariables(Array.isArray(updated.variables) ? updated.variables : []);
        notify({
          type: 'success',
          title: 'Startup updated',
          description: variables.some(
            (v) =>
              /^(?:MC_VERSION|MINECRAFT_VERSION|VANILLA_VERSION|FORGE_VERSION|NEOFORGE_VERSION|LOADER_VERSION)$/.test(
                v.key,
              ) && data.variables.find((old) => old.key === v.key)?.value !== v.value,
          )
            ? 'Version settings saved. Use Software to install the matching server files; restarting alone does not change the JAR.'
            : undefined,
        });
        window.dispatchEvent(new CustomEvent('server-software-change', { detail: { serverId } }));
      } catch (err) {
        const message = (err as Error)?.message || 'Failed to update startup configuration';
        notify({ type: 'error', title: 'Update failed', description: message });
      } finally {
        setSaving(false);
      }
    },
    [api.servers, data, dockerImage, notify, selectedTenantId, serverId, startup, variables],
  );

  const selectOptions = useMemo(() => {
    const base = dockerOptions.map((image) => ({
      value: image,
      label: Object.entries(data?.dockerImages ?? {}).find(([, value]) => value === image)?.[0] ?? image,
    }));
    return [{ value: '__custom__', label: 'Custom image...' }, ...base];
  }, [data, dockerOptions]);

  const selectedDockerOption = useMemo(() => {
    if (dockerImageMode === 'custom') return '__custom__';
    if (dockerOptions.includes(dockerImage)) return dockerImage;
    if (dockerOptions.length > 0) return dockerOptions[0];
    return '__custom__';
  }, [dockerImageMode, dockerOptions, dockerImage]);

  const handleDockerSelectChange = useCallback((value: string) => {
    if (value === '__custom__') {
      setDockerImageMode('custom');
      return;
    }
    setDockerImageMode('default');
    setDockerImage(value);
  }, []);

  if (!selectedTenantId) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Select a team</CardTitle>
        </CardHeader>
      </Card>
    );
  }

  if (loading) {
    return <PageSkeleton title="Startup" layout="form" />;
  }

  if (error || !data) {
    return (
      <div className="mx-auto flex max-w-lg flex-col items-center gap-4 text-center">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
            Unable to load startup configuration
          </h2>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{error || 'Server unavailable'}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button size="md" variant="ghost" onClick={handleRefresh} disabled={loading}>
            <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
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
    <div className={cn('space-y-6', hasChanges && 'pb-24')}>
      <ServerPageCrumb
        group="server"
        section="Startup"
        actions={
          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
            <Button
              size="md"
              variant="ghost"
              onClick={handleRefresh}
              disabled={loading}
              aria-label="Refresh startup configuration"
            >
              <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="space-y-1">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Startup</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Control the command, container image, and variables used when your server boots.
        </p>
      </div>

      <form id="startup-form" className="space-y-6" onSubmit={handleSubmit}>
        <Tabs defaultValue="startup" className="w-full" onValueChange={ritual}>
          <div className="-mx-2 mb-3 overflow-x-auto px-2">
            <TabsList>
              <TabsTrigger value="startup">
                <span className="font-medium">Startup</span>
              </TabsTrigger>
              <TabsTrigger value="variables">
                <span className="font-medium">Variables</span>
              </TabsTrigger>
            </TabsList>
          </div>

          <TabsContent value="startup" className="mt-4">
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Command & image</CardTitle>
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Update the startup command and container image.
                </p>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                <div className="space-y-2">
                  <Label htmlFor="startup-command">Startup command</Label>
                  <Textarea
                    id="startup-command"
                    value={startup}
                    onChange={(event) => setStartup(event.target.value)}
                    rows={4}
                    placeholder="Enter the command executed when the server boots"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="docker-image">Docker image</Label>
                  <div className="space-y-2">
                    <Select
                      value={selectedDockerOption}
                      onChange={handleDockerSelectChange}
                      options={selectOptions}
                      aria-label="Select default docker image or custom"
                    />
                    {dockerImageMode === 'custom' ? (
                      <Input
                        id="docker-image"
                        value={dockerImage}
                        onChange={(event) => setDockerImage(event.target.value)}
                        placeholder="quay.io/pterodactyl/core:java"
                      />
                    ) : null}
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Select one of the default images, or choose "Custom image..." to provide your own registry
                      reference.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="variables" className="mt-4">
            <Card>
              <CardHeader className="pb-0">
                <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Variables</CardTitle>
                {variables.some((v) => /^(?:MC_VERSION|MINECRAFT_VERSION|VANILLA_VERSION)$/.test(v.key)) && (
                  <p className="text-sm text-neutral-500">
                    Changing a version here saves installer settings. To install that version, use{' '}
                    <Link className="text-primary hover:underline" to={`/server/${serverId}/software`}>
                      Software
                    </Link>
                    .
                  </p>
                )}
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  Override environment variables exposed by your egg. Defaults are shown for reference.
                </p>
              </CardHeader>
              <CardContent className="space-y-4 pt-4">
                {variables.length === 0 ? (
                  <EmptyState title="No variables available" />
                ) : (
                  <div className="space-y-4">
                    {variables.map((variable) => (
                      <div
                        key={variable.key}
                        className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            <Label className="mb-0">{variable.name || variable.key}</Label>
                            {variable.description ? (
                              <p className="text-xs text-neutral-600 dark:text-neutral-400">{variable.description}</p>
                            ) : null}
                          </div>
                          <span
                            className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-medium text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                            style={{ fontFamily: 'IBM Plex Mono, monospace' }}
                          >
                            <code>{variable.key}</code>
                          </span>
                        </div>
                        <Input
                          className="mt-3"
                          value={variable.value ?? ''}
                          onChange={(event) => handleVariableChange(variable.key, event.target.value)}
                          disabled={!variable.isEditable}
                        />
                        <div
                          className="mt-2 text-[11px] text-neutral-500 dark:text-neutral-500"
                          style={{ fontFamily: 'IBM Plex Mono, monospace' }}
                        >
                          Default: <code>{variable.defaultValue || '—'}</code>
                        </div>
                        {!variable.isEditable ? (
                          <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-500">
                            This variable is locked by the egg.
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
            <HiddenPumpkin id="bonus-echo" className="ml-auto mt-2 flex" />
            <HiddenPumpkin id="cinder" className="ml-auto mt-2 flex" />
          </TabsContent>
        </Tabs>
      </form>

      {hasChanges &&
        createPortal(
          <div
            className={cn(
              'fixed inset-x-0 bottom-0 z-[95] transition-all duration-200 ease-out',
              hasChanges ? 'opacity-100 translate-y-0' : 'pointer-events-none translate-y-4 opacity-0',
            )}
            aria-live="polite"
          >
            <div className="mx-auto max-w-2xl px-3 pb-[env(safe-area-inset-bottom)]">
              <div className="rounded-t-lg border border-neutral-200 bg-white/95 px-3 py-2 shadow-2xl backdrop-blur dark:border-neutral-800 dark:bg-neutral-900/95">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-neutral-700 dark:text-neutral-300">You have unsaved changes.</div>
                  <div className="flex items-center gap-2">
                    <Button size="md" variant="ghost" onClick={handleReset} disabled={saving}>
                      Reset
                    </Button>
                    <Button size="md" isLoading={saving} type="submit" form="startup-form">
                      Save changes
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

export default StartupPage;
