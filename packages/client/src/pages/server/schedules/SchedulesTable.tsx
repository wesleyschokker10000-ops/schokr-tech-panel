import { Badge, StatusBadge } from '@/components/ui/Badge';
import { LoadingList } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { Button } from '@/components/ui/Button';
import { PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import type { ScheduleItem } from './types';
import { cronToString, formatDate, powerLabel } from './helpers';

type SchedulesTableProps = {
  loadingList: boolean;
  sortedSchedules: ScheduleItem[];
  setCreateOpen: (open: boolean) => void;
  openEdit: (s: ScheduleItem) => void;
  setDeleteSchedule: (s: ScheduleItem) => void;
};

export function SchedulesTable({
  loadingList,
  sortedSchedules,
  setCreateOpen,
  openEdit,
  setDeleteSchedule,
}: SchedulesTableProps) {
  return (
    <div className="relative isolate overflow-hidden rounded-lg border border-neutral-200 bg-neutral-100 p-0.5 dark:border-neutral-800 dark:bg-neutral-900/40">
      <div className="overflow-hidden">
        <table className="min-w-full w-full table-fixed border-separate border-spacing-0">
          <colgroup>
            <col style={{ width: '28%' }} />
            <col style={{ width: '26%' }} />
            <col style={{ width: '22%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '10%' }} />
          </colgroup>
          <thead className="bg-neutral-100 dark:bg-transparent">
            <tr>
              <th className="pl-4 pr-6 py-2 text-left text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                Schedule
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                Next run
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                Last run
              </th>
              <th className="pl-3 pr-6 py-2 text-left text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                Tasks
              </th>
              <th className="pr-4 py-2 text-right text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                Actions
              </th>
            </tr>
          </thead>
        </table>
      </div>
      <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
        {loadingList && !sortedSchedules.length ? (
          <LoadingList label="Loading schedules…" />
        ) : sortedSchedules.length === 0 ? (
          <EmptyState embedded title="No schedules yet" icon={<PlusIcon className="h-4 w-4" />}>
            <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<PlusIcon className="h-4 w-4" />}>
              Create your first schedule
            </Button>
          </EmptyState>
        ) : (
          <table className="min-w-full w-full table-fixed border-separate border-spacing-0">
            <colgroup>
              <col style={{ width: '28%' }} />
              <col style={{ width: '26%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '10%' }} />
            </colgroup>
            <tbody className="bg-white dark:bg-neutral-900/50 divide-y divide-neutral-200 dark:divide-neutral-800">
              {sortedSchedules.map((s) => {
                const tasks = Array.isArray(s.tasks) ? s.tasks : [];
                const taskCount = tasks.length;
                const maxOffset = tasks.reduce((acc, task) => Math.max(acc, task.timeOffset ?? 0), 0);
                const taskPreview = tasks
                  .slice()
                  .toSorted((a, b) => a.sequenceId - b.sequenceId)
                  .slice(0, 3);
                const remaining = Math.max(0, taskCount - taskPreview.length);
                return (
                  <tr
                    key={s.id}
                    className="relative hover:bg-neutral-50 dark:hover:bg-neutral-800/40 transition-colors"
                  >
                    <td className="pl-4 pr-6 py-4 align-top">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{s.name}</span>
                          <StatusBadge status={s.isActive ? 'active' : 'inactive'} />
                          {s.isProcessing ? <Badge tone="warning">Processing</Badge> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
                          <span className="text-[11px] font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                            Cron
                          </span>
                          <code className="rounded-md bg-neutral-100/80 px-2 py-1 font-mono text-[11px] text-neutral-700 dark:bg-neutral-800/80 dark:text-neutral-200">
                            {cronToString(s.cron)}
                          </code>
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">
                          Updated {formatDate(s.updatedAt)}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-4 align-top">
                      <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {formatDate(s.nextRunAt)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Next run</div>
                    </td>
                    <td className="px-3 py-4 align-top">
                      <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {formatDate(s.lastRunAt)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Last run</div>
                    </td>
                    <td className="px-3 py-4 align-top">
                      <div className="space-y-1">
                        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                          {taskCount} {taskCount === 1 ? 'task' : 'tasks'}
                        </div>
                        {taskCount > 0 ? (
                          <div className="flex flex-wrap items-center gap-2">
                            {taskPreview.map((task) => (
                              <Badge key={task.id}>
                                <span className="font-semibold text-neutral-500 dark:text-neutral-400">
                                  #{task.sequenceId}
                                </span>
                                {task.action === 'power' ? powerLabel(task.payload) : task.payload}
                              </Badge>
                            ))}
                            {remaining > 0 ? <Badge>+{remaining} more</Badge> : null}
                          </div>
                        ) : (
                          <div className="text-xs text-neutral-500 dark:text-neutral-500">No tasks yet</div>
                        )}
                        <div className="text-xs text-neutral-500 dark:text-neutral-400">Max offset {maxOffset}s</div>
                      </div>
                    </td>
                    <td className="pr-4 py-4 align-top">
                      <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:justify-end">
                        <Button size="sm" variant="secondary" onClick={() => openEdit(s)}>
                          Manage
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          leftIcon={<TrashIcon className="h-4 w-4" />}
                          onClick={() => setDeleteSchedule(s)}
                        >
                          Delete
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
