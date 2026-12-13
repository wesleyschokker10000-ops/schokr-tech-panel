import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { LoadingCards } from '@/components/ui/Skeleton';
import React from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useTenants } from '@/providers/TenantProvider';
import { useApi } from '@/api/client';
import { useAlert } from '@/components/ui/Alert';
import { Card } from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { nonNegativeIntegerError } from '@/utils/formValidation';
import { formatCredits } from '@/utils/format';
import { BoltIcon, CpuChipIcon, ServerStackIcon, Squares2X2Icon } from '@heroicons/react/24/outline';
import { ServerPageCrumb } from '@/pages/server/ServerPageCrumb';
export const StorePage: React.FC = () => {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const getToken = React.useCallback(() => token, [token]);
  const api = useApi(getToken);
  const { notify } = useAlert();
  const [loading, setLoading] = React.useState(true);
  const [submitting, setSubmitting] = React.useState(false);
  const [confirmPurchase, setConfirmPurchase] = React.useState(false);
  const [prices, setPrices] = React.useState<{
    memoryMb: number;
    diskMb: number;
    cpuPercent: number;
    serverSlot: number;
  } | null>(null);
  const [memoryMbInput, setMemoryMb] = React.useState('0');
  const memoryMb = nonNegativeIntegerError(memoryMbInput) ? 0 : Number(memoryMbInput);
  const [diskMbInput, setDiskMb] = React.useState('0');
  const diskMb = nonNegativeIntegerError(diskMbInput) ? 0 : Number(diskMbInput);
  const [cpuPercentInput, setCpuPercent] = React.useState('0');
  const cpuPercent = nonNegativeIntegerError(cpuPercentInput) ? 0 : Number(cpuPercentInput);
  const [serverSlotsInput, setServerSlots] = React.useState('0');
  const serverSlots = nonNegativeIntegerError(serverSlotsInput, 1000) ? 0 : Number(serverSlotsInput);
  const load = React.useCallback(async () => {
    if (!selectedTenantId) return;
    setLoading(true);
    try {
      const pr = await api.store.prices(selectedTenantId);
      setPrices(pr.prices);
    } catch (e) {
      notify({
        type: 'error',
        title: 'Failed to load store',
        description: (e as Error)?.message || 'Please try again',
      });
    } finally {
      setLoading(false);
    }
  }, [api, selectedTenantId, notify]);
  React.useEffect(() => {
    void load();
  }, [load]);
  const totalCostCents = React.useMemo(() => {
    if (!prices) return 0;
    const a = memoryMb > 0 ? memoryMb * prices.memoryMb : 0;
    const b = diskMb > 0 ? diskMb * prices.diskMb : 0;
    const c = cpuPercent > 0 ? cpuPercent * prices.cpuPercent : 0;
    const d = serverSlots > 0 ? serverSlots * prices.serverSlot : 0;
    return Math.round(a + b + c + d);
  }, [prices, memoryMb, diskMb, cpuPercent, serverSlots]);
  const canSubmit =
    !nonNegativeIntegerError(serverSlotsInput, 1000) &&
    totalCostCents > 0 &&
    Number.isSafeInteger(totalCostCents) &&
    [memoryMbInput, diskMbInput, cpuPercentInput, serverSlotsInput].every((value) => !nonNegativeIntegerError(value));
  const handlePurchase = async () => {
    if (!selectedTenantId || !prices) return;
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const body: {
        memoryMb?: number;
        diskMb?: number;
        cpuPercent?: number;
        serverSlots?: number;
      } = {};
      if (memoryMb > 0) body.memoryMb = memoryMb;
      if (diskMb > 0) body.diskMb = diskMb;
      if (cpuPercent > 0) body.cpuPercent = cpuPercent;
      if (serverSlots > 0) body.serverSlots = serverSlots;
      await api.store.purchase(selectedTenantId, {
        ...body,
        expectedCostCents: totalCostCents,
      });
      setConfirmPurchase(false);
      setMemoryMb('0');
      setDiskMb('0');
      setCpuPercent('0');
      setServerSlots('0');
      notify({
        type: 'success',
        title: 'Resources purchased',
        description: 'Extras applied to your team.',
      });
    } catch (e) {
      notify({
        type: 'error',
        title: 'Purchase failed',
        description: (e as Error)?.message || 'Please try again',
      });
    } finally {
      setSubmitting(false);
    }
  };
  const unit = (cents: number) => `${formatCredits(cents)} cr`;
  if (!selectedTenantId) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Store</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">Select a team to access the store.</p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <ServerPageCrumb group="Wallet" section="Store" />
      <div className="flex flex-col gap-1 pb-4">
        <h1 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">Store</h1>
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          Buy resources with your credits. Changes apply instantly to your team.
        </p>
      </div>

      {loading ? (
        <LoadingCards label="Loading store…" count={6} />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            <Card className="border-none p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Memory */}
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900/40">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <BoltIcon className="h-5 w-5" />
                      <div>
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Memory</div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400">RAM in MB</div>
                      </div>
                    </div>
                    <div className="text-xs text-neutral-700 dark:text-neutral-300">{unit(prices!.memoryMb)}/MB</div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="w-32 shrink-0">
                      <Input
                        type="text"
                        inputMode="numeric"
                        min={0}
                        step={128}
                        value={memoryMbInput}
                        id="store-memoryMb"
                        aria-label="Memory (MiB)"
                        required
                        validate={nonNegativeIntegerError}
                        onChange={(e) => setMemoryMb(e.target.value)}
                        className="w-full"
                      />
                    </div>
                    <div className="text-xs text-neutral-500">e.g. 1024 = 1GB</div>
                  </div>
                </div>

                {/* Disk */}
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900/40">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Squares2X2Icon className="h-5 w-5" />
                      <div>
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Disk</div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400">Storage in MB</div>
                      </div>
                    </div>
                    <div className="text-xs text-neutral-700 dark:text-neutral-300">{unit(prices!.diskMb)}/MB</div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="w-32 shrink-0">
                      <Input
                        type="text"
                        inputMode="numeric"
                        min={0}
                        step={1024}
                        value={diskMbInput}
                        id="store-diskMb"
                        aria-label="Disk (MiB)"
                        required
                        validate={nonNegativeIntegerError}
                        onChange={(e) => setDiskMb(e.target.value)}
                        className="w-full"
                      />
                    </div>
                    <div className="text-xs text-neutral-500">e.g. 10240 = 10GB</div>
                  </div>
                </div>

                {/* CPU */}
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900/40">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CpuChipIcon className="h-5 w-5" />
                      <div>
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">CPU</div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400">Percent</div>
                      </div>
                    </div>
                    <div className="text-xs text-neutral-700 dark:text-neutral-300">{unit(prices!.cpuPercent)}/%</div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="w-32 shrink-0">
                      <Input
                        type="text"
                        inputMode="numeric"
                        min={0}
                        max={10000}
                        step={10}
                        value={cpuPercentInput}
                        id="store-cpuPercent"
                        aria-label="CPU (%)"
                        required
                        validate={nonNegativeIntegerError}
                        onChange={(e) => setCpuPercent(e.target.value)}
                        className="w-full"
                      />
                    </div>
                    <div className="text-xs text-neutral-500">100 = 1 vCPU</div>
                  </div>
                </div>

                {/* Server slots */}
                <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900/40">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ServerStackIcon className="h-5 w-5" />
                      <div>
                        <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Server slots</div>
                        <div className="text-xs text-neutral-600 dark:text-neutral-400">Additional servers</div>
                      </div>
                    </div>
                    <div className="text-xs text-neutral-700 dark:text-neutral-300">
                      {unit(prices!.serverSlot)}/slot
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <div className="w-32 shrink-0">
                      <Input
                        type="text"
                        inputMode="numeric"
                        min={0}
                        step={1}
                        value={serverSlotsInput}
                        id="store-serverSlots"
                        aria-label="Server slots"
                        required
                        validate={(value) => nonNegativeIntegerError(value, 1000)}
                        onChange={(e) => setServerSlots(e.target.value)}
                        className="w-full"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Summary */}
          <div className="space-y-4">
            <Card className="border-none">
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-neutral-900/40">
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Order summary</div>
                <div className="mt-3 space-y-1 text-sm">
                  <div className="flex justify-between text-neutral-700 dark:text-neutral-300">
                    <span>Subtotal</span>
                    <span>{formatCredits(totalCostCents)} credits</span>
                  </div>
                </div>
                <div className="mt-4">
                  <Button
                    size="md"
                    disabled={!canSubmit || submitting}
                    isLoading={submitting}
                    onClick={() => setConfirmPurchase(true)}
                    className="w-full"
                  >
                    Purchase
                  </Button>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}
      <Modal
        open={confirmPurchase}
        onClose={() => {
          if (!submitting) setConfirmPurchase(false);
        }}
        title="Confirm resource purchase"
        closable={!submitting}
        footer={
          <ModalFooter>
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => setConfirmPurchase(false)}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button disabled={!canSubmit || submitting} isLoading={submitting} onClick={handlePurchase}>
              Confirm purchase
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-5">
          <p className="text-sm text-neutral-500">These resources will be added to your team.</p>
          <ul className="space-y-2 text-sm">
            {[
              [memoryMb, `${memoryMb} MiB RAM`],
              [diskMb, `${diskMb} MiB disk`],
              [cpuPercent, `${cpuPercent}% CPU`],
              [serverSlots, `${serverSlots} server slots`],
            ]
              .filter(([quantity]) => Number(quantity) > 0)
              .map(([, label]) => (
                <li key={String(label)}>{label}</li>
              ))}
          </ul>
          <p className="text-sm font-semibold">Total: {formatCredits(totalCostCents)} credits</p>
        </div>
      </Modal>
      <HiddenPumpkin id="thistle" className="ml-auto mt-2 flex" />
    </div>
  );
};
export default StorePage;
