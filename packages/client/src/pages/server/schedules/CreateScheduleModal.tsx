import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { cronFieldError } from '@/utils/formValidation';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Label } from '@/components/ui/Label';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import type { Cron } from './types';
import { CRON_FIELD_META, cronToString } from './helpers';
type CreateScheduleModalProps = {
  createOpen: boolean;
  creating: boolean;
  setCreateOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleCreate: (e: React.FormEvent) => void;
  newName: string;
  setNewName: React.Dispatch<React.SetStateAction<string>>;
  newCron: Cron;
  setNewCron: React.Dispatch<React.SetStateAction<Cron>>;
  newActive: boolean;
  setNewActive: React.Dispatch<React.SetStateAction<boolean>>;
};
export function CreateScheduleModal({
  createOpen,
  creating,
  setCreateOpen,
  handleCreate,
  newName,
  setNewName,
  newCron,
  setNewCron,
  newActive,
  setNewActive,
}: CreateScheduleModalProps) {
  const ritual = useBonusRitual('bonus-clockwork');
  const targets: Record<string, string> = {
    minute: '13',
    hour: '0',
    dayOfMonth: '31',
    month: '10',
  };
  return (
    <Modal
      open={createOpen}
      onClose={() => (creating ? null : setCreateOpen(false))}
      title="New schedule"
      subtitle="Define when and how this automation should run"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => (creating ? null : setCreateOpen(false))}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" isLoading={creating}>
            Create schedule
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={handleCreate} />}
    >
      <div className="space-y-5">
        <div className="space-y-2">
          <Label htmlFor="schedule-name">Schedule name</Label>
          <Input
            id="schedule-name"
            maxLength={191}
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              if (e.target.value.trim().toLowerCase() === 'witching hour') ritual('name');
            }}
            placeholder="Nightly restart"
            required
          />
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Give the schedule a short, descriptive name so your team recognises it later.
          </p>
        </div>

        <div className="space-y-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Label className="mb-0" htmlFor="cron-minute">
                Cron pattern
              </Label>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Use standard cron syntax. All fields support ranges, step values, and lists.
              </p>
            </div>
            <code className="rounded-md bg-white/70 px-2 py-1 text-[11px] font-mono text-neutral-700 shadow-xs dark:bg-neutral-800/70 dark:text-neutral-200">
              {cronToString(newCron)}
            </code>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CRON_FIELD_META.map((field) => (
              <div key={field.key} className="space-y-1">
                <Label className="mb-0" htmlFor={`cron-${field.key}`}>
                  {field.label}
                </Label>
                <Input
                  id={`cron-${field.key}`}
                  value={newCron[field.key]}
                  onChange={(e) => {
                    setNewCron((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }));
                    if (e.target.value === targets[field.key]) ritual(field.key);
                  }}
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
              Active schedules will run automatically at their next occurrence.
            </p>
          </div>
          <Checkbox
            checked={newActive}
            onChange={(v) => {
              setNewActive(!!v);
              if (
                !v &&
                newName.trim().toLowerCase() === 'witching hour' &&
                newCron.minute === '13' &&
                newCron.hour === '0' &&
                newCron.dayOfMonth === '31' &&
                newCron.month === '10' &&
                newCron.dayOfWeek === '*'
              )
                ritual('silent');
            }}
            ariaLabel="Toggle schedule active"
          />
        </div>

        <HiddenPumpkin id="bonus-clockwork" className="ml-auto mt-2 flex" />
        <HiddenPumpkin id="ghost" className="ml-auto mt-2 flex" />
      </div>
    </Modal>
  );
}
