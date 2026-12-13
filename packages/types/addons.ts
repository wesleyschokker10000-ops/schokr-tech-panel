export type AddonKind = 'plugins' | 'mods';
export interface AddonSoftware {
  kind: AddonKind;
  loader: string;
  loaders: string[];
  label: string;
  gameVersion: string | null;
}
export interface AddonProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  icon: string | null;
  author?: string;
  downloads: number;
  categories: string[];
}
export interface AddonVersion {
  id: string;
  projectId: string;
  name: string;
  number: string;
  channel: string;
  published: string;
  gameVersions: string[];
  loaders: string[];
  dependencies: { projectId: string | null; versionId: string | null; type: string }[];
  files: { name: string; url: string; sha512: string; size: number; primary: boolean }[];
}
export interface InstalledAddon {
  filename: string;
  size: number;
  sha512: string | null;
  project: AddonProject | null;
  version: AddonVersion | null;
  error?: string;
}
export interface AddonInventory {
  items: InstalledAddon[];
  complete: boolean;
}
export interface AddonEnvironment {
  software: AddonSoftware | null;
  state: string;
}
export interface AddonPlan {
  versions: AddonVersion[];
  warnings: string[];
}
