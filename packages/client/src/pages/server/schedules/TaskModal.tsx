import { ValidatedForm, ValidatedInput as Input, ValidatedTextarea as Textarea } from '@/components/ui/ValidatedInput';
import { taskOffsetError } from '@/utils/formValidation';
import React from 'react';
import { Button } from '@/components/ui/Button';
import { Label } from '@/components/ui/Label';
import { Select } from '@/components/ui/Select';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import type { ScheduleTask } from './types';
import { POWER_SIGNAL_OPTIONS, TASK_ACTION_OPTIONS } from './helpers';
type TaskModalProps = {
  taskEdit: {
    mode: 'create' | 'edit';
    scheduleId: number;
    task?: ScheduleTask;
  } | null;
  taskSaving: boolean;
  closeTaskModal: () => void;
  handleTaskSave: (e: React.FormEvent) => void;
  taskAction: 'command' | 'power';
  handleTaskActionSelect: (value: string) => void;
  taskPayload: string;
  setTaskPayload: React.Dispatch<React.SetStateAction<string>>;
  taskOffset: string;
  setTaskOffset: React.Dispatch<React.SetStateAction<string>>;
};
export function TaskModal({
  taskEdit,
  taskSaving,
  closeTaskModal,
  handleTaskSave,
  taskAction,
  handleTaskActionSelect,
  taskPayload,
  setTaskPayload,
  taskOffset,
  setTaskOffset,
}: TaskModalProps) {
  return (
    <Modal
      open={!!taskEdit}
      onClose={() => (taskSaving ? null : closeTaskModal())}
      title={taskEdit?.mode === 'edit' ? 'Edit task' : 'Add task'}
      subtitle="Configure the action that should run when this schedule executes"
      footer={
        <ModalFooter>
          <Button
            type="button"
            variant="ghost"
            size="md"
            onClick={() => (taskSaving ? null : closeTaskModal())}
            data-dialog-cancel="true"
          >
            Cancel
          </Button>
          <Button type="submit" size="md" isLoading={taskSaving}>
            Save task
          </Button>
        </ModalFooter>
      }
      form={<ValidatedForm onSubmit={handleTaskSave} />}
    >
      {taskEdit ? (
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Action type</Label>
            <Select value={taskAction} onChange={handleTaskActionSelect} options={TASK_ACTION_OPTIONS} />
          </div>

          {taskAction === 'power' ? (
            <div className="space-y-2">
              <Label>Power signal</Label>
              <Select value={taskPayload} onChange={setTaskPayload} options={POWER_SIGNAL_OPTIONS} />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">Send a power instruction to the server.</p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="task-command">Command to run</Label>
              <Textarea
                id="task-command"
                value={taskPayload}
                onChange={(e) => setTaskPayload(e.target.value)}
                placeholder="say Server restarting in 60 seconds"
                rows={3}
                required
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                The command will execute inside the server console.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="task-offset">Delay before running</Label>
            <Input
              id="task-offset"
              required
              validate={taskOffsetError}
              value={taskOffset}
              onChange={(e) => setTaskOffset(e.target.value)}
              placeholder="0"
              inputMode="numeric"
            />
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Time to wait after the previous task, in seconds.
            </p>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
