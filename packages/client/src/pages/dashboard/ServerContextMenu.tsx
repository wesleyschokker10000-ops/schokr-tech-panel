import { createPortal } from 'react-dom';
import { TrashIcon, ArrowRightIcon, PlayIcon, StopIcon, XMarkIcon, ClipboardIcon } from '@heroicons/react/24/outline';
import { cn } from '@/utils/cn';
import { useAlert } from '@/components/ui/Alert';
import type { DashboardServer } from './types';

interface MenuItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}

export function ServerContextMenu({
  menuPosition,
  menuServer,
  serverStatusMap,
  canPowerServers,
  canDeleteServers,
  setOpenMenuId,
  setMenuServer,
  sendPowerAction,
  navigate,
  setServerToDelete,
  setShowDeleteModal,
}: {
  menuPosition: { left: number; top: number };
  menuServer: DashboardServer;
  serverStatusMap: Record<string, string>;
  canPowerServers: boolean;
  canDeleteServers: boolean;
  setOpenMenuId: (id: string | number | null) => void;
  setMenuServer: (server: DashboardServer | null) => void;
  sendPowerAction: (serverId: string, action: 'start' | 'restart' | 'stop' | 'kill') => Promise<void>;
  navigate: (path: string) => void;
  setServerToDelete: (server: DashboardServer) => void;
  setShowDeleteModal: (open: boolean) => void;
}) {
  const { notify } = useAlert();
  const items: MenuItem[] = [];

  if (canPowerServers) {
    const status = (serverStatusMap[menuServer.id] || 'unknown').toString().toLowerCase();
    let label = 'Start';
    let icon: React.ReactNode = <PlayIcon className="w-4 h-4" />;
    let action: 'start' | 'stop' | 'kill' = 'start';
    if (status === 'running') {
      label = 'Stop';
      icon = <StopIcon className="w-4 h-4" />;
      action = 'stop';
    } else if (status === 'starting' || status === 'stopping') {
      label = 'Kill';
      icon = <XMarkIcon className="w-4 h-4" />;
      action = 'kill';
    }
    items.push({
      key: 'power',
      label,
      icon,
      onClick: () => {
        const s = menuServer;
        setOpenMenuId(null);
        setMenuServer(null);
        if (s) void sendPowerAction(s.id, action);
      },
    });
  }

  items.push({
    key: 'goto',
    label: 'Go to server',
    icon: <ArrowRightIcon className="w-4 h-4" />,
    onClick: () => {
      setOpenMenuId(null);
      setMenuServer(null);
      navigate(`/server/${menuServer.id}`);
    },
  });

  items.push({
    key: 'copy-id',
    label: 'Copy ID',
    icon: <ClipboardIcon className="w-4 h-4" />,
    onClick: () => {
      setOpenMenuId(null);
      setMenuServer(null);
      void navigator.clipboard.writeText(menuServer.id);
      notify({ type: 'success', description: 'Server ID copied to clipboard.' });
    },
  });

  if (canDeleteServers) {
    items.push({
      key: 'delete',
      label: 'Delete server',
      icon: <TrashIcon className="w-4 h-4" />,
      danger: true,
      onClick: () => {
        setOpenMenuId(null);
        const s = menuServer;
        setMenuServer(null);
        if (s) {
          setServerToDelete(s);
          setShowDeleteModal(true);
        }
      },
    });
  }

  const dividerBeforeDelete = canDeleteServers;

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[80]"
        onClick={() => {
          setOpenMenuId(null);
          setMenuServer(null);
        }}
      />
      <div
        className="fixed z-[90] w-44 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-1 animate-dropdown-in"
        role="menu"
        style={{ left: menuPosition.left, top: menuPosition.top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative">
          {items.map((item, i) => (
            <div key={item.key}>
              {dividerBeforeDelete && item.danger && i > 0 ? (
                <div className="mx-1 my-1 border-t border-neutral-200 dark:border-neutral-800" />
              ) : null}
              <button
                className={cn(
                  'w-full cursor-pointer inline-flex items-center justify-start gap-2 text-left px-2 py-1.5 rounded-md text-xs outline-none',
                  item.danger
                    ? 'text-red-600 hover:bg-red-50 focus-visible:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/30 dark:focus-visible:bg-red-950/30'
                    : 'text-neutral-700 hover:bg-neutral-100 focus-visible:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 dark:focus-visible:bg-neutral-800',
                )}
                role="menuitem"
                onClick={item.onClick}
              >
                <span
                  className={cn(
                    item.danger ? 'text-red-500 dark:text-red-400' : 'text-neutral-400 dark:text-neutral-500',
                  )}
                >
                  {item.icon}
                </span>
                <span className="text-sm font-medium">{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}
