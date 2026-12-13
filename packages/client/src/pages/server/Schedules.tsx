import { PageSkeleton } from '@/components/ui/Skeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useApi } from '@/api/client';
import type { ServerSummary } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { useAlert } from '@/components/ui/Alert';
import { cn } from '@/utils/cn';
import { ArrowLeftIcon, ArrowPathIcon, PlusIcon } from '@heroicons/react/24/outline';
import type { Cron, CronFieldKey, ScheduleItem, ScheduleTask } from './schedules/types';
import { CRON_TEMPLATE, POWER_SIGNAL_OPTIONS, isValidPowerSignal } from './schedules/helpers';
import { SchedulesTable } from './schedules/SchedulesTable';
import { CreateScheduleModal } from './schedules/CreateScheduleModal';
import { EditScheduleModal } from './schedules/EditScheduleModal';
import { DeleteScheduleModal } from './schedules/DeleteScheduleModal';
import { TaskModal } from './schedules/TaskModal';
import { ServerPageCrumb } from './ServerPageCrumb';

export function SchedulesPage() {
  const { serverId } = useParams<{ serverId: string }>();
  const navigate = useNavigate();
  const { token } = useAuth();
  const getToken = useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const cachedServers = selectedTenantId ? cache.servers[selectedTenantId] : undefined;
  const { notify } = useAlert();

  const [server, setServer] = useState<ServerSummary | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);

  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCron, setNewCron] = useState<Cron>(() => ({ ...CRON_TEMPLATE }));
  const [newActive, setNewActive] = useState(true);

  const [editSchedule, setEditSchedule] = useState<ScheduleItem | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteSchedule, setDeleteSchedule] = useState<ScheduleItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [taskEdit, setTaskEdit] = useState<{ mode: 'create' | 'edit'; scheduleId: number; task?: ScheduleTask } | null>(
    null,
  );
  const [taskSaving, setTaskSaving] = useState(false);
  const [taskAction, setTaskAction] = useState<'command' | 'power'>('command');
  const [taskPayload, setTaskPayload] = useState<string>('');
  const [taskOffset, setTaskOffset] = useState<string>('0');

  const sortedSchedules = useMemo(() => {
    return [...schedules].toSorted((a, b) => a.name.localeCompare(b.name));
  }, [schedules]);

  const handleTaskActionChange = useCallback((value: 'command' | 'power', nextPayload?: string) => {
    setTaskAction(value);
    setTaskPayload(() => {
      if (value === 'power') {
        const candidate = nextPayload ?? '';
        return isValidPowerSignal(candidate) ? candidate : POWER_SIGNAL_OPTIONS[0].value;
      }
      return nextPayload ?? '';
    });
  }, []);

  const handleTaskActionSelect = useCallback(
    (value: string) => {
      const nextAction: 'command' | 'power' = value === 'power' ? 'power' : 'command';
      const nextPayload = nextAction === 'power' ? taskPayload : '';
      handleTaskActionChange(nextAction, nextPayload);
    },
    [handleTaskActionChange, taskPayload],
  );

  const updateEditCronField = useCallback((key: CronFieldKey, value: string) => {
    setEditSchedule((prev) => (prev ? { ...prev, cron: { ...prev.cron, [key]: value } } : prev));
  }, []);

  const loadServer = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    try {
      setLoadingServer(true);
      setServerError(null);
      const servers = cachedServers || (await api.servers.list(selectedTenantId)).items;
      const found = servers.find((s) => s.id === serverId);
      if (!found) {
        setServerError('Server not found');
      } else {
        setServer(found);
      }
    } catch (e) {
      setServerError((e as Error)?.message || 'Failed to load server');
    } finally {
      setLoadingServer(false);
    }
  }, [api, selectedTenantId, serverId, cachedServers]);

  const loadSchedules = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;
    try {
      setLoadingList(true);
      const r = await api.servers.schedulesList(selectedTenantId, serverId);
      const items = (r.items || []) as ScheduleItem[];
      setSchedules(items);
    } catch (e) {
      notify({ type: 'error', title: 'Schedules', description: (e as Error)?.message || 'Failed to load schedules' });
    } finally {
      setLoadingList(false);
    }
  }, [api, selectedTenantId, serverId, notify]);

  useEffect(() => {
    void loadServer();
  }, [loadServer]);
  useEffect(() => {
    if (server) void loadSchedules();
  }, [server, loadSchedules]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId) return;
    setCreating(true);
    try {
      await api.servers.schedulesCreate(selectedTenantId, serverId, {
        name: newName.trim(),
        minute: newCron.minute,
        hour: newCron.hour,
        day_of_month: newCron.dayOfMonth,
        month: newCron.month,
        day_of_week: newCron.dayOfWeek,
        is_active: newActive,
      });
      setCreateOpen(false);
      setNewName('');
      setNewCron({ ...CRON_TEMPLATE });
      setNewActive(true);
      await loadSchedules();
      notify({ type: 'success', title: 'Schedule created' });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Create schedule',
        description: (err as Error)?.message || 'Failed to create schedule',
      });
    } finally {
      setCreating(false);
    }
  };

  const openEdit = async (s: ScheduleItem) => {
    if (!selectedTenantId || !serverId) return;
    try {
      const full = await api.servers.scheduleGet(selectedTenantId, serverId, s.id);
      setEditSchedule(full);
    } catch (e) {
      notify({
        type: 'error',
        title: 'Load schedule',
        description: (e as Error)?.message || 'Failed to load schedule',
      });
    }
  };

  const handleEditSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId || !editSchedule) return;
    setSavingEdit(true);
    try {
      await api.servers.scheduleUpdate(selectedTenantId, serverId, editSchedule.id, {
        name: editSchedule.name,
        minute: editSchedule.cron.minute,
        hour: editSchedule.cron.hour,
        day_of_month: editSchedule.cron.dayOfMonth,
        month: editSchedule.cron.month,
        day_of_week: editSchedule.cron.dayOfWeek,
        is_active: editSchedule.isActive,
      });
      setEditSchedule(null);
      await loadSchedules();
      notify({ type: 'success', title: 'Schedule updated' });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Update schedule',
        description: (err as Error)?.message || 'Failed to update schedule',
      });
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedTenantId || !serverId || !deleteSchedule) return;
    setDeleting(true);
    try {
      await api.servers.scheduleDelete(selectedTenantId, serverId, deleteSchedule.id);
      setDeleteSchedule(null);
      await loadSchedules();
      notify({ type: 'success', title: 'Schedule deleted' });
    } catch (e) {
      notify({ type: 'error', title: 'Delete schedule', description: (e as Error)?.message || 'Failed to delete' });
    } finally {
      setDeleting(false);
    }
  };

  const openTaskCreate = (scheduleId: number) => {
    setTaskEdit({ mode: 'create', scheduleId });
    handleTaskActionChange('command');
    setTaskOffset('0');
  };
  const openTaskEdit = (scheduleId: number, t: ScheduleTask) => {
    const nextAction: 'command' | 'power' = t.action === 'power' ? 'power' : 'command';
    setTaskEdit({ mode: 'edit', scheduleId, task: t });
    handleTaskActionChange(nextAction, t.payload ?? '');
    setTaskOffset(String(t.timeOffset ?? 0));
  };
  const closeTaskModal = () => {
    setTaskEdit(null);
    setTaskSaving(false);
  };
  const handleTaskSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTenantId || !serverId || !taskEdit) return;
    setTaskSaving(true);
    try {
      const parsedOffset = Number.parseInt(taskOffset, 10);
      if (Number.isNaN(parsedOffset) || parsedOffset < 0) {
        setTaskSaving(false);
        notify({
          type: 'error',
          title: 'Invalid offset',
          description: 'Offset must be a zero or positive number of seconds.',
        });
        return;
      }

      const payload =
        taskAction === 'power'
          ? isValidPowerSignal(taskPayload)
            ? taskPayload
            : POWER_SIGNAL_OPTIONS[0].value
          : taskPayload.trim();

      if (taskAction === 'command' && payload.length === 0) {
        setTaskSaving(false);
        notify({ type: 'error', title: 'Missing command', description: 'Enter the command to run for this task.' });
        return;
      }

      const requestBody = {
        action: taskAction,
        payload,
        time_offset: parsedOffset,
      };

      if (taskEdit.mode === 'create') {
        await api.servers.scheduleCreateTask(selectedTenantId, serverId, taskEdit.scheduleId, requestBody);
      } else if (taskEdit.task) {
        await api.servers.scheduleUpdateTask(
          selectedTenantId,
          serverId,
          taskEdit.scheduleId,
          taskEdit.task.id,
          requestBody,
        );
      }
      closeTaskModal();
      // Refresh the specific schedule if being edited, else list
      if (editSchedule && editSchedule.id === taskEdit.scheduleId) {
        const full = await api.servers.scheduleGet(selectedTenantId, serverId, taskEdit.scheduleId);
        setEditSchedule(full);
      } else {
        await loadSchedules();
      }
      notify({ type: 'success', title: 'Task saved' });
    } catch (err) {
      notify({ type: 'error', title: 'Save task', description: (err as Error)?.message || 'Failed to save task' });
    } finally {
      setTaskSaving(false);
    }
  };
  const handleTaskDelete = async (scheduleId: number, taskId: number) => {
    if (!selectedTenantId || !serverId) return;
    try {
      await api.servers.scheduleDeleteTask(selectedTenantId, serverId, scheduleId, taskId);
      if (editSchedule && editSchedule.id === scheduleId) {
        const full = await api.servers.scheduleGet(selectedTenantId, serverId, scheduleId);
        setEditSchedule(full);
      } else {
        await loadSchedules();
      }
      notify({ type: 'success', title: 'Task deleted' });
    } catch (e) {
      notify({ type: 'error', title: 'Delete task', description: (e as Error)?.message || 'Failed to delete task' });
    }
  };

  if (loadingServer) {
    return <PageSkeleton title="Schedules" layout="table" />;
  }

  if (serverError || !server) {
    return (
      <div className="max-w-xl mx-auto text-center space-y-4">
        <p className="text-sm text-neutral-600 dark:text-neutral-300">{serverError || 'Server unavailable'}</p>
        <Button variant="ghost" onClick={() => navigate('/servers')}>
          <ArrowLeftIcon className="h-4 w-4 mr-1" />
          Back to servers
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ServerPageCrumb
        group="server"
        section="Schedules"
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button variant="ghost" size="md" onClick={() => loadSchedules()} disabled={loadingList}>
              <ArrowPathIcon className={cn('h-4 w-4', loadingList && 'animate-spin')} />
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Schedules</h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400">Automate server actions.</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button size="md" className="w-full sm:w-auto" onClick={() => setCreateOpen(true)}>
            <PlusIcon className="h-5 w-5 mr-1.5" />
            New schedule
          </Button>
        </div>
      </div>

      <SchedulesTable
        loadingList={loadingList}
        sortedSchedules={sortedSchedules}
        setCreateOpen={setCreateOpen}
        openEdit={openEdit}
        setDeleteSchedule={setDeleteSchedule}
      />
      {/* Create modal */}
      <CreateScheduleModal
        createOpen={createOpen}
        creating={creating}
        setCreateOpen={setCreateOpen}
        handleCreate={handleCreate}
        newName={newName}
        setNewName={setNewName}
        newCron={newCron}
        setNewCron={setNewCron}
        newActive={newActive}
        setNewActive={setNewActive}
      />

      {/* Edit schedule modal */}
      <EditScheduleModal
        editSchedule={editSchedule}
        savingEdit={savingEdit}
        setEditSchedule={setEditSchedule}
        handleEditSave={handleEditSave}
        updateEditCronField={updateEditCronField}
        openTaskCreate={openTaskCreate}
        openTaskEdit={openTaskEdit}
        handleTaskDelete={handleTaskDelete}
      />

      {/* Delete schedule */}
      <DeleteScheduleModal
        deleteSchedule={deleteSchedule}
        deleting={deleting}
        setDeleteSchedule={setDeleteSchedule}
        handleDelete={handleDelete}
      />

      {/* Task modal */}
      <TaskModal
        taskEdit={taskEdit}
        taskSaving={taskSaving}
        closeTaskModal={closeTaskModal}
        handleTaskSave={handleTaskSave}
        taskAction={taskAction}
        handleTaskActionSelect={handleTaskActionSelect}
        taskPayload={taskPayload}
        setTaskPayload={setTaskPayload}
        taskOffset={taskOffset}
        setTaskOffset={setTaskOffset}
      />
    </div>
  );
}

export default SchedulesPage;
