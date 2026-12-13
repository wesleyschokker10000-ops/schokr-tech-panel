import { PlusUpgrade } from '@/components/PlusUpgrade';
import { useTenants } from '@/providers/TenantProvider';
import { fieldError } from '@/utils/formValidation';
import { availableResources, validateResources } from '@/utils/resourceValidation';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { SideSheet } from '@/components/ui/SideSheet';
import { CreateServerWizardProps, NodeStats, STAGES } from './create-server-wizard/types';
import { WizardProgress } from './create-server-wizard/WizardProgress';
import { StageNameSoftware } from './create-server-wizard/StageNameSoftware';
import { StageLocation } from './create-server-wizard/StageLocation';
import { StageResources } from './create-server-wizard/StageResources';
import { StageReview } from './create-server-wizard/StageReview';
import { WizardNavigation } from './create-server-wizard/WizardNavigation';

export function CreateServerWizard({
  open,
  onClose,
  onSubmit,
  eggs,
  locations,
  locationOptions,
  initialData,
  resources,
  onRefreshResources,
  isSubmitting = false,
}: CreateServerWizardProps) {
  const { token } = useAuth();
  const { selectedTenantId } = useTenants();
  const [hasPlus, setHasPlus] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  useEffect(() => {
    let active = true;
    setHasPlus(false);
    if (open && selectedTenantId)
      void api.billing
        .entitlements(selectedTenantId)
        .then((p) => {
          if (active) setHasPlus(p.plus);
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, selectedTenantId, api]);
  const [currentStage, setCurrentStage] = useState(1);
  const [formData, setFormData] = useState({
    name: initialData?.name || '',
    eggId: initialData?.eggId || '',
    location: initialData?.location || '',
    memoryMb: initialData?.memoryMb || '',
    diskMb: initialData?.diskMb || '',
    cpuPercent: initialData?.cpuPercent || '',
  });
  const [nodes, setNodes] = useState<Array<{ id: number; name: string; locationId: number; fqdn: string }>>([]);
  const [isLoadingNodes, setIsLoadingNodes] = useState(false);
  const [nodeStats, setNodeStats] = useState<Record<number, NodeStats>>({});
  const [loadingStats, setLoadingStats] = useState<Record<number, boolean>>({});
  const [checkingResources, setCheckingResources] = useState(false);
  const [resourceMessage, setResourceMessage] = useState('');
  const checkingRef = useRef(false);
  const limits = resources ? availableResources(resources) : null;
  const resourceErrors = validateResources(formData, limits);
  const hasResourceErrors = Object.keys(resourceErrors).length > 0;
  const slotsAvailable = Boolean(resources && resources.remaining.serverSlots > 0);
  const fetchingRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (!open) return;
    setCurrentStage(1);
    setResourceMessage('');
    if (initialData) setFormData(initialData);
  }, [open, initialData]);

  useEffect(() => {
    if (open && currentStage === 4 && (hasResourceErrors || !slotsAvailable)) {
      setCurrentStage(3);
      setResourceMessage('Available resources have changed. Review the highlighted values.');
    }
  }, [open, currentStage, hasResourceErrors, slotsAvailable]);

  // Fetch node stats from the stats endpoint
  const fetchNodeStats = useCallback(async (node: { id: number; fqdn: string }) => {
    // Check if already loaded or currently fetching using functional updates
    let shouldFetch = false;

    setNodeStats((prev) => {
      if (prev[node.id]) {
        return prev; // Already loaded
      }
      shouldFetch = true;
      return prev;
    });

    if (!shouldFetch || fetchingRef.current.has(node.id)) {
      return;
    }

    // Mark as fetching
    fetchingRef.current.add(node.id);
    setLoadingStats((prev) => ({ ...prev, [node.id]: true }));

    try {
      // Construct the stats URL: https://{fqdn}:8080/api/stats
      const statsUrl = `https://${node.fqdn}:8080/api/stats`;
      const response = await fetch(statsUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
      });

      if (response.ok) {
        // Boundary cast: external Wings stats endpoint, read defensively.
        const raw = (await response.json()) as {
          cpu?: { model?: string; threads?: number; used?: number };
          memory?: { used?: number; total?: number };
          disk?: { used?: number; total?: number };
          system?: { os?: string };
          daemon?: { servers_running?: number; servers_total?: number };
        };
        const stats: NodeStats = {
          stats: {
            cpu: raw.cpu,
            memory: { used: (raw.memory?.used || 0) * 1048576, total: (raw.memory?.total || 0) * 1048576 },
            disk: { used: (raw.disk?.used || 0) * 1048576, total: (raw.disk?.total || 0) * 1048576 },
          },
          os: raw.system?.os,
          servers: { running: raw.daemon?.servers_running, total: raw.daemon?.servers_total },
        };
        setNodeStats((prev) => {
          if (prev[node.id]) {
            return prev; // Already set (race condition)
          }
          return { ...prev, [node.id]: stats };
        });
      } else {
        console.error(`Failed to fetch stats for node ${node.id}:`, response.status);
      }
    } catch (error) {
      console.error(`Error fetching stats for node ${node.id}:`, error);
    } finally {
      fetchingRef.current.delete(node.id);
      setLoadingStats((prev) => {
        const { [node.id]: _, ...rest } = prev;
        return rest;
      });
    }
  }, []);

  // Fetch nodes when location changes
  useEffect(() => {
    let active = true;
    setNodes([]);
    if (!open || !formData.location) {
      setIsLoadingNodes(false);
      return;
    }
    setIsLoadingNodes(true);
    api.core
      .nodes(formData.location)
      .then((response) => {
        if (active) setNodes(response.items || []);
      })
      .catch((error) => {
        console.error('Failed to fetch nodes:', error);
      })
      .finally(() => {
        if (active) setIsLoadingNodes(false);
      });
    return () => {
      active = false;
    };
  }, [open, formData.location, api]);

  const checkResources = async () => {
    const fresh = await onRefreshResources();
    if (Object.keys(validateResources(formData, availableResources(fresh))).length || fresh.remaining.serverSlots < 1) {
      setResourceMessage(
        fresh.remaining.serverSlots < 1
          ? 'Server limit reached'
          : 'Available resources have changed. Review the highlighted values.',
      );
      setCurrentStage(3);
      return false;
    }
    return true;
  };

  const handleNext = async () => {
    if (currentStage === 2 && locations.find((l) => l.slug === formData.location)?.plusOnly && !hasPlus) {
      setUpgradeOpen(true);
      return;
    }
    if (!canProceed() || checkingRef.current) return;
    if (currentStage !== 3) {
      setCurrentStage((stage) => Math.min(stage + 1, STAGES.length));
      return;
    }
    checkingRef.current = true;
    setCheckingResources(true);
    setResourceMessage('');
    try {
      if (await checkResources()) setCurrentStage(4);
    } catch {
      setResourceMessage('Could not load available resources. Please try again.');
    } finally {
      checkingRef.current = false;
      setCheckingResources(false);
    }
  };

  const handleBack = () => {
    if (currentStage > 1) {
      setCurrentStage(currentStage - 1);
    }
  };

  const handleSubmit = async () => {
    if (!canProceed() || checkingRef.current) return;
    checkingRef.current = true;
    setCheckingResources(true);
    setResourceMessage('');
    try {
      if (await checkResources()) await onSubmit(formData);
    } catch (error) {
      setResourceMessage(error instanceof Error ? error.message : 'Failed to create server');
    } finally {
      checkingRef.current = false;
      setCheckingResources(false);
    }
  };

  const canProceed = () => {
    switch (currentStage) {
      case 1:
        return (
          slotsAvailable && !fieldError(formData.name, { required: true, maxLength: 191 }) && formData.eggId !== ''
        );
      case 2:
        return formData.location !== '';
      case 3:
        return slotsAvailable && !hasResourceErrors;
      case 4:
        return (
          slotsAvailable &&
          !hasResourceErrors &&
          !fieldError(formData.name, { required: true, maxLength: 191 }) &&
          Boolean(formData.eggId && formData.location)
        );
      default:
        return false;
    }
  };

  const selectedEgg = eggs.find((e) => e.eggId.toString() === formData.eggId);
  const selectedLocation = locations.find((l) => l.slug === formData.location);

  return (
    <>
      {upgradeOpen && <PlusUpgrade open={upgradeOpen} onClose={() => setUpgradeOpen(false)} />}
      <SideSheet
        open={open}
        onClose={onClose}
        closeDisabled={isSubmitting || checkingResources}
        hideClose
        title="Create server"
        footer={
          <WizardNavigation
            currentStage={currentStage}
            isSubmitting={isSubmitting}
            isCheckingResources={checkingResources}
            canProceed={canProceed}
            onClose={onClose}
            handleBack={handleBack}
            handleNext={handleNext}
            handleSubmit={handleSubmit}
          />
        }
      >
        <div className="w-full px-4 pb-4 pt-6">
          {/* Progress Steps */}
          <WizardProgress currentStage={currentStage} />

          {(!slotsAvailable || resourceMessage) && (
            <p role="alert" className="mb-5 text-sm text-red-600 dark:text-red-400">
              {!slotsAvailable ? 'Server limit reached' : resourceMessage}
            </p>
          )}
          {/* Form content */}
          <div>
            {/* Stage 1: Name & Software */}
            {currentStage === 1 && <StageNameSoftware formData={formData} setFormData={setFormData} eggs={eggs} />}

            {/* Stage 2: Location */}
            {currentStage === 2 && (
              <StageLocation
                plusLocations={locations.filter((l) => l.plusOnly).map((l) => l.slug)}
                hasPlus={hasPlus}
                onUpgrade={() => setUpgradeOpen(true)}
                formData={formData}
                setFormData={setFormData}
                locationOptions={locationOptions}
                selectedLocation={selectedLocation}
                isLoadingNodes={isLoadingNodes}
                nodes={nodes}
                nodeStats={nodeStats}
                loadingStats={loadingStats}
                fetchNodeStats={fetchNodeStats}
              />
            )}

            {/* Stage 3: Resources */}
            {currentStage === 3 && <StageResources formData={formData} setFormData={setFormData} limits={limits} />}

            {/* Stage 4: Review */}
            {currentStage === 4 && (
              <StageReview formData={formData} selectedEgg={selectedEgg} selectedLocation={selectedLocation} />
            )}
          </div>
        </div>
      </SideSheet>
    </>
  );
}
