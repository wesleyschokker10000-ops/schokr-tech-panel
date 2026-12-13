import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import type { SoftwareBuild, SoftwareOverview } from '@heliactyl/types/software';
import { useApi } from '@/api/client';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useAlert } from '@/components/ui/Alert';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { Label } from '@/components/ui/Label';
import { EmptyState } from '@/components/ui/EmptyState';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { MinecraftPageLoading, MinecraftLoadingField } from './MinecraftLoading';
import { CheckIcon, CubeIcon } from '@heroicons/react/24/outline';
import { ServerPageCrumb } from './ServerPageCrumb';
import { cn } from '@/utils/cn';
const message = (error: unknown) => (error instanceof Error ? error.message : 'Please try again.');
export function SoftwarePage() {
  const { serverId = '' } = useParams();
  const navigate = useNavigate();
  const { selectedTenantId } = useTenants();
  const tenant = selectedTenantId ?? '';
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { can } = useRoleAccess();
  const { refreshServers } = useDataCache();
  const { notify } = useAlert();
  const canInstall = ['servers:startup', 'servers:settings', 'servers:power'].every((permission) =>
    can(permission, {
      serverId,
    }),
  );
  const [data, setData] = useState<SoftwareOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [key, setKey] = useState('');
  const [game, setGame] = useState('');
  const [build, setBuild] = useState('');
  const [versions, setVersions] = useState<string[]>([]);
  const [builds, setBuilds] = useState<SoftwareBuild[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(true);
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [versionError, setVersionError] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  const versionRequest = useRef(0);
  const buildRequest = useRef(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.servers
      .software(tenant, serverId)
      .then((result) => {
        if (active) {
          setData(result);
          setKey(result.current?.key ?? '');
        }
      })
      .catch((e) => {
        if (active) setError(message(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api.servers, tenant, serverId]);
  useEffect(() => {
    const request = ++versionRequest.current;
    ++buildRequest.current;
    setVersions([]);
    setBuilds([]);
    setGame('');
    setBuild('');
    setVersionError('');
    setLoadingBuilds(false);
    if (!key || !data?.choices.some((c) => c.key === key)) {
      setLoadingVersions(false);
      return;
    }
    setLoadingVersions(true);
    api.servers
      .softwareVersions(tenant, serverId, key)
      .then((result) => {
        if (request !== versionRequest.current) return;
        setVersions(result.items);
        setGame(
          result.items.includes(data.current?.gameVersion ?? '') ? data.current!.gameVersion! : (result.items[0] ?? ''),
        );
      })
      .catch((e) => {
        if (request === versionRequest.current) setVersionError(message(e));
      })
      .finally(() => {
        if (request === versionRequest.current) setLoadingVersions(false);
      });
  }, [api.servers, tenant, serverId, key, data]);
  useEffect(() => {
    const request = ++buildRequest.current;
    setBuilds([]);
    setBuild('');
    if (!key || !game) {
      setLoadingBuilds(false);
      return;
    }
    setLoadingBuilds(true);
    api.servers
      .softwareBuilds(tenant, serverId, key, game)
      .then((result) => {
        if (request !== buildRequest.current) return;
        setBuilds(result.items);
        const installed =
          key === data?.current?.key && game === data.current.gameVersion
            ? result.items.find((b) => b.id === data.current?.build)
            : null;
        setBuild(installed?.id ?? result.items.find((b) => b.recommended)?.id ?? result.items[0]?.id ?? '');
      })
      .catch((e) => {
        if (request === buildRequest.current) setVersionError(message(e));
      })
      .finally(() => {
        if (request === buildRequest.current) setLoadingBuilds(false);
      });
  }, [api.servers, tenant, serverId, key, game, data]);
  const chosen = data?.choices.find((choice) => choice.key === key);
  const install = async () => {
    if (!data || !chosen || !game || !build || installing) return;
    setInstalling(true);
    setInstallError('');
    try {
      await api.servers.installSoftware(tenant, serverId, {
        key,
        gameVersion: game,
        build,
        fingerprint: data.fingerprint,
      });
      setConfirm(false);
      notify({
        title: 'Software installation started',
        description: `Installing ${chosen.label}${game === 'latest' ? '' : ` ${game}`}. You can follow progress in Console.`,
        type: 'success',
      });
      window.dispatchEvent(
        new CustomEvent('server-software-change', {
          detail: {
            serverId,
          },
        }),
      );
      window.dispatchEvent(
        new CustomEvent('server-lifecycle-change', {
          detail: {
            path: `api/tenants/${tenant}/servers/${serverId}/software`,
          },
        }),
      );
      void refreshServers(tenant).catch(() => {});
      void api.servers
        .software(tenant, serverId)
        .then(setData)
        .catch(() => {});
    } catch (e) {
      setInstallError(message(e));
      void api.servers
        .software(tenant, serverId)
        .then(setData)
        .catch(() => {});
      window.dispatchEvent(
        new CustomEvent('server-software-change', {
          detail: {
            serverId,
          },
        }),
      );
    } finally {
      setInstalling(false);
    }
  };
  if (loading) return <MinecraftPageLoading title="Software" />;
  if (error) return <EmptyState title="Could not load server software" description={error} />;
  if (!data?.minecraft)
    return (
      <EmptyState
        icon={<CubeIcon />}
        title="Software is available for Minecraft servers"
        description="This server is running another type of software."
      />
    );
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="server" section="Software" />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Software</h1>
        <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
          Choose what runs your server. Switch software, Minecraft versions, and builds in one place.
        </p>
      </div>
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="mb-1 text-xs font-medium text-neutral-500">Currently configured</p>
              <CardTitle>
                {data.current?.label} {data.current?.gameVersion === 'latest' ? '' : data.current?.gameVersion}
              </CardTitle>
              <CardDescription>
                {data.current?.build && data.current.build !== 'latest'
                  ? `Build ${data.current.build}`
                  : 'Latest configured build'}{' '}
                ·{' '}
                {data.current?.edition === 'java'
                  ? 'Java Edition'
                  : data.current?.edition === 'bedrock'
                    ? 'Bedrock Edition'
                    : 'Minecraft proxy'}
              </CardDescription>
            </div>
            {data.addons && (
              <Button variant="secondary" onClick={() => navigate(`/server/${serverId}/${data.addons!.kind}`)}>
                Manage {data.addons.kind}
              </Button>
            )}
          </div>
        </CardHeader>
      </Card>
      <section className="space-y-3" aria-labelledby="software-heading">
        <h2 id="software-heading" className="text-base font-semibold tracking-tight">
          Server software
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.choices.map((choice) => (
            <Card key={choice.key} className={cn('overflow-hidden', key === choice.key && 'ring-1 ring-brand')}>
              <button
                aria-pressed={key === choice.key}
                onClick={() => {
                  if (key !== choice.key) {
                    setLoadingVersions(true);
                    setLoadingBuilds(true);
                    setKey(choice.key);
                    setVersionError('');
                  }
                }}
                className="flex h-full w-full flex-col p-4 text-left focus-ring hover:bg-black/[.02] dark:hover:bg-white/[.02]"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{choice.label}</span>
                  {key === choice.key ? (
                    <CheckIcon className="size-4 text-brand" />
                  ) : data.current?.key === choice.key ? (
                    <span className="text-xs text-neutral-500">Current</span>
                  ) : null}
                </span>
                <span className="mt-2 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                  {choice.description}
                </span>
              </button>
            </Card>
          ))}
        </div>
      </section>
      {chosen ? (
        <Card>
          <CardHeader>
            <CardTitle>Version &amp; build</CardTitle>
            <CardDescription>
              Select the release you want to install. Plugins and Mods will follow this software and Minecraft version
              automatically.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="software-game-version">
                  {chosen.edition === 'proxy' ? 'Software version' : 'Minecraft version'}
                </Label>
                {loadingVersions ? (
                  <MinecraftLoadingField label="Loading Minecraft versions…" />
                ) : (
                  <Select
                    id="software-game-version"
                    value={game}
                    onChange={(value) => {
                      if (game !== value) {
                        setLoadingBuilds(true);
                        setBuild('');
                        setGame(value);
                        setVersionError('');
                      }
                    }}
                    disabled={installing}
                    options={versions.map((value) => ({
                      value,
                      label: value === 'latest' ? 'Latest supported version' : value,
                    }))}
                    placeholder="No supported versions"
                  />
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="software-build">{key === 'fabric' ? 'Fabric Loader' : 'Build'}</Label>
                {loadingVersions || loadingBuilds ? (
                  <MinecraftLoadingField label="Loading available builds…" />
                ) : (
                  <Select
                    id="software-build"
                    value={build}
                    onChange={setBuild}
                    disabled={installing || !game}
                    options={builds.map((value) => ({
                      value: value.id,
                      label: `${value.label}${value.recommended ? ' · Recommended' : ''}`,
                    }))}
                    placeholder="No builds available"
                  />
                )}
              </div>
            </div>
            {versionError && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {versionError}
              </p>
            )}
            {!versionError && !loadingBuilds && game && !builds.length && (
              <p className="text-sm text-neutral-500">
                There are no supported builds for this version yet. Choose another version.
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="max-w-lg text-xs text-neutral-500">
                Installing updates your startup settings and runtime, stops the server, and runs the installer. Your
                existing worlds and configuration files stay on disk.
              </p>
              <Button
                disabled={!canInstall || !game || !build || loadingVersions || loadingBuilds || installing}
                onClick={() => {
                  setInstallError('');
                  setConfirm(true);
                }}
              >
                Install {chosen.label}
              </Button>
            </div>
            {!canInstall && (
              <p className="text-xs text-neutral-500">
                Installing software requires startup, settings, and power permissions.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <EmptyState
          title="Choose your next software"
          description="Select one of the available options above to see its Minecraft versions and builds."
        />
      )}
      <Modal
        open={confirm}
        onClose={() => {
          if (!installing) setConfirm(false);
        }}
        title={`Install ${chosen?.label ?? 'software'}?`}
        closable={!installing}
        footer={
          <ModalFooter>
            <Button variant="ghost" disabled={installing} onClick={() => setConfirm(false)} data-dialog-cancel="true">
              Cancel
            </Button>
            <Button isLoading={installing} busyText="Starting installation…" onClick={install}>
              Install software
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-3 text-sm text-neutral-500">
          <p>
            {chosen?.label} {game === 'latest' ? 'latest' : game} · {build === 'latest' ? 'latest build' : build}
          </p>
          <p>
            Your server will stop during installation. Start it again from Console when installation finishes. Existing
            plugins and mods are kept, but may not work with the new software.
          </p>
          <p>
            Back up your world before changing software or downgrading Minecraft. Older versions may not open worlds
            saved by newer versions.
          </p>
          {installError && (
            <p role="alert" className="text-red-600 dark:text-red-400">
              {installError}
            </p>
          )}
        </div>

        <HiddenPumpkin id="thistle" className="ml-auto mt-2 flex" />
      </Modal>
    </div>
  );
}
