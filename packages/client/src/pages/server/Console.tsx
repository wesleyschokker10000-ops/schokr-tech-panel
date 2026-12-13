import { PageSkeleton } from '@/components/ui/Skeleton';
import { Card, CardHeader, CardTitle } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import Spinner from '@/components/ui/Spinner';
import { Modal, ModalFooter } from '@/components/ui/Modal';
import { useConsolePage } from './console/useConsolePage';
import { ConsoleHeader } from './console/ConsoleHeader';
import { TerminalEmptyState } from './console/TerminalEmptyState';
import { ResourceCards } from './console/ResourceCards';
import { useProduct } from '@/providers/AppProvider';
export function ConsolePage() {
  const { branding } = useProduct();
  const {
    selectedTenantId,
    navigate,
    api,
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
    connPhase,
    showEulaModal,
    setShowEulaModal,
    acceptingEula,
    setAcceptingEula,
    terminalRef,
    commandInputRef,
    retryConnection,
    fetchNodeStats,
    sendPowerAction,
    handleCommandSubmit,
    handleKeyDown,
    formatBytes,
    bytesToGiB,
    formatToTwo,
    renderStatusDot,
    getPowerButton,
  } = useConsolePage();
  if (!selectedTenantId) {
    return (
      <Card className="relative">
        <CardHeader>
          <CardTitle>Select a team</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  if (loading) {
    return <PageSkeleton title="Console" layout="console" />;
  }
  if (error) {
    return (
      <Card className="relative overflow-hidden">
        <CardHeader>
          <CardTitle className="text-red-600">{error}</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  if (!server) {
    return (
      <Card className="relative overflow-hidden">
        <CardHeader>
          <CardTitle>Server not found</CardTitle>
        </CardHeader>
      </Card>
    );
  }
  return (
    <div className="relative">
      {/* EULA Modal */}
      <Modal
        open={showEulaModal}
        onClose={() => setShowEulaModal(false)}
        title="End User License Agreement"
        subtitle="Minecraft requires accepting the EULA to run the server."
        zIndex={96}
        footer={
          <ModalFooter>
            <Button variant="ghost" onClick={() => setShowEulaModal(false)} data-dialog-cancel="true">
              Cancel
            </Button>
            <Button
              isLoading={acceptingEula}
              onClick={async () => {
                if (!selectedTenantId || !server?.id) return;
                setAcceptingEula(true);
                try {
                  await api.servers.writeFile(selectedTenantId, server.id, 'eula.txt', 'eula=true\n');
                  setShowEulaModal(false);
                  notify({
                    type: 'success',
                    description: 'EULA accepted. You can start the server now.',
                  });
                } catch (e) {
                  notify({
                    type: 'error',
                    description: (e as Error)?.message || 'Failed to write eula.txt',
                  });
                } finally {
                  setAcceptingEula(false);
                }
              }}
            >
              I Agree
            </Button>
          </ModalFooter>
        }
      >
        <div className="text-sm text-neutral-700 dark:text-neutral-300 space-y-4">
          <p>
            You need to agree to the EULA in order to run the server. See{' '}
            <a
              href="https://aka.ms/MinecraftEULA"
              target="_blank"
              rel="noreferrer"
              className="underline hover:opacity-80"
            >
              Minecraft EULA
            </a>
            .
          </p>
        </div>
      </Modal>
      {/* Connection Failed Modal */}
      <Modal
        open={connectionFailed}
        onClose={() => {}}
        title="Your server is unavailable right now."
        subtitle="We couldn't connect to the node running your server."
        zIndex={95}
        footer={
          <ModalFooter>
            <Button variant="ghost" onClick={() => navigate('/servers')}>
              Back to servers
            </Button>
            <Button onClick={retryConnection}>Retry connection</Button>
          </ModalFooter>
        }
      >
        <div className="text-sm text-neutral-700 dark:text-neutral-300">
          <p>
            {branding.legal?.statusUrl ? (
              <>
                You can check the{' '}
                <a
                  href={branding.legal.statusUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="underline hover:opacity-80"
                >
                  status page
                </a>
                , or try again in a moment.
              </>
            ) : (
              'Please try again in a moment.'
            )}
          </p>
        </div>
      </Modal>

      {/* Connecting overlay (smooth) */}
      {connPhase === 'connecting' && !connectionFailed && (
        <div
          className={`
						absolute inset-0 px-6 py-4 pointer-events-none z-30
						transition-all duration-150 ease-out
						opacity-100
					`}
          aria-hidden
        >
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="relative pointer-events-auto">
              <div className="rounded-lg bg-white/85 dark:bg-neutral-900/70 px-6 py-4 shadow-xl">
                <div className="flex items-center justify-center gap-2">
                  <Spinner size="sm" />
                  <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    Connecting to server
                  </span>
                </div>
                <div className="mt-2 text-xs text-neutral-600 dark:text-neutral-300 text-center">
                  Sometimes this can take a while if {branding.name} is under high load. Please give us a moment.
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div
        className={`space-y-6 ${connectionFailed || connPhase === 'connecting' ? 'blur-sm' : ''} transition-all duration-150`}
      >
        {/* Header */}
        <ConsoleHeader
          renderStatusDot={renderStatusDot}
          serverStatus={serverStatus}
          server={server}
          ipDisplay={ipDisplay}
          nodeInfo={nodeInfo}
          nodeStats={nodeStats}
          loadingNodeStats={loadingNodeStats}
          fetchNodeStats={fetchNodeStats}
          getPowerButton={getPowerButton}
        />

        {/* Main Content: Console + Resources Layout */}
        <div className="flex flex-col lg:flex-row gap-4">
          {/* Console Section - 60% on large screens */}
          <div className="relative flex-1 lg:w-[60%]">
            {/* Terminal */}
            <div className="relative z-0 h-[65vh] lg:h-[50vh] rounded-none sm:rounded-t-xl overflow-hidden border-0 sm:border-t sm:border-l sm:border-r border-neutral-800">
              <div
                ref={terminalRef}
                className="w-full h-full bg-neutral-900"
                style={{
                  fontFamily:
                    '"IBM Plex Mono", "SF Mono", Monaco, "Cascadia Code", "Roboto Mono", Consolas, "Courier New", monospace',
                  overflowY: 'auto',
                  padding: '10px 10px 18px 10px',
                  fontSize: '14px',
                  color: '#e5e7eb',
                }}
              />

              {/* Empty State */}
              {!hasLogs && connected && (
                <TerminalEmptyState serverStatus={serverStatus} sendPowerAction={sendPowerAction} />
              )}
            </div>
            {/* Command Input */}
            <div className="mt-0 relative z-10">
              <form
                onSubmit={handleCommandSubmit}
                className="flex items-center relative gap-2 px-2 py-2 bg-neutral-900 border border-neutral-800 rounded-b-xl"
              >
                <span className="px-1.5 font-mono text-neutral-400 select-none">$</span>
                <input
                  ref={commandInputRef}
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={connected ? 'enter command' : 'Not connected to server'}
                  disabled={!connected || commandSending}
                  className="relative z-20 flex-1 bg-transparent text-neutral-100 placeholder-neutral-500 outline-none focus:outline-none"
                  style={{
                    fontSize: '14px',
                    fontWeight: 500,
                    fontFamily: 'IBM Plex Mono',
                  }}
                  autoComplete="off"
                  autoCapitalize="none"
                  enterKeyHint="send"
                  aria-label="Server command"
                  maxLength={8192}
                  autoCorrect="off"
                  spellCheck={false}
                />
              </form>
            </div>
          </div>

          {/* Resources Section - 40% on large screens, 2x2 grid */}
          <ResourceCards
            stats={stats}
            resources={resources}
            formatBytes={formatBytes}
            bytesToGiB={bytesToGiB}
            formatToTwo={formatToTwo}
          />
        </div>
      </div>
    </div>
  );
}
