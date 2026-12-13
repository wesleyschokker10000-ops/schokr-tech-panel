import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { useTenants } from '@/providers/TenantProvider';
import { useDataCache } from '@/providers/DataCacheProvider';
import { useParams, useNavigate } from 'react-router-dom';
import { useAlert } from '@/components/ui/Alert';
import { useSSE } from '@/hooks/useSSE';
import type { SSEUpdate } from '@/hooks/useSSE';
import { useServersApi } from '@/api/servers';
import type { ServerSummary } from '@/api/client';
import { stripAnsi } from './consoleFormatting';
import { ConsoleTerminal } from './ansiTerminal';
import type { ServerStats, ServerResources, NodeStats, ConsoleSSEData } from './types';
import { isMinecraftEgg, normalizeConsoleCommand } from '@heliactyl/types/console';
import { PowerButtons } from './PowerButtons';
import { ApiRequestError } from '@/api/transport';

export function useConsolePage() {
  const { serverId } = useParams<{ serverId: string }>();
  const { token } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const serversApi = useServersApi();
  const { notify } = useAlert();
  const { selectedTenantId } = useTenants();
  const { cache } = useDataCache();
  const cachedServers = selectedTenantId ? cache.servers[selectedTenantId] : undefined;
  const cachedDetails = selectedTenantId && serverId ? cache.serverDetails[selectedTenantId]?.[serverId] : undefined;
  const navigate = useNavigate();

  const [server, setServer] = useState<ServerSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [serverStatus, setServerStatus] = useState<string>('unknown');
  const [stats, setStats] = useState<ServerStats | null>(null);
  const [resources, setResources] = useState<ServerResources | null>(null);
  const [ipDisplay, setIpDisplay] = useState<string | null>(null);
  const [nodeInfo, setNodeInfo] = useState<{ name: string; fqdn: string } | null>(null);
  const [nodeStats, setNodeStats] = useState<NodeStats | null>(null);
  const [loadingNodeStats, setLoadingNodeStats] = useState(false);
  const commandInFlight = useRef(false);
  const powerInFlight = useRef(false);
  const commandIntent = useRef<{ fingerprint: string; key: string } | null>(null);
  const powerIntent = useRef<{ fingerprint: string; key: string } | null>(null);
  const [commandSending, setCommandSending] = useState(false);
  const [command, setCommand] = useState('');
  const [commandHistory, setCommandHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [hasLogs, setHasLogs] = useState(false);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const [connPhase, setConnPhase] = useState<'idle' | 'connecting' | 'connected' | 'failed'>('connecting');
  const [showEulaModal, setShowEulaModal] = useState(false);
  const [acceptingEula, setAcceptingEula] = useState(false);
  const eulaShownRef = useRef(false);

  const terminalRef = useRef<HTMLDivElement>(null);
  const terminalInstanceRef = useRef<ConsoleTerminal | null>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);
  const pendingTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined);
  const failedShowTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);
  const failedMinHoldTimerRef = useRef<NodeJS.Timeout | undefined>(undefined);
  const [pendingAction, setPendingAction] = useState<null | 'start' | 'restart' | 'stop' | 'kill'>(null);
  const lastPlainLineRef = useRef<string | null>(null);
  const lastPlainLineAtRef = useRef<number>(0);

  const showFailedModalDebounced = useCallback(() => {
    // Avoid rapid flicker: delay showing failed modal slightly
    if (failedShowTimerRef.current) clearTimeout(failedShowTimerRef.current);
    failedShowTimerRef.current = setTimeout(() => {
      setConnPhase('failed');
      setConnectionFailed(true);
      // Hold failed modal visible at least 500ms before allowing hide
      if (failedMinHoldTimerRef.current) clearTimeout(failedMinHoldTimerRef.current);
      failedMinHoldTimerRef.current = setTimeout(() => {
        // noop timer to mark min hold elapsed
      }, 500);
    }, 450);
  }, []);

  const clearFailedTimers = useCallback(() => {
    if (failedShowTimerRef.current) clearTimeout(failedShowTimerRef.current);
    if (failedMinHoldTimerRef.current) clearTimeout(failedMinHoldTimerRef.current);
    failedShowTimerRef.current = undefined;
    failedMinHoldTimerRef.current = undefined;
  }, []);

  const addConsoleOutput = useCallback((text: string) => {
    if (!terminalInstanceRef.current) return;
    const now = Date.now();
    const lines = String(text ?? '').split(/\r?\n/);
    const out: string[] = [];
    for (const line of lines) {
      // Preserve truly empty lines without affecting dedupe state
      if (line.length === 0) {
        out.push(line);
        continue;
      }
      const plain = stripAnsi(line).trim();
      const isDup = plain && lastPlainLineRef.current === plain && now - (lastPlainLineAtRef.current || 0) <= 1000;
      if (!isDup) {
        out.push(line);
        lastPlainLineRef.current = plain;
        lastPlainLineAtRef.current = now;
      }
    }
    if (out.length > 0) {
      setHasLogs(true);
      terminalInstanceRef.current.write(out.join('\n') + '\n');
    }
  }, []);

  const loadServer = useCallback(async () => {
    if (!selectedTenantId || !serverId) return;

    try {
      setLoading(true);
      setError(null);

      // Use cached servers list
      const foundServer = (cachedServers || []).find((s) => s.id === serverId);

      if (!foundServer) {
        setError('Server not found');
        return;
      }

      setServer(foundServer);
      setResources({
        memory: foundServer.memoryMb,
        swap: -1,
        disk: foundServer.diskMb,
        io: 500,
        cpu: foundServer.cpuPercent,
      });
      setLoading(false);

      // Address and node stats are supplementary; the console can connect
      // as soon as the server summary is known.
      const applyDetails = (details: typeof cachedDetails) => {
        if (!details) return;
        const ip =
          details.ip ||
          (details.network?.primary ? `${details.network.primary.host}:${details.network.primary.port}` : null);
        setIpDisplay(ip);
        const nodeName = details.node?.name;
        setNodeInfo(nodeName ? { name: nodeName, fqdn: details.node?.fqdn || '' } : null);
      };

      if (cachedDetails) {
        applyDetails(cachedDetails);
      } else {
        try {
          const details = await api.servers.details(selectedTenantId, foundServer.id);
          applyDetails(details);
        } catch {}
      }
    } catch (e) {
      setError((e as Error)?.message || 'Failed to load server');
    } finally {
      setLoading(false);
    }
  }, [selectedTenantId, serverId, cachedServers, cachedDetails, api]);

  // Fetch node stats from the stats endpoint
  const fetchNodeStats = useCallback(
    async (fqdn: string) => {
      if (!fqdn || nodeStats || loadingNodeStats) {
        return;
      }

      setLoadingNodeStats(true);

      try {
        // Construct the stats URL: https://{fqdn}:8080/api/stats
        const statsUrl = `https://${fqdn}:8080/api/stats`;
        const response = await fetch(statsUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
          },
        });

        if (response.ok) {
          const fetchedStats = (await response.json()) as NodeStats;
          setNodeStats(fetchedStats);
        } else {
          console.error(`Failed to fetch node stats:`, response.status);
        }
      } catch (err) {
        console.error(`Error fetching node stats:`, err);
      } finally {
        setLoadingNodeStats(false);
      }
    },
    [nodeStats, loadingNodeStats],
  );

  useEffect(() => {
    setConnected(false);
    setConnPhase('connecting');
    setConnectionFailed(false);
    clearFailedTimers();
  }, [selectedTenantId, server?.id, clearFailedTimers]);

  React.useLayoutEffect(() => {
    const container = terminalRef.current;
    if (!container) return;
    const terminal = new ConsoleTerminal(container);
    terminalInstanceRef.current = terminal;
    return () => {
      terminal.dispose();
      terminalInstanceRef.current = null;
    };
  }, [server?.id]);

  const handleConsoleUpdate = useCallback(
    (type: string, data: ConsoleSSEData) => {
      // Only process updates for this server
      if (data.serverId && data.serverId !== server?.id) return;

      switch (type) {
        case 'console_connection':
          setConnected(data.state === 'connected');
          setConnPhase(data.state || 'connecting');
          if (data.state === 'connected') {
            clearFailedTimers();
            setConnectionFailed(false);
          }
          if (data.state === 'failed') showFailedModalDebounced();
          break;
        case 'console_output':
          if (typeof data.line === 'string') {
            addConsoleOutput(data.line);
            try {
              // Strip ANSI sequences and check for EULA notice
              const plain = stripAnsi(data.line);
              if (!eulaShownRef.current && plain.toLowerCase().includes('you need to agree to the eula')) {
                eulaShownRef.current = true;
                setShowEulaModal(true);
              }
            } catch {}
          }
          break;
        case 'server_stats':
          if (data.stats) {
            try {
              const s: ServerStats = typeof data.stats === 'string' ? JSON.parse(data.stats) : data.stats;
              setStats(s);
              if (s && typeof s.state === 'string') {
                setServerStatus(s.state);
                if (s.state === 'running') {
                  setPendingAction(null);
                }
                if (s.state === 'offline') {
                  setPendingAction(null);
                }
              }
            } catch {}
          }
          break;
        case 'server_status':
          if (typeof data.status === 'string') {
            setServerStatus(data.status);
            if (data.status === 'running') {
              setPendingAction(null);
            }
            if (data.status === 'offline') {
              setPendingAction(null);
            }
          }
          break;
        case 'install_started':
          // Events may arrive late. Only the panel's current lifecycle flags can lock pages.
          window.dispatchEvent(
            new CustomEvent('server-lifecycle-change', {
              detail: { path: `api/tenants/${selectedTenantId}/servers/${server?.id}/lifecycle` },
            }),
          );
          try {
            addConsoleOutput('\x1b[90m[client]\x1b[0m Server installation started...');
          } catch {}
          break;
        case 'install_output':
          if (typeof data.output === 'string') addConsoleOutput(data.output);
          break;
        case 'install_completed':
          window.dispatchEvent(
            new CustomEvent('server-lifecycle-change', {
              detail: { path: `api/tenants/${selectedTenantId}/servers/${server?.id}/lifecycle` },
            }),
          );
          try {
            addConsoleOutput('\x1b[32m[client]\x1b[0m Installation completed.');
          } catch {}
          break;
        default:
          break;
      }
    },
    [server?.id, selectedTenantId, addConsoleOutput, clearFailedTimers, showFailedModalDebounced],
  );

  const handleSSEUpdate = useCallback(
    (update: SSEUpdate) => {
      if (update.tenantId !== selectedTenantId) return;
      handleConsoleUpdate(update.type, update.data || {});
    },
    [handleConsoleUpdate, selectedTenantId],
  );

  const handleStreamError = useCallback(() => {
    setConnected(false);
    setConnPhase('connecting');
    showFailedModalDebounced();
  }, [showFailedModalDebounced]);
  const { reconnect } = useSSE({
    tenantIds: selectedTenantId ? [selectedTenantId] : [],
    serverIds: server?.id ? [server.id] : [],
    onUpdate: handleSSEUpdate,
    onError: handleStreamError,
  });
  const retryConnection = useCallback(() => {
    setConnected(false);
    setConnectionFailed(false);
    setConnPhase('connecting');
    clearFailedTimers();
    reconnect();
  }, [clearFailedTimers, reconnect]);

  const sendCommand = useCallback(
    async (cmd: string) => {
      if (!connected || !cmd.trim() || !selectedTenantId || !server?.id) return;
      if (commandInFlight.current) return;
      commandInFlight.current = true;
      setCommandSending(true);
      const egg = cache.eggs.find((item) => item.eggId === server.eggId);
      const minecraft = isMinecraftEgg(egg?.name || '');
      const trimmedCmd = normalizeConsoleCommand(cmd, minecraft);
      const fingerprint = JSON.stringify([selectedTenantId, server.id, trimmedCmd]);
      if (commandIntent.current?.fingerprint !== fingerprint)
        commandIntent.current = { fingerprint, key: crypto.randomUUID() };
      try {
        await serversApi.sendServerCommand(server.id, selectedTenantId, trimmedCmd, commandIntent.current.key);
        commandIntent.current = null;
        setCommandHistory((prev) => {
          const newHistory = [trimmedCmd, ...prev.filter((c) => c !== trimmedCmd)];
          return newHistory.slice(0, 50);
        });
        setHistoryIndex(-1);
        terminalInstanceRef.current?.addEcho(trimmedCmd);
        setCommand('');
        setCommandSending(false);
      } catch (e) {
        if (e instanceof ApiRequestError && e.status < 500 && e.status !== 409) commandIntent.current = null;
        setCommand((current) => current || cmd);
        notify({ type: 'error', description: (e as Error)?.message || 'Failed to send command' });
        setCommandSending(false);
      } finally {
        commandInFlight.current = false;
      }
    },
    [connected, selectedTenantId, server, serversApi, cache.eggs, notify],
  );

  const sendPowerAction = useCallback(
    async (action: 'start' | 'restart' | 'stop' | 'kill') => {
      if (!selectedTenantId || !server?.id) return;
      if (powerInFlight.current) return;
      powerInFlight.current = true;
      const fingerprint = JSON.stringify([selectedTenantId, server.id, action]);
      if (powerIntent.current?.fingerprint !== fingerprint)
        powerIntent.current = { fingerprint, key: crypto.randomUUID() };
      // Show loading state on the pressed action
      setPendingAction(action);
      if (pendingTimeoutRef.current) {
        clearTimeout(pendingTimeoutRef.current);
      }
      pendingTimeoutRef.current = setTimeout(() => setPendingAction(null), 8000);
      try {
        await serversApi.sendServerPower(server.id, selectedTenantId, action, powerIntent.current.key);
        powerIntent.current = null;
      } catch (e) {
        if (e instanceof ApiRequestError && e.status < 500 && e.status !== 409) powerIntent.current = null;
        notify({ type: 'error', description: (e as Error)?.message || 'Failed to send power signal' });
        setPendingAction(null);
      } finally {
        powerInFlight.current = false;
      }
    },
    [selectedTenantId, server?.id, serversApi, notify],
  );

  const handleCommandSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      void sendCommand(command);
    },
    [command, sendCommand],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && (e.repeat || e.nativeEvent.isComposing)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (historyIndex < commandHistory.length - 1) {
          const newIndex = historyIndex + 1;
          setHistoryIndex(newIndex);
          setCommand(commandHistory[newIndex]);
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (historyIndex > 0) {
          const newIndex = historyIndex - 1;
          setHistoryIndex(newIndex);
          setCommand(commandHistory[newIndex]);
        } else if (historyIndex === 0) {
          setHistoryIndex(-1);
          setCommand('');
        }
      }
    },
    [historyIndex, commandHistory],
  );

  const formatBytes = useCallback((bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KiB', 'MiB', 'GiB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }, []);

  const bytesToGiB = useCallback((bytes: number) => (bytes > 0 ? bytes / (1024 * 1024 * 1024) : 0), []);
  const formatToTwo = useCallback((n: number) => (Math.round(n * 100) / 100).toFixed(2), []);

  const renderStatusDot = useCallback((statusRaw: string) => {
    const status = (statusRaw || 'unknown').toLowerCase();
    let color = 'bg-gray-400';
    switch (status) {
      case 'running':
        color = 'bg-emerald-500';
        break;
      case 'starting':
      case 'stopping':
        color = 'bg-yellow-500';
        break;
      case 'offline':
      case 'unknown':
      default:
        color = 'bg-gray-400';
    }
    return (
      <span className="relative inline-flex h-3 w-3 items-center justify-center">
        <span className={`absolute h-3 w-3 rounded-full ${color} opacity-35`} />
        <span className={`relative h-1.5 w-1.5 rounded-full ${color}`} />
      </span>
    );
  }, []);

  const getPowerButton = useCallback(() => {
    return (
      <PowerButtons
        connected={connected}
        serverStatus={serverStatus}
        sendPowerAction={sendPowerAction}
        pendingAction={pendingAction}
      />
    );
  }, [connected, serverStatus, sendPowerAction, pendingAction]);

  useEffect(() => {
    void loadServer();
  }, [loadServer]);

  useEffect(() => {
    return () => {
      clearFailedTimers();
      if (pendingTimeoutRef.current) clearTimeout(pendingTimeoutRef.current);
    };
  }, [clearFailedTimers]);

  return {
    selectedTenantId,
    navigate,
    api,
    serversApi,
    notify,
    server,
    loading,
    error,
    connected,
    serverStatus,
    stats,
    resources,
    ipDisplay,
    nodeInfo,
    nodeStats,
    loadingNodeStats,
    command,
    setCommand,
    commandSending,
    hasLogs,
    connectionFailed,
    setConnectionFailed,
    connPhase,
    setConnPhase,
    showEulaModal,
    setShowEulaModal,
    acceptingEula,
    setAcceptingEula,
    terminalRef,
    commandInputRef,
    setConnected,
    retryConnection,
    clearFailedTimers,
    fetchNodeStats,
    sendPowerAction,
    handleCommandSubmit,
    handleKeyDown,
    formatBytes,
    bytesToGiB,
    formatToTwo,
    renderStatusDot,
    getPowerButton,
  };
}
