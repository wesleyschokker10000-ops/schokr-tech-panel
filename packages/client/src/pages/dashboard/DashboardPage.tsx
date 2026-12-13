import { availableResources } from '@/utils/resourceValidation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useNavigate } from 'react-router-dom';
import { useApi } from '@/api/client';
import { useApp } from '@/providers/AppProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useSSE, type SSEUpdate } from '@/hooks/useSSE';
import { Card, CardContent } from '@/components/ui/Card';
import { SelectOption } from '@/components/ui/Select';
import { useAlert } from '@/components/ui/Alert';
import { useServersApi } from '@/api/servers';
import { CreateServerWizard } from '@/components/CreateServerWizard';
import { ServersToolbar } from './ServersToolbar';
import { ServersTable } from './ServersTable';
import { DashboardFaq } from './DashboardFaq';
import { ServerContextMenu } from './ServerContextMenu';
import { isCreditSaleActive } from '@heliactyl/types/halloween';
import { CreditSaleBanner } from '@/components/halloween/CreditSaleBanner';
import { DeleteServerModal } from './DeleteServerModal';
import type { EggInfo, LocationInfo } from '@/api/client';
import type { DashboardLiveUpdate, DashboardServer } from './types';

export function DashboardPage() {
  const { token, user } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const serversApi = useServersApi();
  const { config } = useApp();
  const { selectedTenantId } = useTenants();
  const { can } = useRoleAccess();
  const { cache, refreshServers, refreshResources } = useDataCache();
  const { notify } = useAlert();
  const navigate = useNavigate();

  // ── SSE live updates ─────────────────────────────────────────────────────
  const handleSSEUpdate = useCallback(
    (update: SSEUpdate) => {
      if (update.tenantId !== selectedTenantId) return;
      // Boundary cast: SSEUpdate carries `type: string` straight from JSON.parse;
      // DashboardLiveUpdate enumerates the server's LiveUpdateType union.
      setLiveUpdates((prev) => [...prev, update as DashboardLiveUpdate]);
    },
    [selectedTenantId],
  );

  // ── Server state ─────────────────────────────────────────────────────────
  const [servers, setServers] = useState<DashboardServer[]>([]);
  const [locations, setLocations] = useState<LocationInfo[]>([]);
  const [eggs, setEggs] = useState<EggInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateWizard, setShowCreateWizard] = useState(false);
  const [wizardInitialData, setWizardInitialData] = useState<{
    name: string;
    eggId: string;
    location: string;
    memoryMb: string;
    diskMb: string;
    cpuPercent: string;
  } | null>(null);
  const [creating, setCreating] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [serverToDelete, setServerToDelete] = useState<DashboardServer | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | number | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const [menuServer, setMenuServer] = useState<DashboardServer | null>(null);
  const [serverStatusMap, setServerStatusMap] = useState<Record<string, string>>({});
  const [serverConnMap, setServerConnMap] = useState<Record<string, 'connecting' | 'connected' | 'failed'>>({});
  const [serverStatsMap, setServerStatsMap] = useState<
    Record<string, { memoryBytes: number; memoryLimitBytes: number; cpu: number; receivedAt: number }>
  >({});
  const [statsLoadingMap, setStatsLoadingMap] = useState<Record<string, boolean>>({});
  const [firstShownAtMap, setFirstShownAtMap] = useState<Record<string, number>>({});
  const [liveUpdates, setLiveUpdates] = useState<DashboardLiveUpdate[]>([]);
  const [shiftPressed, setShiftPressed] = useState(false);
  const statsClearTimersRef = useRef<Record<string, ReturnType<typeof setTimeout> | null>>({});
  const processedUpdateCountRef = useRef(0);

  const canViewDashboardServers = can('dashboard:servers', { dashboardSection: 'servers' }) && can('servers:view');
  const canCreateServers = can('servers:create');
  const canPowerServers = can('servers:power');
  const canDeleteServers = can('servers:delete');
  const scopedServers = useMemo(() => servers.filter((s) => can('servers:view', { serverId: s.id })), [servers, can]);

  useSSE({
    tenantIds: selectedTenantId ? [selectedTenantId] : [],
    serverIds: scopedServers.map((server) => server.id),
    onUpdate: handleSSEUpdate,
  });

  // ── Location options ─────────────────────────────────────────────────────
  const locationOptions = useMemo(() => {
    const options: SelectOption[] = [{ value: '', label: 'Select a location' }];
    for (const location of locations) {
      options.push({ value: location.slug, label: location.name, flag: config.locationFlags?.[location.slug] });
    }
    if (shiftPressed) {
      options.push({
        value: 'knobslobbers-central',
        label: 'Knobslobbers Central',
        flag: config.locationFlags?.['knobslobbers-central'],
        disabled: true,
      });
    }
    return options;
  }, [locations, shiftPressed, config.locationFlags]);

  // ── Load servers + eggs + locations ─────────────────────────────────────
  const loadData = useCallback(async () => {
    if (!selectedTenantId) return;
    setLoading(true);
    try {
      const cachedServers = cache.servers[selectedTenantId] || [];
      let nextLocations = cache.locations || [];
      let nextEggs = cache.eggs || [];

      // Self-heal a stale/empty background preload (e.g. while the panel was
      // briefly unreachable) so the create-server wizard always has data.
      if (!nextLocations.length) {
        const res = await api.core.locations().catch(() => null);
        nextLocations = res?.items || [];
      }
      if (!nextEggs.length) {
        const res = await api.core.eggs().catch(() => null);
        nextEggs = res?.items || [];
      }

      setServers(cachedServers);
      setLocations(nextLocations);
      setEggs(nextEggs);
    } finally {
      setLoading(false);
    }
  }, [selectedTenantId, cache, api]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // ── Open create wizard ───────────────────────────────────────────────────
  const openingCreateRef = useRef(false);
  const activeTenantRef = useRef(selectedTenantId);
  activeTenantRef.current = selectedTenantId;
  const openCreateModal = useCallback(async () => {
    if (!selectedTenantId || openingCreateRef.current) return;
    openingCreateRef.current = true;
    try {
      const resourcesRes = await refreshResources(selectedTenantId);
      if (activeTenantRef.current !== selectedTenantId) return;
      setWizardInitialData({
        name: '',
        eggId: eggs.length > 0 ? eggs[0].eggId.toString() : '',
        memoryMb: availableResources(resourcesRes).memoryMb.toString() || '1024',
        diskMb: availableResources(resourcesRes).diskMb.toString() || '2048',
        cpuPercent: availableResources(resourcesRes).cpuPercent.toString() || '100',
        location: locations.length > 0 ? locations[0].slug : '',
      });
      setShowCreateWizard(true);
    } catch {
      notify({ type: 'error', description: 'Could not load available resources. Please try again.' });
    } finally {
      openingCreateRef.current = false;
    }
  }, [selectedTenantId, refreshResources, notify, eggs, locations]);

  // Listen for navbar CTA event
  const openCreateModalRef = useRef(openCreateModal);
  useEffect(() => {
    openCreateModalRef.current = openCreateModal;
  }, [openCreateModal]);
  useEffect(() => {
    const handler = () => {
      void openCreateModalRef.current();
    };
    window.addEventListener('open-create-server', handler);
    return () => window.removeEventListener('open-create-server', handler);
  }, []);

  // ── Live updates ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (!liveUpdates.length) return;
    const startIndex = processedUpdateCountRef.current;
    if (startIndex >= liveUpdates.length) return;
    for (let i = startIndex; i < liveUpdates.length; i++) {
      const u = liveUpdates[i];
      switch (u.type) {
        case 'server_created':
          void loadData();
          break;
        case 'server_deleted':
          void loadData();
          break;
        case 'server_status': {
          const serverId = u.data?.serverId;
          const status = u.data?.status;
          if (serverId && typeof status === 'string') setServerStatusMap((prev) => ({ ...prev, [serverId]: status }));
          break;
        }
        case 'server_stats': {
          const serverId = u.data?.serverId;
          const stats = u.data?.stats;
          if (serverId && stats) {
            const memoryBytes = Number(stats?.memory_bytes ?? stats?.memoryBytes ?? 0);
            const memoryLimitBytes = Number(stats?.memory_limit_bytes ?? stats?.memoryLimitBytes ?? 0);
            const cpu = Number(stats?.cpu_absolute ?? stats?.cpu ?? 0);
            setServerConnMap((prev) => ({ ...prev, [serverId]: 'connected' }));
            const state = String(stats?.state || '');
            if (state) setServerStatusMap((prev) => ({ ...prev, [serverId]: state }));
            setServerStatsMap((prev) => ({
              ...prev,
              [serverId]: { memoryBytes, memoryLimitBytes, cpu, receivedAt: Date.now() },
            }));
            const first = firstShownAtMap[serverId] || Date.now();
            const elapsed = Date.now() - first;
            const minHold = 500;
            if (elapsed >= minHold) {
              setStatsLoadingMap((prev) => ({ ...prev, [serverId]: false }));
            } else {
              if (statsClearTimersRef.current[serverId]) clearTimeout(statsClearTimersRef.current[serverId]);
              statsClearTimersRef.current[serverId] = setTimeout(() => {
                setStatsLoadingMap((prev) => ({ ...prev, [serverId]: false }));
                statsClearTimersRef.current[serverId] = null;
              }, minHold - elapsed);
            }
          }
          break;
        }
      }
    }
    const processedCount = liveUpdates.length;
    processedUpdateCountRef.current = 0;
    setLiveUpdates((prev) => prev.slice(processedCount));
  }, [liveUpdates, loadData, firstShownAtMap]);

  // Track when rows first appear
  useEffect(() => {
    const now = Date.now();
    setFirstShownAtMap((prev) => {
      const next = { ...prev };
      for (const s of scopedServers) {
        if (!(s.id in next)) next[s.id] = now;
      }
      return next;
    });
    setStatsLoadingMap((prev) => {
      const next = { ...prev };
      for (const s of scopedServers) {
        if (!(s.id in next)) next[s.id] = true;
      }
      return next;
    });
    const ids = new Set(scopedServers.map((s) => s.id));
    Object.keys(statsClearTimersRef.current).forEach((id) => {
      if (!ids.has(id) && statsClearTimersRef.current[id]) {
        clearTimeout(statsClearTimersRef.current[id]);
        statsClearTimersRef.current[id] = null;
      }
    });
  }, [scopedServers]);

  useEffect(() => {
    const timers = statsClearTimersRef.current;
    return () => {
      for (const timer of Object.values(timers)) if (timer) clearTimeout(timer);
    };
  }, []);

  // Shift key easter egg
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.shiftKey) setShiftPressed(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (!e.shiftKey) setShiftPressed(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  // ── Server actions ───────────────────────────────────────────────────────
  const handleCreateServer = async (data: {
    name: string;
    eggId: string;
    location: string;
    memoryMb: string;
    diskMb: string;
    cpuPercent: string;
  }) => {
    if (!selectedTenantId) return;
    setCreating(true);
    try {
      const created = await api.servers.create(selectedTenantId, {
        name: data.name,
        eggId: Number(data.eggId),
        memoryMb: Number(data.memoryMb),
        diskMb: Number(data.diskMb),
        cpuPercent: Number(data.cpuPercent),
        location: data.location,
      });
      notify({ type: 'success', description: 'Server created successfully' });
      setShowCreateWizard(false);
      setWizardInitialData(null);
      await refreshServers(selectedTenantId);
      if (created?.id) void navigate(`/server/${created.id}/installing`);
    } catch (e) {
      notify({ type: 'error', description: (e as Error)?.message || 'Failed to create server' });
      throw e;
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!selectedTenantId || !serverToDelete) return;
    setDeleting(true);
    try {
      await api.servers.delete(selectedTenantId, serverToDelete.id);
      notify({ type: 'success', description: 'Server deleted successfully' });
      setServers((prev) => prev.filter((s) => s.id !== serverToDelete.id));
      setShowDeleteModal(false);
      setServerToDelete(null);
      await refreshServers(selectedTenantId);
    } catch (e) {
      notify({ type: 'error', description: (e as Error)?.message || 'Failed to delete server' });
    } finally {
      setDeleting(false);
    }
  };

  const sendPowerAction = useCallback(
    async (serverId: string, action: 'start' | 'restart' | 'stop' | 'kill') => {
      if (!selectedTenantId) return;
      try {
        await serversApi.sendServerPower(serverId, selectedTenantId, action);
      } catch (e) {
        notify({ type: 'error', description: (e as Error)?.message || 'Failed to send power signal' });
      }
    },
    [notify, selectedTenantId, serversApi],
  );

  // ── No tenant selected ───────────────────────────────────────────────────
  if (!selectedTenantId) {
    return (
      <div className="space-y-6">
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-neutral-600 dark:text-neutral-400">
              Select or create a team to view your servers.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-8">
      {isCreditSaleActive() && <CreditSaleBanner />}

      {/* ── Servers section ── */}
      {canViewDashboardServers ? (
        <>
          <div className="space-y-3">
            <ServersToolbar
              serverCount={scopedServers.length}
              canCreateServers={canCreateServers}
              openCreateModal={openCreateModal}
            />

            {/* Table */}
            <ServersTable
              loading={loading}
              servers={servers}
              visibleServers={scopedServers}
              canCreateServers={canCreateServers}
              openCreateModal={openCreateModal}
              user={user}
              navigate={navigate}
              serverConnMap={serverConnMap}
              firstShownAtMap={firstShownAtMap}
              serverStatusMap={serverStatusMap}
              serverStatsMap={serverStatsMap}
              statsLoadingMap={statsLoadingMap}
              openMenuId={openMenuId}
              setOpenMenuId={setOpenMenuId}
              setMenuPosition={setMenuPosition}
              setMenuServer={setMenuServer}
            />
          </div>

          {/* ── Context menu portal ── */}
          {openMenuId && menuPosition && menuServer ? (
            <ServerContextMenu
              menuPosition={menuPosition}
              menuServer={menuServer}
              serverStatusMap={serverStatusMap}
              canPowerServers={canPowerServers}
              canDeleteServers={canDeleteServers}
              setOpenMenuId={setOpenMenuId}
              setMenuServer={setMenuServer}
              sendPowerAction={sendPowerAction}
              navigate={navigate}
              setServerToDelete={setServerToDelete}
              setShowDeleteModal={setShowDeleteModal}
            />
          ) : null}
        </>
      ) : null}

      <DashboardFaq />

      {/* ── Wizards / Modals ── */}
      <CreateServerWizard
        open={showCreateWizard}
        onClose={() => {
          setShowCreateWizard(false);
          setWizardInitialData(null);
        }}
        onSubmit={handleCreateServer}
        eggs={eggs}
        locations={locations}
        locationOptions={locationOptions}
        initialData={wizardInitialData || undefined}
        isSubmitting={creating}
        resources={selectedTenantId ? (cache.resources[selectedTenantId] ?? null) : null}
        onRefreshResources={() => {
          if (!selectedTenantId) return Promise.reject(new Error('Select a team'));
          return refreshResources(selectedTenantId);
        }}
      />

      <DeleteServerModal
        showDeleteModal={showDeleteModal}
        setShowDeleteModal={setShowDeleteModal}
        serverToDelete={serverToDelete}
        deleting={deleting}
        handleDeleteConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
