import { describe, expect, it, mock } from 'bun:test';
import { createNodeOps } from '../lib/ptero/nodes';
import type { PteroHttp } from '../lib/ptero/http';

describe('node connection', () => {
  it('caches a validated TLS endpoint and keeps the token separate from the URL', async () => {
    const appGet = mock(async (path: string) =>
      path.endsWith('/configuration')
        ? { token: 'private-token' }
        : { attributes: { scheme: 'https', fqdn: 'node.example', daemon_listen: 8080 } },
    );
    const ops = createNodeOps({ appGet } as unknown as PteroHttp);
    expect(await ops.getNodeConnection(7)).toEqual({ baseUrl: 'https://node.example:8080', token: 'private-token' });
    expect(await ops.getNodeConnection(7)).toEqual({ baseUrl: 'https://node.example:8080', token: 'private-token' });
    expect(appGet).toHaveBeenCalledTimes(2);
  });

  it('rejects an unencrypted node endpoint', async () => {
    const appGet = mock(async (path: string) =>
      path.endsWith('/configuration')
        ? { token: 'private-token' }
        : { attributes: { scheme: 'http', fqdn: 'node.example', daemon_listen: 8080 } },
    );
    const ops = createNodeOps({ appGet } as unknown as PteroHttp);
    expect(ops.getNodeConnection(8)).rejects.toThrow('Invalid node connection details');
  });
});

describe('transfer cancellation', () => {
  it('requests cancellation through the authenticated panel extension', async () => {
    const appPost = mock(async () => ({ status: 'cancelling' }));
    const ops = createNodeOps({ appPost } as unknown as PteroHttp);
    await ops.cancelServerTransfer(42);
    expect(appPost).toHaveBeenCalledWith('/servers/42/altare-transfer/cancel', {});
  });
  it('does not report a successful cancellation when the node rejects it', async () => {
    const appPost = mock(async () => {
      throw new Error('Node unavailable');
    });
    const ops = createNodeOps({ appPost } as unknown as PteroHttp);
    await expect(ops.cancelServerTransfer(42)).rejects.toThrow('Node unavailable');
  });
});
