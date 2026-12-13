import type { useApi } from '@/api/client';
import type { AlertOptions } from '@/components/ui/Alert';

export interface FileEntry {
  name: string;
  mode: string;
  size: number;
  isFile: boolean;
  isSymlink: boolean;
  mime: string | null;
  modifiedAt: string | null;
}

export type SearchItem = { fullPath: string; name: string; isFile: boolean; depth: number };

export type Api = ReturnType<typeof useApi>;

export type NotifyFn = (options: AlertOptions) => void;

export type LoadFilesFn = (
  targetDirectory: string,
  opts?: { silent?: boolean; showIndexing?: boolean },
) => Promise<void>;
