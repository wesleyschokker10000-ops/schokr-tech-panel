import { Button } from '@/components/ui/Button';
import { ArrowPathIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { PlayIcon, StopIcon } from '@heroicons/react/24/solid';

export function PowerButtons({
  connected,
  serverStatus,
  sendPowerAction,
  pendingAction,
}: {
  connected: boolean;
  serverStatus: string;
  sendPowerAction: (action: 'start' | 'restart' | 'stop' | 'kill') => Promise<void>;
  pendingAction: null | 'start' | 'restart' | 'stop' | 'kill';
}) {
  const isOffline = serverStatus === 'offline';
  const isStarting = serverStatus === 'starting';
  const isStopping = serverStatus === 'stopping';

  const canStart = connected && isOffline;
  const canRestart = connected && !isOffline;
  const showKill = isStarting || isStopping;
  const canStopOrKill = connected && !isOffline;

  return (
    <div className="flex items-center gap-2">
      <Button
        variant="primary"
        size="md"
        onClick={() => sendPowerAction('start')}
        disabled={!canStart}
        leftIcon={<PlayIcon className="w-4 h-4 mr-2" />}
        isLoading={pendingAction === 'start'}
      >
        Start
      </Button>
      <Button
        variant="secondary"
        size="md"
        onClick={() => sendPowerAction('restart')}
        disabled={!canRestart}
        leftIcon={<ArrowPathIcon className="w-4 h-4 mr-2" />}
        isLoading={pendingAction === 'restart'}
      >
        Restart
      </Button>
      {showKill ? (
        <Button
          variant="secondary"
          size="md"
          onClick={() => sendPowerAction('kill')}
          disabled={!canStopOrKill}
          leftIcon={<XMarkIcon className="w-4 h-4 mr-2" />}
          isLoading={pendingAction === 'kill'}
        >
          Kill
        </Button>
      ) : (
        <Button
          variant="secondary"
          size="md"
          onClick={() => sendPowerAction('stop')}
          disabled={!canStopOrKill}
          leftIcon={<StopIcon className="w-4 h-4 mr-2" />}
          isLoading={pendingAction === 'stop'}
        >
          Stop
        </Button>
      )}
    </div>
  );
}
