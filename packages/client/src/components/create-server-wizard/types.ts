import type { TenantResources } from '@/api/types';
import { SelectOption } from '@/components/ui/Select';

export interface CreateServerWizardProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    eggId: string;
    location: string;
    memoryMb: string;
    diskMb: string;
    cpuPercent: string;
  }) => Promise<void>;
  eggs: Array<{ eggId: number; name: string; dockerImage: string }>;
  locations: Array<{ slug: string; name: string; plusOnly?: boolean }>;
  locationOptions: SelectOption[];
  initialData?: {
    name: string;
    eggId: string;
    location: string;
    memoryMb: string;
    diskMb: string;
    cpuPercent: string;
  };
  resources: TenantResources | null;
  onRefreshResources: () => Promise<TenantResources>;
  isSubmitting?: boolean;
}

export interface WizardFormData {
  name: string;
  eggId: string;
  location: string;
  memoryMb: string;
  diskMb: string;
  cpuPercent: string;
}

export interface WizardNode {
  id: number;
  name: string;
  locationId: number;
  fqdn: string;
}

/**
 * Wings node stats payload fetched directly from `https://{fqdn}:8080/api/stats`.
 * External JSON — every field is optional and read defensively.
 */
export interface NodeStatsResource {
  used?: number;
  total?: number;
}

export interface NodeStatsCpu {
  model?: string;
  threads?: number;
  /** Either a 0-1 fraction or a percentage, depending on the Wings version. */
  used?: number;
}

export interface NodeStats {
  stats?: {
    cpu?: NodeStatsCpu;
    memory?: NodeStatsResource;
    disk?: NodeStatsResource;
  };
  os?: string;
  architecture?: string;
  version?: string;
  servers?: { running?: number; total?: number };
}

export const STAGES = [
  { id: 1, title: 'Name & Software', description: 'Choose your server name and software type' },
  { id: 2, title: 'Location', description: 'Select where your server will be hosted' },
  { id: 3, title: 'Resources', description: 'Configure memory, disk, and CPU' },
  { id: 4, title: 'Review', description: 'Review and create your server' },
] as const;
