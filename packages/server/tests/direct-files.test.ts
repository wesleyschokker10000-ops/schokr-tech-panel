import { afterEach, describe, expect, it, mock } from 'bun:test';
import { listServerFilesOptimized } from '../lib/ptero/direct-files';
import type { PteroClient } from '../lib/ptero/types';

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function panel(serverId: number) {
  return {
    getServerDetails: mock(async () => ({ raw: { attributes: { uuid: `server-${serverId}`, node: 7 } } })),
    getNodeConnection: mock(async () => ({ baseUrl: 'https://node.example:8080', token: 'private-token' })),
    listServerFiles: mock(async () => [{ name: 'fallback', isFile: true }] as any),
  };
}

describe('direct file listing', () => {
  it('maps Wings results without using the panel file endpoint', async () => {
    const ptero = panel(91001);
    const fetchMock = mock(
      async (_input: RequestInfo | URL) =>
        new Response(
          JSON.stringify([
            {
              name: 'world',
              mode: 'drwxr-xr-x',
              size: 0,
              file: false,
              symlink: false,
              mime: 'inode/directory',
              modified: '2026-10-19T00:00:00Z',
            },
          ]),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const files = await listServerFilesOptimized(
      ptero as unknown as PteroClient,
      { pteroServerId: 91001, pteroIdentifier: 'short' },
      '/',
    );
    expect(files).toEqual([
      {
        name: 'world',
        mode: 'drwxr-xr-x',
        size: 0,
        isFile: false,
        isSymlink: false,
        mime: 'inode/directory',
        modifiedAt: '2026-10-19T00:00:00Z',
      },
    ]);
    expect(ptero.listServerFiles).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://node.example:8080/api/servers/server-91001/files/list-directory?directory=%2F',
    );
  });

  it('falls back to the panel and pauses direct attempts after a node failure', async () => {
    const ptero = panel(91002);
    const fetchMock = mock(async (_input: RequestInfo | URL) => new Response('unavailable', { status: 503 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const server = { pteroServerId: 91002, pteroIdentifier: 'short' };

    expect((await listServerFilesOptimized(ptero as unknown as PteroClient, server, '/'))[0]?.name).toBe('fallback');
    expect((await listServerFilesOptimized(ptero as unknown as PteroClient, server, '/'))[0]?.name).toBe('fallback');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ptero.listServerFiles).toHaveBeenCalledTimes(2);
  });
});
