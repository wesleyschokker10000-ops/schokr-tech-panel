import { extractAttributeUrl } from './mappers';
import type { PteroHttp } from './http';
import type { PteroClient, PteroFileAttributes, PteroListResponse, PteroSignedUrlResponse } from './types';

function normaliseRootPath(path: string) {
  if (!path || path === '/') return '/';
  const cleaned = path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '');
  const withLeading = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLeading === '' ? '/' : withLeading;
}

function toRelativePath(path: string) {
  if (!path) return '';
  return path
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\/+/, '');
}

// The panel expects archive paths relative to root. Browser file rows use
// server-absolute paths; strip the root once, rather than joining it twice.
function relativeToRoot(root: string, file: string) {
  const base = toRelativePath(normaliseRootPath(root));
  const relative = toRelativePath(file);
  return base && relative.startsWith(`${base}/`) ? relative.slice(base.length + 1) : relative;
}

export function createFileOps(
  http: PteroHttp,
): Pick<
  PteroClient,
  | 'listServerFiles'
  | 'getServerFileContents'
  | 'createServerDirectory'
  | 'writeServerFile'
  | 'deleteServerFiles'
  | 'renameServerPath'
  | 'duplicateServerPath'
  | 'compressServerPaths'
  | 'decompressServerPath'
  | 'getFileDownloadUrl'
  | 'getFileUploadUrl'
> {
  const { clientGet, clientGetText, clientPost, clientPut, clientPostRaw } = http;

  return {
    async listServerFiles(serverIdentifier: string, directory: string) {
      const dir = directory || '/';
      const query = encodeURIComponent(dir);
      const json = await clientGet<PteroListResponse<PteroFileAttributes>>(
        `/servers/${serverIdentifier}/files/list?directory=${query}`,
      );
      const data = Array.isArray(json?.data) ? json.data : [];
      return data.map((item) => {
        const attrs: Partial<PteroFileAttributes> = item?.attributes ?? {};
        return {
          name: String(attrs.name ?? ''),
          mode: String(attrs.mode ?? ''),
          size: Number(attrs.size ?? 0),
          isFile: Boolean(attrs.is_file),
          isSymlink: Boolean(attrs.is_symlink),
          mime: attrs.mime ? String(attrs.mime) : null,
          modifiedAt: attrs.modified_at ? String(attrs.modified_at) : null,
        };
      });
    },
    async getServerFileContents(serverIdentifier: string, filePath: string) {
      const pathParam = encodeURIComponent(filePath);
      return clientGetText(`/servers/${serverIdentifier}/files/contents?file=${pathParam}`);
    },
    async createServerDirectory(serverIdentifier: string, root: string, name: string) {
      const payload = {
        root: normaliseRootPath(root),
        name,
      };
      await clientPost(`/servers/${serverIdentifier}/files/create-folder`, payload);
    },
    async writeServerFile(serverIdentifier: string, filePath: string, contents: string) {
      const pathParam = encodeURIComponent(toRelativePath(filePath));
      await clientPostRaw(`/servers/${serverIdentifier}/files/write?file=${pathParam}`, contents ?? '');
    },
    async deleteServerFiles(serverIdentifier: string, paths: string[]) {
      const relativePaths = paths.map((p) => toRelativePath(p)).filter(Boolean);
      if (!relativePaths.length) return;
      const payload = {
        root: '/',
        files: relativePaths,
      };
      await clientPost(`/servers/${serverIdentifier}/files/delete`, payload);
    },
    async renameServerPath(serverIdentifier: string, fromPath: string, toPath: string) {
      const payload = {
        root: '/',
        files: [
          {
            from: toRelativePath(fromPath),
            to: toRelativePath(toPath),
          },
        ],
      };
      await clientPut(`/servers/${serverIdentifier}/files/rename`, payload);
    },
    async duplicateServerPath(serverIdentifier: string, location: string) {
      await clientPost(`/servers/${serverIdentifier}/files/copy`, { location });
    },
    async compressServerPaths(serverIdentifier: string, root: string, files: string[]) {
      await clientPost(`/servers/${serverIdentifier}/files/compress`, {
        root: normaliseRootPath(root),
        files: files.map((f) => relativeToRoot(root, f)),
      });
    },
    async decompressServerPath(serverIdentifier: string, root: string, file: string) {
      await clientPost(`/servers/${serverIdentifier}/files/decompress`, {
        root: normaliseRootPath(root),
        file: relativeToRoot(root, file),
      });
    },
    async getFileDownloadUrl(serverIdentifier: string, filePath: string) {
      const pathParam = encodeURIComponent(filePath);
      const json = await clientGet<PteroSignedUrlResponse>(
        `/servers/${serverIdentifier}/files/download?file=${pathParam}`,
      );
      return extractAttributeUrl(json, 'file download');
    },
    async getFileUploadUrl(serverIdentifier: string, directory: string) {
      const dir = encodeURIComponent(normaliseRootPath(directory));
      const json = await clientGet<PteroSignedUrlResponse>(
        `/servers/${serverIdentifier}/files/upload?directory=${dir}`,
      );
      return extractAttributeUrl(json, 'file upload');
    },
  };
}
