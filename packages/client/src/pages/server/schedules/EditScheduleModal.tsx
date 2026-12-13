import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { cronFieldError } from '@/utils/formValidation';
import { Badge } from '@/components/ui/Badge';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { PlusIcon } from '@heroicons/react/24/outline';
import type { CronFieldKey, ScheduleItem, ScheduleTask } from './types';
import { CRON_FIELD_META, cronToString, formatDate, powerLabel } from './helpers';
type EditScheduleModalProps = {
  editSchedule: ScheduleItem | null;
  savingEdit: boolean;
  setEditSchedule: React.Dispatch<React.SetStateAction<ScheduleItem | null>>;
  handleEditSave: (e: React.FormEvent) => void;
  updateEditCronField: (key: CronFieldKey, value: string) => void;
  openTaskCreate: (scheduleId: number) => void;
  openTaskEdit: (scheduleId: number, t: ScheduleTask) => void;
  handleTaskDelete: (scheduleId: number, taskId: number) => void;
};
export function EditScheduleModal({
  editSchedule,
  savingEdit,
  setEditSchedule,
  handleEditSave,
  updateEditCronField,
  openTaskCreate,
  openTaskEdit,
  handleTaskDelete,
}: EditScheduleModalProps) {
  return (
    <Modal
      open={!!editSchedule}
      onClose={() => (savingEdit ? null : setEditSchedule(null))}
      title="Manage schedule"
      subtitle="Review the cron expression and adjust tasks for this automation"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => (savingEdit ? null : setEditSchedule(null))}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" isLoading={savingEdit}>
            Save changes
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={handleEditSave} />}
    >
      {editSchedule ? (
        <div className="space-y-5">
          <div className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="edit-schedule-name">Schedule name</Label>
              <Input
                id="edit-schedule-name"
                required
                maxLength={191}
                value={editSchedule.name}
                onChange={(e) =>
                  setEditSchedule({
                    ...editSchedule,
                    name: e.target.value,
                  })
                }
              />
            </div>

            <div className="space-y-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Label className="mb-0">Cron pattern</Label>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Update any field to change when the schedule will run.
                  </p>
                </div>
                <code className="rounded-md bg-white/70 px-2 py-1 text-[11px] font-mono text-neutral-700 shadow-xs dark:bg-neutral-800/70 dark:text-neutral-200">
                  {cronToString(editSchedule.cron)}
                </code>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CRON_FIELD_META.map((field) => (
                  <div key={field.key} className="space-y-1">
                    <Label className="mb-0" htmlFor={`edit-cron-${field.key}`}>
                      {field.label}
                    </Label>
                    <Input
                      id={`edit-cron-${field.key}`}
                      value={editSchedule.cron[field.key]}
                      onChange={(e) => updateEditCronField(field.key, e.target.value)}
                      placeholder={field.placeholder}
                      validate={(value) => cronFieldError(value, field.key)}
                      required
                    />
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-500">{field.hint}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Label className="mb-0">Enabled</Label>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Pause the schedule to stop future runs without deleting it.
                </p>
              </div>
              <Checkbox
                checked={!!editSchedule.isActive}
                onChange={(v) =>
                  setEditSchedule({
                    ...editSchedule,
                    isActive: !!v,
                  })
                }
                aria-label="Toggle schedule active"
              />
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Tasks</h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Tasks run in ascending order of their time offset.
                </p>
              </div>
              <Button
                size="md"
                onClick={() => openTaskCreate(editSchedule.id)}
                leftIcon={<PlusIcon className="h-4 w-4" />}
                type="button"
              >
                Add task
              </Button>
            </div>
            {editSchedule.tasks.length === 0 ? (
              <div className="rounded-lg border border-dashed border-neutral-300 bg-neutral-50/80 px-4 py-6 text-center text-sm text-neutral-500 dark:border-neutral-700 dark:bg-neutral-900/40 dark:text-neutral-400">
                No tasks yet — add one to define what should happen when the schedule runs.
              </div>
            ) : (
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 divide-y divide-neutral-200 dark:divide-neutral-800 bg-white dark:bg-neutral-900/40">
                {editSchedule.tasks
                  .slice()
                  .toSorted((a, b) => a.sequenceId - b.sequenceId)
                  .map((t) => (
                    <div
                      key={t.id}
                      className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>#{t.sequenceId}</Badge>
                          <span className="text-xs font-semibold tracking-tight text-neutral-500 dark:text-neutral-400">
                            {t.action === 'power' ? 'Power' : 'Command'}
                          </span>
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">Offset {t.timeOffset}s</span>
                        </div>
                        <div className="rounded-md bg-neutral-100/80 px-3 py-2 text-[12px] text-neutral-700 shadow-xs dark:bg-neutral-900/60 dark:text-neutral-200">
                          {t.action === 'power' ? powerLabel(t.payload) : t.payload}
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-500">
                          Created {formatDate(t.createdAt)} · Updated {formatDate(t.updatedAt)}
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openTaskEdit(editSchedule.id, t)}
                          type="button"
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => handleTaskDelete(editSchedule.id, t.id)}
                          type="button"
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
