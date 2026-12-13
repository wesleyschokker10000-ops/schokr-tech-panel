import {
  DocumentTextIcon,
  DocumentIcon,
  CodeBracketIcon,
  ArchiveBoxIcon,
  PhotoIcon,
  GlobeAltIcon,
  SwatchIcon,
  Cog6ToothIcon,
} from '@heroicons/react/24/outline';
import type { FileEntry } from './types';

export const MAX_EDITOR_FILE_BYTES = 2048 * 1024; // 2 MiB
export const PREFETCH_CONCURRENCY = 1;
export const HOVER_PREFETCH_DEBOUNCE_MS = 120;
export const HOVER_PREFETCH_MAX_INFLIGHT = 3;
export const HOVER_PREFETCH_RATE_LIMIT = 6;
export const HOVER_PREFETCH_RATE_WINDOW_MS = 1500;

export function joinPath(base: string, segment: string) {
  if (base === '/' || base === '') return `/${segment}`.replace(/\/{2,}/g, '/');
  return `${base.replace(/\/$/, '')}/${segment}`.replace(/\/{2,}/g, '/');
}

export function normaliseDirectory(path: string) {
  if (!path || path === '.') return '/';
  const cleaned = path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  return cleaned === '' ? '/' : cleaned;
}

export function normaliseFilePath(path: string) {
  if (!path) return '/';
  const cleaned = path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  const withLeading = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLeading === '' ? '/' : withLeading;
}

export function getParentPath(path: string) {
  const normalised = normaliseFilePath(path);
  if (normalised === '/' || normalised === '') return '/';
  const trimmed = normalised.replace(/\/$/, '');
  const idx = trimmed.lastIndexOf('/');
  if (idx <= 0) return '/';
  return trimmed.slice(0, idx) || '/';
}

export function getNameFromPath(path: string) {
  const normalised = normaliseFilePath(path);
  if (normalised === '/') return '/';
  const trimmed = normalised.replace(/\/$/, '');
  const idx = trimmed.lastIndexOf('/');
  return idx === -1 ? trimmed : trimmed.slice(idx + 1);
}

export function getExtension(name: string) {
  const idx = name.lastIndexOf('.');
  if (idx === -1) return '';
  return name.slice(idx + 1).toLowerCase();
}

/** Heroicons outline icon component type (every icon shares this signature). */
export type FileIconComponent = typeof DocumentIcon;

export function getFileCategory(entry: FileEntry): { icon: FileIconComponent; color: string; category: string } {
  const ext = getExtension(entry.name);
  // Category by extension
  const isCode = new Set([
    'ts',
    'tsx',
    'js',
    'jsx',
    'py',
    'go',
    'rs',
    'java',
    'kt',
    'cs',
    'cpp',
    'cc',
    'c',
    'h',
    'php',
    'sql',
    'sh',
    'bash',
  ]);
  const isConfig = new Set(['yml', 'yaml', 'toml', 'ini', 'env', 'xml']);
  const isJson = ext === 'json';
  const isMd = new Set(['md', 'mdx']);
  const isHtml = ext === 'html';
  const isCss = new Set(['css', 'scss', 'sass', 'less']).has(ext);
  const isImage = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']).has(ext);
  const isArchive = new Set(['zip', 'tar', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar']).has(ext);
  const isLog = ext === 'log';

  if (isCode.has(ext)) return { icon: CodeBracketIcon, color: 'text-blue-500', category: 'code' };
  if (isConfig.has(ext)) return { icon: Cog6ToothIcon, color: 'text-amber-500', category: 'config' };
  if (isJson) return { icon: DocumentTextIcon, color: 'text-emerald-600', category: 'json' };
  if (isMd.has(ext)) return { icon: DocumentTextIcon, color: 'text-violet-600', category: 'markdown' };
  if (isHtml) return { icon: GlobeAltIcon, color: 'text-red-500', category: 'html' };
  if (isCss) return { icon: SwatchIcon, color: 'text-white', category: 'styles' };
  if (isImage) return { icon: PhotoIcon, color: 'text-pink-500', category: 'image' };
  if (isArchive) return { icon: ArchiveBoxIcon, color: 'text-orange-500', category: 'archive' };
  if (isLog) return { icon: DocumentTextIcon, color: 'text-neutral-500', category: 'log' };
  return { icon: DocumentIcon, color: 'text-neutral-500', category: 'file' };
}

export function formatBytes(bytes: number) {
  if (Number.isNaN(bytes)) return '—';
  const thresh = 1024;
  if (Math.abs(bytes) < thresh) {
    return `${bytes} B`;
  }
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let u = -1;
  let value = bytes;
  do {
    value /= thresh;
    ++u;
  } while (Math.abs(value) >= thresh && u < units.length - 1);
  return `${value.toFixed(1)} ${units[u]}`;
}

function splitName(name: string): { base: string; ext: string } {
  const idx = name.lastIndexOf('.');
  if (idx <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, idx), ext: name.slice(idx) };
}

export function withCopySuffix(original: string, attempt: number): string {
  // attempt 1 => original
  // attempt 2 => "<base> copy<ext>"
  // attempt 3+ => "<base> copy N<ext>"
  if (attempt <= 1) return original;
  const { base, ext } = splitName(original);
  if (attempt === 2) return `${base} copy${ext}`;
  return `${base} copy ${attempt - 1}${ext}`;
}

export function getDuplicateSiblingPath(originalPath: string): string {
  const parent = getParentPath(originalPath);
  const originalName = getNameFromPath(originalPath);
  // Server duplicate naming: "<originalName> copy" (keeps extension in name if present)
  const dupName = `${originalName} copy`;
  return normaliseFilePath(joinPath(parent, dupName));
}
