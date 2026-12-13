import type { AddonSoftware } from './addons';
export type MinecraftEdition = 'java' | 'bedrock' | 'proxy';
export interface SoftwareChoice {
  key: string;
  label: string;
  description: string;
  edition: MinecraftEdition;
  eggId: number;
}
export interface SoftwareOverview {
  minecraft: boolean;
  current: (SoftwareChoice & { gameVersion: string | null; build: string | null }) | null;
  choices: SoftwareChoice[];
  addons: AddonSoftware | null;
  fingerprint: string;
}
export interface SoftwareBuild {
  id: string;
  label: string;
  recommended: boolean;
}
export interface SoftwareSelection {
  key: string;
  gameVersion: string;
  build: string;
  fingerprint: string;
}
