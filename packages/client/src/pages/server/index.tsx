import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useParams, useLocation } from 'react-router-dom';
import { useRoleAccess } from '@/providers/RoleAccessProvider';
import { ServerAvailability } from './ServerAvailability';
import { useTenants } from '@/providers/TenantProvider';
import { PageSkeleton, routeLoadingLayout } from '@/components/ui/Skeleton';

const SoftwarePage = lazy(() => import('./Software').then((m) => ({ default: m.SoftwarePage })));
const AddonsPage = lazy(() => import('./Addons').then((m) => ({ default: m.AddonsPage })));
const AnalyticsPage = lazy(() => import('./Analytics').then((m) => ({ default: m.AnalyticsPage })));
const ConsolePage = lazy(() => import('./Console').then((m) => ({ default: m.ConsolePage })));
const FilesPage = lazy(() => import('./Files').then((m) => ({ default: m.FilesPage })));
const FileEditorPage = lazy(() => import('./FileEditor').then((m) => ({ default: m.FileEditorPage })));
const BackupsPage = lazy(() => import('./Backups').then((m) => ({ default: m.BackupsPage })));
const SnapshotsPage = lazy(() => import('./Snapshots').then((m) => ({ default: m.SnapshotsPage })));
const SettingsPage = lazy(() => import('./Settings').then((m) => ({ default: m.SettingsPage })));
const StartupPage = lazy(() => import('./Startup').then((m) => ({ default: m.StartupPage })));
const NetworkPage = lazy(() => import('./Network').then((m) => ({ default: m.NetworkPage })));
const SchedulesPage = lazy(() => import('./Schedules').then((m) => ({ default: m.SchedulesPage })));
const ResourcesPage = lazy(() => import('./Resources').then((m) => ({ default: m.ResourcesPage })));
const ActivityPage = lazy(() => import('./Activity').then((m) => ({ default: m.ActivityPage })));

export function ServerRoutes() {
  const { pathname } = useLocation();
  const { serverId = '' } = useParams();
  const { selectedTenantId } = useTenants();
  const { can } = useRoleAccess();
  const allow = (permission: string) => can(permission, { serverId });
  const firstAllowed =
    [
      allow('servers:console') ? '' : null,
      allow('servers:view') ? 'analytics' : null,
      allow('servers:files') ? 'files' : null,
      allow('servers:backups') ? 'backups' : null,
      allow('servers:snapshots') ? 'snapshots' : null,
      allow('servers:schedules') ? 'schedules' : null,
      allow('servers:startup') ? 'startup' : null,
      allow('servers:network') ? 'network' : null,
      allow('servers:resources') ? 'resources' : null,
      allow('servers:settings') ? 'settings' : null,
      allow('servers:activity') ? 'activity' : null,
    ].find((path) => path !== null) ?? '';

  const content = (
    <Suspense fallback={<PageSkeleton layout={routeLoadingLayout(pathname)} />}>
      <Routes>
        {allow('servers:view') ? (
          <Route path="software" element={<SoftwarePage key={`${selectedTenantId}:${serverId}`} />} />
        ) : null}
        {allow('servers:view') ? (
          <Route path="analytics" element={<AnalyticsPage key={`${selectedTenantId}:${serverId}`} />} />
        ) : null}
        {allow('servers:console') ? <Route index element={<ConsolePage />} /> : null}
        {allow('servers:console') ? <Route path="console" element={<ConsolePage />} /> : null}
        {allow('servers:files') ? (
          <Route
            path="plugins"
            element={<AddonsPage key={`${selectedTenantId}:${serverId}:plugins`} kind="plugins" />}
          />
        ) : null}
        {allow('servers:files') ? (
          <Route path="mods" element={<AddonsPage key={`${selectedTenantId}:${serverId}:mods`} kind="mods" />} />
        ) : null}
        {allow('servers:files') ? <Route path="files" element={<FilesPage />} /> : null}
        {allow('servers:files') ? <Route path="files/edit" element={<FileEditorPage />} /> : null}
        {allow('servers:backups') ? <Route path="backups" element={<BackupsPage />} /> : null}
        {allow('servers:snapshots') ? <Route path="snapshots" element={<SnapshotsPage />} /> : null}
        {allow('servers:schedules') ? <Route path="schedules" element={<SchedulesPage />} /> : null}
        {allow('servers:network') ? <Route path="network" element={<NetworkPage />} /> : null}
        {allow('servers:startup') ? <Route path="startup" element={<StartupPage />} /> : null}
        {allow('servers:resources') ? <Route path="resources" element={<ResourcesPage />} /> : null}
        {allow('servers:settings') ? <Route path="settings" element={<SettingsPage />} /> : null}
        {allow('servers:activity') ? <Route path="activity" element={<ActivityPage />} /> : null}
        <Route path="*" element={<Navigate to={firstAllowed} replace />} />
      </Routes>
    </Suspense>
  );
  if (pathname.replace(/\/$/, '').endsWith('/analytics')) return content;
  return (
    <ServerAvailability key={`${selectedTenantId}:${serverId}`} tenantId={selectedTenantId || ''} serverId={serverId}>
      {content}
    </ServerAvailability>
  );
}
