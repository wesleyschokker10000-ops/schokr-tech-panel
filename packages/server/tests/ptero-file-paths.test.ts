import { describe, expect, test } from 'bun:test';
import { createFileOps } from '../lib/ptero/files';
import type { PteroHttp } from '../lib/ptero/http';

describe('archive paths relative to the selected directory', () => {
  for (const [root, path, expected] of [
    ['/', '/world.zip', 'world.zip'],
    ['/plugins', '/plugins/archive.zip', 'archive.zip'],
    ['/worlds/maps/', '/worlds/maps/archive.zip', 'archive.zip'],
    ['/plugins', 'archive.zip', 'archive.zip'],
    ['/plugins', '/plugins-old/archive.zip', 'plugins-old/archive.zip'],
  ]) {
    test(`${root} + ${path}`, async () => {
      const requests: unknown[] = [];
      const files = createFileOps({
        clientPost: async (_path: string, payload: unknown) => requests.push(payload),
      } as unknown as PteroHttp);
      await files.decompressServerPath('server', root, path);
      await files.compressServerPaths('server', root, [path]);
      expect(requests).toEqual([
        { root: root.replace(/\/$/, '') || '/', file: expected },
        { root: root.replace(/\/$/, '') || '/', files: [expected] },
      ]);
    });
  }
});
