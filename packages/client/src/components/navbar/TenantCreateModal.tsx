import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { fieldError } from '@/utils/formValidation';
import { Badge } from '@/components/ui/Badge';
import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { cn } from '@/utils/cn';
import { useAlert } from '@/components/ui/Alert';
import Button from '@/components/ui/Button';
import { ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import Label from '@/components/ui/Label';
import { SideSheet } from '@/components/ui/SideSheet';
import { XMarkIcon, ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';

const TEAM_STAGES = [
  { id: 1, title: 'Team name' },
  { id: 2, title: 'Invite people' },
  { id: 3, title: 'Review' },
];

export function TenantCreateModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { token } = useAuth();
  const getTokenFn = React.useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const { refreshTenants } = useTenants();
  const { notify } = useAlert();

  const [currentStage, setCurrentStage] = React.useState(1);
  const [name, setName] = React.useState('');
  const [invitees, setInvitees] = React.useState<string[]>([]);
  const [emailInput, setEmailInput] = React.useState('');
  const [emailError, setEmailError] = React.useState('');
  const [isLoading, setIsLoading] = React.useState(false);
  const emailInputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setCurrentStage(1);
    setName('');
    setInvitees([]);
    setEmailInput('');
    setEmailError('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const isValidEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  const addEmail = (raw: string) => {
    const email = raw.trim().replace(/,+$/, '').toLowerCase();
    if (!email) return;
    if (!isValidEmail(email) || email.length > 254) {
      setEmailError('Invalid email address');
      return;
    }
    if (invitees.includes(email)) {
      setEmailError('Already added');
      return;
    }
    setInvitees((prev) => [...prev, email]);
    setEmailInput('');
    setEmailError('');
  };

  const handleEmailKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addEmail(emailInput);
    } else if (e.key === 'Backspace' && emailInput === '' && invitees.length > 0) {
      setInvitees((prev) => prev.slice(0, -1));
    }
  };

  const canProceed = currentStage === 1 ? !fieldError(name, { required: true, maxLength: 64 }) : !emailError;

  const handleNext = () => {
    if (currentStage === 2 && emailInput.trim()) {
      if (!isValidEmail(emailInput.trim()) || emailInput.trim().length > 254) {
        setEmailError('Invalid email address');
        return;
      }
      addEmail(emailInput);
    }
    if (currentStage < 3) setCurrentStage((s) => s + 1);
  };

  const handleCreate = async () => {
    if (fieldError(name, { required: true, maxLength: 64 })) return;
    setIsLoading(true);
    try {
      const team = await api.tenants.create({ name: name.trim() });
      await Promise.allSettled(invitees.map((email) => api.tenants.addMemberByEmail(team.id, email)));
      await refreshTenants();
      notify({ type: 'success', title: 'Team created', description: name.trim() });
      onClose();
    } catch (e) {
      notify({ type: 'error', title: 'Failed to create team', description: (e as Error)?.message || '' });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <SideSheet
      open={open}
      onClose={onClose}
      closeDisabled={isLoading}
      hideClose
      title="Create team"
      footer={
        <div className="flex items-center justify-between">
          <Button
            type="button"
            variant="ghost"
            onClick={currentStage === 1 ? onClose : () => setCurrentStage((s) => s - 1)}
            disabled={isLoading}
            leftIcon={<ChevronLeftIcon className="w-4 h-4" />}
          >
            {currentStage === 1 ? 'Cancel' : 'Back'}
          </Button>

          {currentStage < 3 ? (
            <Button
              type="button"
              onClick={handleNext}
              disabled={!canProceed}
              rightIcon={<ChevronRightIcon className="w-4 h-4" />}
            >
              Next
            </Button>
          ) : (
            <Button type="button" onClick={handleCreate} isLoading={isLoading} disabled={isLoading}>
              Create team
            </Button>
          )}
        </div>
      }
    >
      <div className="w-full px-4 pb-4 pt-6">
        {/* Progress steps */}
        <div className="mb-8">
          <div className="flex items-start gap-0">
            {TEAM_STAGES.map((stage) => {
              const isActive = currentStage === stage.id;
              const isCompleted = currentStage > stage.id;
              return (
                <div key={stage.id} className="flex-1 flex flex-col">
                  <div
                    className={cn(
                      'h-1 mb-3 transition-colors',
                      isActive || isCompleted ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-300 dark:bg-neutral-700',
                    )}
                  />
                  <div className="space-y-1">
                    <div
                      className={cn(
                        'text-xs font-medium transition-colors',
                        isActive || isCompleted
                          ? 'text-neutral-900 dark:text-white'
                          : 'text-neutral-400 dark:text-neutral-500',
                      )}
                    >
                      Step {stage.id}
                    </div>
                    <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{stage.title}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Stage 1: Name */}
        {currentStage === 1 && (
          <div className="space-y-6">
            <div>
              <Label htmlFor="wizard-team-name">Team name</Label>
              <Input
                id="wizard-team-name"
                required
                maxLength={64}
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canProceed) handleNext();
                }}
                placeholder="My team"
                className="mt-2"
                autoFocus
              />
              <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">You can create up to 2 teams.</p>
            </div>
          </div>
        )}

        {/* Stage 2: Invite */}
        {currentStage === 2 && (
          <div className="space-y-4">
            <div>
              <Label>Invite people</Label>
              <p className="mt-1 mb-2 text-xs text-neutral-500 dark:text-neutral-400">
                Type an email and press Enter or comma to add. This step is optional.
              </p>
              {/* Tag input — styled to match <Input> */}
              <div
                className={cn(
                  'flex flex-wrap gap-1.5 w-full rounded-lg border px-3 py-2 cursor-text shadow-xs transition',
                  'bg-white/90 dark:bg-neutral-800/80',
                  emailError
                    ? 'border-red-500 focus-within:ring-2 focus-within:ring-red-600 focus-within:border-red-600'
                    : 'border-neutral-300 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-500 focus-within:ring-2 focus-within:ring-neutral-900 dark:focus-within:ring-neutral-100 focus-within:ring-offset-2 focus-within:ring-offset-white dark:focus-within:ring-offset-neutral-950 focus-within:border-neutral-400 dark:focus-within:border-neutral-500',
                )}
                onClick={() => emailInputRef.current?.focus()}
              >
                {invitees.map((email) => (
                  <Badge key={email}>
                    {email}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setInvitees((prev) => prev.filter((x) => x !== email));
                      }}
                      className="ml-0.5 rounded-sm p-0.5 text-neutral-600 transition-colors hover:bg-neutral-200 hover:text-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-600 dark:hover:text-white"
                    >
                      <XMarkIcon className="w-2.5 h-2.5" />
                    </button>
                  </Badge>
                ))}
                <input
                  ref={emailInputRef}
                  aria-label="Invite people"
                  aria-invalid={!!emailError}
                  aria-describedby={emailError ? 'team-invite-error' : undefined}
                  type="text"
                  value={emailInput}
                  onChange={(e) => {
                    setEmailInput(e.target.value);
                    setEmailError('');
                  }}
                  onKeyDown={handleEmailKeyDown}
                  onBlur={() => {
                    if (emailInput.trim()) addEmail(emailInput);
                  }}
                  placeholder={invitees.length === 0 ? 'teammate@example.com' : ''}
                  className="min-w-[180px] flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-400 dark:text-neutral-100 dark:placeholder:text-neutral-500"
                  autoFocus
                />
              </div>
              {emailError && (
                <p id="team-invite-error" role="status" className="mt-1.5 text-xs text-red-500 dark:text-red-400">
                  {emailError}
                </p>
              )}
              {invitees.length > 0 && !emailError && (
                <p className="mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {invitees.length} {invitees.length === 1 ? 'person' : 'people'} will be invited after the team is
                  created.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Stage 3: Review */}
        {currentStage === 3 && (
          <div className="space-y-6">
            <div className="rounded-lg bg-neutral-50 dark:bg-neutral-900/50 p-8 space-y-5">
              <div>
                <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-1">Team name</div>
                <div className="text-base font-semibold text-neutral-900 dark:text-neutral-100">{name}</div>
              </div>
              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800">
                <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400 mb-2">
                  {invitees.length === 0
                    ? 'No invites'
                    : `Inviting ${invitees.length} ${invitees.length === 1 ? 'person' : 'people'}`}
                </div>
                {invitees.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {invitees.map((email) => (
                      <Badge key={email}>{email}</Badge>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-neutral-500 dark:text-neutral-400">
                    You can invite people later from team settings.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {currentStage === 2 && <HiddenPumpkin id="raven" className="ml-auto mt-2 flex" />}
    </SideSheet>
  );
}
