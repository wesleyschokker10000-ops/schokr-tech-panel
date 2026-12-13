import { PageSkeleton } from '@/components/ui/Skeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import type { ServerSummary, TenantResources } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { ResourceFields } from '@/components/resources/ResourceFields';
import { availableResources, validateResources, type ResourceValues } from '@/utils/resourceValidation';
import { useDataCache } from '@/providers/DataCacheProvider';
import { ArrowLeftIcon, ArrowPathIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { ServerPageCrumb } from './ServerPageCrumb';

export function ResourcesPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { notify } = useAlert();
  const { refreshServers } = useDataCache();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [server, setServer] = useState<ServerSummary | null>(null);
  const [tenantRes, setTenantRes] = useState<TenantResources | null>(null);

  const [values, setValues] = useState<ResourceValues>({ memoryMb: '', diskMb: '', cpuPercent: '' });
  const [validationMessage, setValidationMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [serversRes, resRes] = await Promise.all([
        api.servers.list(selectedTenantId),
        api.tenants.resources(selectedTenantId),
      ]);
      const found = serversRes.items?.find((s) => s.id === serverId);
      if (!found) {
        setLoadError('Server not found');
        setServer(null);
        setTenantRes(null);
        return;
      }
      setServer(found);
      setTenantRes(resRes);
      setValues({
        memoryMb: String(found.memoryMb ?? ''),
        diskMb: String(found.diskMb ?? ''),
        cpuPercent: String(found.cpuPercent ?? ''),
      });
      setValidationMessage('');
    } catch (e) {
      setLoadError((e as Error)?.message || 'Failed to load resources');
    } finally {
      setLoading(false);
    }
  }, [api, selectedTenantId, serverId]);

  useEffect(() => {
    void load();
  }, [load]);

  const allowances = useMemo(
    () => (tenantRes && server ? availableResources(tenantRes, server) : null),
    [tenantRes, server],
  );
  const errors = validateResources(values, allowances);
  const hasErrors = Object.keys(errors).length > 0;

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedTenantId || !serverId || hasErrors || saving) return;
    setSaving(true);
    setValidationMessage('');
    try {
      // Recheck without resetting the entered values, including changes made by another team member.
      const [freshResources, freshServers] = await Promise.all([
        api.tenants.resources(selectedTenantId),
        api.servers.list(selectedTenantId),
      ]);
      const current = freshServers.items.find((item) => item.id === serverId);
      if (!current) throw new Error('Server not found');
      setTenantRes(freshResources);
      setServer(current);
      if (Object.keys(validateResources(values, availableResources(freshResources, current))).length) {
        setValidationMessage('Available resources have changed. Review the highlighted values.');
        return;
      }
      await api.servers.updateResources(selectedTenantId, serverId, {
        memoryMb: Number(values.memoryMb),
        diskMb: Number(values.diskMb),
        cpuPercent: Number(values.cpuPercent),
      });
      notify({ type: 'success', title: 'Resources updated' });
      void refreshServers(selectedTenantId);
      await load();
    } catch (error) {
      const description = error instanceof Error ? error.message : 'Could not update resources';
      setValidationMessage(description);
      notify({ type: 'error', title: 'Update failed', description });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <PageSkeleton title="Resources" layout="form" />;
  }
  if (loadError || !server) {
    return (
      <div className="max-w-xl mx-auto text-center space-y-4">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{loadError || 'Server unavailable'}</p>
        <Button variant="ghost" onClick={() => navigate('/servers')}>
          <ArrowLeftIcon className="h-4 w-4 mr-1" />
          Back to servers
        </Button>
      </div>
    );
  }

  const max = allowances;
  const toGiB = (mib: number) => (mib > 0 ? (mib / 1024).toFixed(2) : '0.00');
  const subtitle = max
    ? `You can allocate up to ${max.memoryMb} MiB (~${toGiB(max.memoryMb)} GiB) memory, ${max.diskMb} MiB (~${toGiB(max.diskMb)} GiB) disk, and ${max.cpuPercent}% CPU.`
    : 'Adjust your server resources within your plan limits.';

  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Resources"
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button variant="ghost" size="md" onClick={() => load()} disabled={loading}>
              <ArrowPathIcon className={cn('h-4 w-4', loading && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Resources</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">{subtitle}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-0">
          <CardTitle className="text-base text-neutral-900 dark:text-neutral-100">Allocation</CardTitle>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">
            Set limits for this server. Changes may require a restart.
          </p>
        </CardHeader>
        <CardContent className="pt-4">
          <form className="grid gap-4 max-w-md" onSubmit={handleSave} noValidate>
            <ResourceFields
              values={values}
              onChange={(next) => {
                setValues(next);
                setValidationMessage('');
              }}
              limits={allowances}
              idPrefix="server-resource"
              disabled={saving}
              className="grid gap-4"
            />
            {validationMessage && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                {validationMessage}
              </p>
            )}
            <div className="flex gap-2">
              <Button type="submit" size="md" isLoading={saving} disabled={hasErrors || !allowances}>
                Save
              </Button>
              <Button type="button" size="md" variant="ghost" onClick={() => load()} disabled={saving}>
                Reset
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default ResourcesPage;
