import { useLocale } from '@/hooks/useLocale';
import { Skeleton } from '@/components/ui/Skeleton';
import { Badge } from '@/components/ui/Badge';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type {
  AddonInventory,
  AddonKind,
  AddonPlan,
  AddonProject,
  AddonSoftware,
  AddonVersion,
  InstalledAddon,
} from '@heliactyl/types/addons';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { Checkbox } from '@/components/ui/Checkbox';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/EmptyState';
import { SideSheet } from '@/components/ui/SideSheet';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import Spinner from '@/components/ui/Spinner';
import { MinecraftPageLoading, MinecraftLoadingCards, MinecraftLoadingField } from './MinecraftLoading';
import { useAlert } from '@/components/ui/Alert';
import {
  PuzzlePieceIcon,
  ArrowPathIcon,
  MagnifyingGlassIcon,
  ArrowDownTrayIcon,
  CheckIcon,
  ArrowTopRightOnSquareIcon,
} from '@heroicons/react/24/outline';
import { ServerPageCrumb } from './ServerPageCrumb';
import { cn } from '@/utils/cn';
const size = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.';
function ProjectIcon({ project, small = false }: { project?: AddonProject | null; small?: boolean }) {
  const [imageState, setImageState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => setImageState('loading'), [project?.icon]);
  return (
    <div
      className={cn(
        'relative minecraft-loading grid shrink-0 place-items-center overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 dark:border-white/10 dark:bg-neutral-800',
        small ? 'size-10' : 'size-12',
      )}
    >
      {project?.icon && imageState !== 'error' ? (
        <>
          {imageState === 'loading' && <Skeleton className="absolute inset-0" />}
          <img
            src={project.icon}
            alt=""
            loading="lazy"
            className={cn(
              'size-full object-cover transition-opacity duration-150 motion-reduce:transition-none',
              imageState === 'ready' ? 'opacity-100' : 'opacity-0',
            )}
            onLoad={() => setImageState('ready')}
            onError={() => setImageState('error')}
          />
        </>
      ) : (
        <PuzzlePieceIcon className="size-5 text-neutral-400" />
      )}
    </div>
  );
}
export function AddonsPage({ kind }: { kind: AddonKind }) {
  const locale = useLocale();
  const number = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        notation: 'compact',
        maximumFractionDigits: 1,
      }),
    [locale],
  );
  const { serverId = '' } = useParams();
  const { selectedTenantId } = useTenants();
  const tenant = selectedTenantId ?? '';
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();
  const { can } = useRoleAccess();
  const canRestart = can('servers:power', {
    serverId,
  });
  const [restartPending, setRestartPending] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartError, setRestartError] = useState('');
  const title = kind === 'plugins' ? 'Plugins' : 'Mods';
  const [software, setSoftware] = useState<AddonSoftware | null>(null);
  const [environmentLoading, setEnvironmentLoading] = useState(true);
  const [environmentError, setEnvironmentError] = useState('');
  const [gameInput, setGameInput] = useState('');
  const [game, setGame] = useState('');
  const [editingGame, setEditingGame] = useState(false);
  const [savingGame, setSavingGame] = useState(false);
  const [gameError, setGameError] = useState('');
  const [tab, setTab] = useState<'browse' | 'installed'>('browse');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('downloads');
  const [category, setCategory] = useState('');
  const [offset, setOffset] = useState(0);
  const [projects, setProjects] = useState<AddonProject[]>([]);
  const [total, setTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(true);
  const [searchError, setSearchError] = useState('');
  const [installed, setInstalled] = useState<AddonInventory | null>(null);
  const [scanLoading, setScanLoading] = useState(true);
  const [scanError, setScanError] = useState('');
  const [selected, setSelected] = useState<AddonProject | null>(null);
  const [releases, setReleases] = useState<AddonVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [versionError, setVersionError] = useState('');
  const [versionId, setVersionId] = useState('');
  const [preReleases, setPreReleases] = useState(false);
  const [plan, setPlan] = useState<AddonPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<InstalledAddon | null>(null);
  const [revision, setRevision] = useState(0);
  const versionRequest = useRef(0);
  const planRequest = useRef(0);
  useEffect(() => {
    let active = true;
    setEnvironmentLoading(true);
    setEnvironmentError('');
    setInstalled(null);
    setSearchLoading(true);
    setScanLoading(true);
    api.servers
      .addonEnvironment(tenant, serverId)
      .then((data) => {
        if (!active) return;
        setSoftware(data.software);
        setGame(data.software?.gameVersion ?? '');
        setGameInput(data.software?.gameVersion ?? '');
      })
      .catch((e) => {
        if (active) setEnvironmentError(errorText(e));
      })
      .finally(() => {
        if (active) setEnvironmentLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api.servers, tenant, serverId]);
  useEffect(() => {
    if (!software || software.kind !== kind) return;
    let active = true;
    setScanLoading(true);
    setScanError('');
    api.servers
      .addonInstalled(tenant, serverId, kind)
      .then((data) => {
        if (active) setInstalled(data);
      })
      .catch((e) => {
        if (active) setScanError(errorText(e));
      })
      .finally(() => {
        if (active) setScanLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api.servers, tenant, serverId, kind, software, revision]);
  useEffect(() => {
    if (!software || software.kind !== kind || !game) return;
    let active = true;
    setSearchLoading(true);
    setSearchError('');
    setProjects([]);
    const timer = setTimeout(
      () => {
        const q = new URLSearchParams({
          kind,
          gameVersion: game,
          q: query,
          sort,
          offset: String(offset),
          category,
        });
        api.servers
          .addonSearch(tenant, serverId, q)
          .then((data) => {
            if (active) {
              setProjects(data.items);
              setTotal(data.total);
            }
          })
          .catch((e) => {
            if (active) setSearchError(errorText(e));
          })
          .finally(() => {
            if (active) setSearchLoading(false);
          });
      },
      query ? 300 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api.servers, tenant, serverId, kind, software, game, query, sort, offset, category]);
  useEffect(() => {
    const request = ++versionRequest.current;
    ++planRequest.current;
    setPlan(null);
    setVersionId('');
    setReleases([]);
    setVersionError('');
    if (!selected || !game) return;
    setVersionsLoading(true);
    api.servers
      .addonVersions(
        tenant,
        serverId,
        selected.id,
        new URLSearchParams({
          kind,
          gameVersion: game,
        }),
      )
      .then((data) => {
        if (request !== versionRequest.current) return;
        setReleases(data.items);
        setVersionId(data.items.find((v) => v.channel === 'release')?.id ?? data.items[0]?.id ?? '');
        setPreReleases(!data.items.some((v) => v.channel === 'release'));
      })
      .catch((e) => {
        if (request === versionRequest.current) setVersionError(errorText(e));
      })
      .finally(() => {
        if (request === versionRequest.current) setVersionsLoading(false);
      });
  }, [api.servers, tenant, serverId, selected, kind, game]);
  useEffect(() => {
    const request = ++planRequest.current;
    setPlan(null);
    setVersionError('');
    if (!selected || !versionId || !game || scanLoading) {
      setPlanLoading(false);
      return;
    }
    setPlanLoading(true);
    api.servers
      .addonPlan(tenant, serverId, {
        kind,
        gameVersion: game,
        versionId,
      })
      .then((data) => {
        if (request === planRequest.current) setPlan(data);
      })
      .catch((e) => {
        if (request === planRequest.current) setVersionError(errorText(e));
      })
      .finally(() => {
        if (request === planRequest.current) setPlanLoading(false);
      });
  }, [api.servers, tenant, serverId, selected, versionId, game, kind, scanLoading]);
  const installedByProject = useMemo(
    () => new Map(installed?.items.filter((i) => i.project).map((i) => [i.project!.id, i]) ?? []),
    [installed],
  );
  const matched = installed?.items.filter((i) => i.project) ?? [];
  const unmatched = installed?.items.filter((i) => !i.project) ?? [];
  const release = releases.find((v) => v.id === versionId);
  const openProject = (project: AddonProject | null) => {
    setVersionsLoading(true);
    setPlan(null);
    setVersionId('');
    setReleases([]);
    setSelected(project);
  };
  const change = async () => {
    if (!plan || !release || busy) return;
    setBusy(true);
    try {
      const result = await api.servers.addonInstall(tenant, serverId, {
        kind,
        gameVersion: game,
        versionId: release.id,
        expectedVersions: plan.versions.map((v) => v.id),
      });
      notify({
        title: 'Installation complete',
        description: result.backupDirectory
          ? `Previous JARs are saved in /${result.backupDirectory}.`
          : 'Your files are ready.',
        type: 'success',
      });
      setSelected(null);
      if (plan.versions.length) {
        setRestartError('');
        setRestartPending(true);
      }
      setRevision((n) => n + 1);
    } catch (e) {
      setVersionError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!removing || busy) return;
    setBusy(true);
    try {
      const result = await api.servers.addonUninstall(tenant, serverId, kind, removing.filename);
      notify({
        title: `${title.slice(0, -1)} uninstalled`,
        description: `Configuration files were kept. The JAR is saved in /${result.backupDirectory}.`,
        type: 'success',
      });
      setRemoving(null);
      setRestartError('');
      setRestartPending(true);
      setRevision((n) => n + 1);
    } catch (e) {
      notify({
        title: 'Uninstall failed',
        description: errorText(e),
        type: 'error',
      });
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!restartPending || selected || removing) return;
    const timer = window.setTimeout(() => {
      setRestartOpen(true);
      setRestartPending(false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [restartPending, selected, removing]);
  const restart = async () => {
    if (restarting || !canRestart) return;
    setRestarting(true);
    setRestartError('');
    try {
      await api.servers.power(tenant, serverId, 'restart');
      setRestartOpen(false);
      notify({
        title: 'Restart requested',
        description: 'Your server will load the changes as it starts.',
        type: 'success',
      });
    } catch (error) {
      setRestartError(errorText(error));
    } finally {
      setRestarting(false);
    }
  };
  const saveGame = async () => {
    if (savingGame) return;
    setSavingGame(true);
    setGameError('');
    try {
      const data = await api.servers.addonSaveGameVersion(tenant, serverId, gameInput);
      setSoftware(data.software);
      setGame(data.software?.gameVersion ?? '');
      setOffset(0);
      setEditingGame(false);
    } catch (error) {
      setGameError(errorText(error));
    } finally {
      setSavingGame(false);
    }
  };
  if (environmentLoading) return <MinecraftPageLoading title={title} />;
  if (environmentError) return <EmptyState title="Could not identify server software" description={environmentError} />;
  if (!software || software.kind !== kind)
    return (
      <EmptyState
        title={`${title} are unavailable for this software`}
        description="Use Paper or another supported Bukkit server for plugins, or Fabric, Forge, or NeoForge for mods."
      />
    );
  return (
    <Tabs
      defaultValue="browse"
      value={tab}
      onValueChange={(value) => setTab(value as 'browse' | 'installed')}
      className="space-y-6"
    >
      <ServerPageCrumb group="server" section={title} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
            Make your server your own. Discover, install, and manage {kind}.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-neutral-500">
          <Badge>{software.label}</Badge>
          <Badge>Minecraft {game || 'version needed'}</Badge>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setGameInput(game);
              setGameError('');
              setEditingGame(true);
            }}
          >
            Change version
          </Button>
        </div>
      </div>
      {(!software.gameVersion || editingGame) && (
        <Card>
          <form
            className="flex flex-wrap items-end gap-3 p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveGame();
            }}
          >
            <div className="min-w-0 flex-1">
              <Label htmlFor="addon-game-version" className="block text-sm font-medium">
                Which Minecraft version is installed?
              </Label>
              <p className="mb-2 mt-1 text-xs text-neutral-500">
                Set the Minecraft version used to filter compatible releases. This is saved for this server and does not
                change its software.{' '}
                <Link to={`/server/${serverId}/software`} className="font-medium underline underline-offset-2">
                  Change server software
                </Link>
                .
              </p>
              <Input
                id="addon-game-version"
                value={gameInput}
                onChange={(e) => setGameInput(e.target.value.trim())}
                placeholder="e.g. 1.21.11"
                pattern="[0-9]+\.[0-9]+(\.[0-9]+)?(-(pre|rc)[0-9]+)?"
                required
                className="max-w-xs"
              />
            </div>
            {gameError && (
              <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
                {gameError}
              </p>
            )}
            {game && (
              <Button type="button" variant="ghost" disabled={savingGame} onClick={() => setEditingGame(false)}>
                Cancel
              </Button>
            )}
            <Button type="submit" isLoading={savingGame} busyText="Saving…">
              Save version
            </Button>
          </form>
        </Card>
      )}
      <div className="flex items-center justify-between gap-3">
        <TabsList>
          <TabsTrigger value="browse">Discover</TabsTrigger>
          <TabsTrigger value="installed">
            Installed{installed && <span className="text-xs text-neutral-500">{matched.length}</span>}
          </TabsTrigger>
        </TabsList>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setRevision((n) => n + 1)}
          disabled={scanLoading || busy}
          aria-label="Rescan installed files"
        >
          <ArrowPathIcon className={cn('size-4', scanLoading && 'animate-spin')} />
        </Button>
      </div>
      <div className="min-h-4 text-xs text-neutral-500" role="status">
        {scanLoading && (
          <span className="inline-flex items-center gap-2">
            <Spinner size="sm" />
            Checking installed JARs…
          </span>
        )}
      </div>
      {scanError && (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/20 p-3 text-sm text-amber-700 dark:text-amber-300"
        >
          Could not check installed files: {scanError}{' '}
          <Button variant="ghost" size="sm" onClick={() => setRevision((n) => n + 1)}>
            Retry
          </Button>
        </div>
      )}
      <TabsContent value="browse" className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
            <Input
              aria-label={`Search ${kind}`}
              className="pl-9"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOffset(0);
              }}
              placeholder={`Search ${kind} by name…`}
            />
          </div>
          <Select
            id="addon-sort"
            value={sort}
            onChange={(v) => {
              setSort(v);
              setOffset(0);
            }}
            options={[
              {
                value: 'downloads',
                label: 'Most popular',
              },
              {
                value: 'relevance',
                label: 'Relevance',
              },
              {
                value: 'updated',
                label: 'Recently updated',
              },
              {
                value: 'newest',
                label: 'Newest',
              },
            ]}
            className="sm:w-48"
          />
        </div>
        <div className="flex flex-wrap gap-2" aria-label="Categories">
          {[
            '',
            'optimization',
            'utility',
            'adventure',
            ...(kind === 'mods' ? ['technology', 'worldgen'] : ['management']),
          ].map((value) => (
            <Button
              size="sm"
              variant={category === value ? 'secondary' : 'ghost'}
              key={value}
              onClick={() => {
                setCategory(value);
                setOffset(0);
              }}
              aria-pressed={category === value}
            >
              {value ? value[0].toUpperCase() + value.slice(1) : 'All categories'}
            </Button>
          ))}
        </div>
        {!game ? (
          <EmptyState
            title="Choose your Minecraft version"
            description="Once you select the installed game version above, compatible projects will appear here."
          />
        ) : searchLoading ? (
          <MinecraftLoadingCards label={`Loading compatible ${kind}…`} />
        ) : searchError ? (
          <EmptyState title="The catalog is unavailable" description={searchError} />
        ) : !projects.length ? (
          <EmptyState
            icon={<MagnifyingGlassIcon />}
            title="No matches found"
            description="Try a different search or category. Results are filtered to your server software and Minecraft version."
          />
        ) : (
          <>
            <p className="text-xs text-neutral-500">
              {total.toLocaleString(locale)} projects · Compatible with {software.label} {game}
            </p>
            <div className="grid gap-3 lg:grid-cols-2">
              {projects.map((p) => (
                <Card key={p.id} className="overflow-hidden">
                  <button
                    onClick={() => openProject(p)}
                    className="group flex h-full w-full min-w-0 flex-col p-4 text-left transition-colors hover:bg-black/[.02] dark:hover:bg-white/[.02] focus-ring"
                  >
                    <div className="flex w-full items-start gap-3">
                      <ProjectIcon project={p} />
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate text-base font-semibold tracking-tight">{p.title}</h2>
                        <p className="truncate text-xs text-neutral-500">
                          {p.author ? `by ${p.author}` : 'Modrinth project'}
                        </p>
                      </div>
                      {installedByProject.has(p.id) && (
                        <Badge>
                          <CheckIcon className="size-3" />
                          Installed
                        </Badge>
                      )}
                    </div>
                    <p className="my-3 line-clamp-2 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {p.description}
                    </p>
                    <div className="mt-auto flex w-full items-center justify-between gap-2 pt-1 text-xs text-neutral-500">
                      <span className="flex items-center gap-1">
                        <ArrowDownTrayIcon className="size-3.5" />
                        {number.format(p.downloads)}
                      </span>
                      <span>
                        {p.categories
                          .filter((c) => !software.loaders.includes(c))
                          .slice(0, 2)
                          .join(' · ')}
                      </span>
                      <span className="font-medium text-neutral-700 dark:text-neutral-300">View versions →</span>
                    </div>
                  </button>
                </Card>
              ))}
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>
                {offset + 1}–{Math.min(offset + projects.length, total)} of {total.toLocaleString(locale)}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  disabled={offset === 0}
                  onClick={() => setOffset((n) => Math.max(0, n - 20))}
                >
                  Previous
                </Button>
                <Button variant="secondary" disabled={offset + 20 >= total} onClick={() => setOffset((n) => n + 20)}>
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </TabsContent>
      <TabsContent value="installed" className="space-y-4">
        {scanLoading && !installed ? (
          <MinecraftLoadingCards rows label="Matching your JARs to the catalog…" />
        ) : !installed ? (
          <EmptyState title="Installed files could not be loaded" description="Use the refresh button to try again." />
        ) : !installed.items.length ? (
          <EmptyState
            icon={<PuzzlePieceIcon />}
            title={`No ${kind} installed yet`}
            description={`Find something for your server in Discover. Required dependencies will be included automatically.`}
          >
            <Button onClick={() => setTab('browse')}>Discover {kind}</Button>
          </EmptyState>
        ) : (
          <>
            {matched.map((item) => (
              <Card key={item.filename} className="flex flex-wrap items-center gap-3 p-4">
                <ProjectIcon project={item.project} small />
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-semibold tracking-tight">{item.project!.title}</h2>
                  <p className="mt-0.5 break-all text-xs text-neutral-500">
                    {item.version?.number} · {size(item.size)}
                  </p>
                  <p className="mt-1 truncate font-mono text-[11px] text-neutral-400" title={item.filename}>
                    {item.filename}
                  </p>
                </div>
                <div className="flex w-full gap-2 sm:w-auto">
                  <Button variant="secondary" disabled={!game || busy} onClick={() => openProject(item.project)}>
                    Change version
                  </Button>
                  <Button variant="ghost" disabled={busy} onClick={() => setRemoving(item)}>
                    Uninstall
                  </Button>
                </div>
              </Card>
            ))}
            {!!unmatched.length && (
              <Card className="p-4">
                <h2 className="text-sm font-medium">
                  Other JARs <span className="ml-1 text-neutral-500">{unmatched.length}</span>
                </h2>
                <p className="my-2 text-xs text-neutral-500">
                  These files could not be matched to the catalog. They have been left in place.
                </p>
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {unmatched.map((item) => (
                    <div key={item.filename} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs" title={item.filename}>
                          {item.filename}
                        </p>
                        {item.error && <p className="mt-1 text-xs text-neutral-500">{item.error}</p>}
                      </div>
                      <span className="shrink-0 text-xs text-neutral-500">{size(item.size)}</span>
                    </div>
                  ))}
                </div>
                <Link
                  className="mt-3 inline-block text-sm font-medium underline underline-offset-4"
                  to={`/server/${serverId}/files?path=/${kind}`}
                >
                  Manage in Files
                </Link>
              </Card>
            )}
          </>
        )}
      </TabsContent>
      <p className="text-xs text-neutral-400">
        Catalog and downloads provided by{' '}
        <a href="https://modrinth.com" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Modrinth
        </a>
        . Compatibility is based on the versions listed by each author.
      </p>
      <SideSheet
        open={!!selected}
        onClose={() => {
          if (!busy) setSelected(null);
        }}
        title={selected?.title ?? title}
        closeDisabled={busy}
        footer={
          <div className="flex items-center justify-end gap-3">
            <Button type="button" variant="ghost" className="mr-auto" disabled={busy} onClick={() => setSelected(null)}>
              Cancel
            </Button>
            <Button
              onClick={change}
              isLoading={busy}
              busyText="Installing…"
              disabled={!plan?.versions.length || planLoading || versionsLoading || scanLoading || busy}
            >
              {versionsLoading || planLoading || scanLoading
                ? 'Checking…'
                : plan && !plan.versions.length
                  ? 'Already installed'
                  : installedByProject.has(selected?.id ?? '')
                    ? 'Switch version'
                    : 'Install'}
            </Button>
          </div>
        }
      >
        {selected && (
          <div className="space-y-5 p-4 pt-12">
            <div className="flex items-start gap-4">
              <ProjectIcon project={selected} />
              <div className="min-w-0">
                <h2 className="text-xl font-semibold tracking-tight">{selected.title}</h2>
                <p className="mt-1 text-xs text-neutral-500">
                  {selected.author ? `by ${selected.author} · ` : ''}
                  {number.format(selected.downloads)} downloads
                </p>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">{selected.description}</p>
            <a
              className="inline-flex items-center gap-1 text-sm font-medium underline underline-offset-4"
              href={`https://modrinth.com/project/${encodeURIComponent(selected.slug || selected.id)}`}
              target="_blank"
              rel="noreferrer"
            >
              Project page
              <ArrowTopRightOnSquareIcon className="size-3.5" />
            </a>
            {installedByProject.has(selected.id) && (
              <div className="rounded-lg bg-neutral-100 p-3 text-sm dark:bg-neutral-800">
                Installed: <span className="font-medium">{installedByProject.get(selected.id)?.version?.number}</span>
              </div>
            )}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="addon-version" className="text-sm font-medium">
                  Version
                </Label>
                <div className="flex items-center gap-2 text-xs text-neutral-500">
                  <Checkbox
                    ariaLabel="Include pre-releases"
                    checked={preReleases}
                    onChange={(checked) => {
                      setPreReleases(checked);
                      if (!checked && release?.channel !== 'release')
                        setVersionId(releases.find((v) => v.channel === 'release')?.id ?? '');
                    }}
                  />
                  Include pre-releases
                </div>
              </div>
              {versionsLoading ? (
                <MinecraftLoadingField label="Loading compatible releases…" />
              ) : (
                <Select
                  id="addon-version"
                  value={versionId}
                  onChange={setVersionId}
                  disabled={busy}
                  options={releases
                    .filter((v) => preReleases || v.channel === 'release')
                    .map((v) => ({
                      value: v.id,
                      label: `${v.number} · ${v.channel} · ${new Date(v.published).toLocaleDateString(locale)}`,
                    }))}
                  placeholder="No compatible versions"
                />
              )}
              <p className="text-xs text-neutral-500">
                Only releases for {software.label} and Minecraft {game} are shown.
              </p>
            </div>
            {versionError && (
              <div
                role="alert"
                className="rounded-lg border border-red-500/20 p-3 text-sm text-red-600 dark:text-red-400"
              >
                {versionError}
              </div>
            )}
            {(planLoading || (scanLoading && !!versionId)) && (
              <Card className="space-y-3 p-4">
                <p role="status" className="flex items-center gap-2 text-sm text-neutral-500">
                  <Spinner size="sm" />
                  Checking compatibility and required dependencies…
                </p>
                <MinecraftLoadingField label="Preparing installation preview…" />
              </Card>
            )}
            {plan && !!plan.versions.length && (
              <Card className="p-4">
                <h3 className="text-sm font-semibold">Ready to install</h3>
                <p className="mt-1 text-xs text-neutral-500">
                  Required dependencies are included. Review all changes before installing.
                </p>
                <ul className="mt-3 divide-y divide-neutral-100 dark:divide-neutral-800">
                  {plan.versions.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium">{v.name}</p>
                        <p className="text-xs text-neutral-500">
                          {v.number}
                          {v.projectId !== selected.id ? ' · Required dependency' : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs text-neutral-500">
                        {size(v.files.find((f) => f.primary)?.size ?? v.files[0]?.size ?? 0)}
                      </span>
                    </li>
                  ))}
                </ul>
                {plan.warnings.map((w) => (
                  <p key={w} className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                    {w}
                  </p>
                ))}
              </Card>
            )}
            <p className="text-xs leading-relaxed text-neutral-500">
              Configuration files stay in place. Replaced JARs are kept in a hidden recovery folder in your server root,
              which you can manage in Files.
            </p>
          </div>
        )}
      </SideSheet>
      <Modal
        open={!!removing}
        onClose={() => {
          if (!busy) setRemoving(null);
        }}
        title={`Uninstall ${removing?.project?.title ?? title.slice(0, -1)}?`}
        closable={!busy}
        footer={
          <ModalFooter>
            <Button variant="ghost" disabled={busy} onClick={() => setRemoving(null)} data-dialog-cancel="true">
              Cancel
            </Button>
            <Button variant="destructive" isLoading={busy} onClick={remove}>
              Uninstall
            </Button>
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          Configuration files will be kept, and the JAR will be moved to a recovery folder. Required dependencies will
          not be removed.
        </p>
      </Modal>
      <Modal
        open={restartOpen}
        onClose={() => {
          if (!restarting) setRestartOpen(false);
        }}
        title="Restart your server?"
        closable={!restarting}
        footer={
          <ModalFooter>
            <Button
              variant="ghost"
              disabled={restarting}
              onClick={() => setRestartOpen(false)}
              data-dialog-cancel="true"
            >
              Not now
            </Button>
            {canRestart && (
              <Button isLoading={restarting} busyText="Restarting…" onClick={restart}>
                Restart server
              </Button>
            )}
          </ModalFooter>
        }
      >
        <p className="text-sm text-neutral-500">
          Your {kind} changes are ready. Restart now to load them, or keep playing and restart later.
        </p>
        {!canRestart && (
          <p className="mt-3 text-sm text-neutral-500">
            Ask a team member with power permissions to restart the server.
          </p>
        )}
        {restartError && (
          <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
            {restartError}
          </p>
        )}
      </Modal>
    </Tabs>
  );
}
