import { describe, expect, it, mock } from 'bun:test';
import { createServerOps } from '../lib/ptero/servers';
import type { PteroHttp } from '../lib/ptero/http';

describe('server lifecycle metadata', () => {
  it.each([
    [
      { status: null, is_transferring: true, is_installing: false },
      { status: null, transferring: true, installing: false },
    ],
    [
      { status: 'installing', is_installing: true },
      { status: 'installing', transferring: false, installing: true },
    ],
    [
      { status: 'install_failed', is_installing: true },
      { status: 'install_failed', transferring: false, installing: false },
    ],
    [
      { status: null, is_installing: false },
      { status: null, transferring: false, installing: false },
    ],
  ])('reads availability without contacting Wings: %j', async (attributes, expected) => {
    const clientGet = mock(async () => ({ attributes }));
    const ops = createServerOps({ clientGet } as unknown as PteroHttp);
    expect(await ops.getServerLifecycle('abcd1234')).toEqual(expected);
    expect(clientGet).toHaveBeenCalledWith('/servers/abcd1234');
  });

  it('propagates failures instead of assuming the server is ready', async () => {
    const clientGet = mock(async () => {
      throw new Error('Panel unavailable');
    });
    const ops = createServerOps({ clientGet } as unknown as PteroHttp);
    await expect(ops.getServerLifecycle('abcd1234')).rejects.toThrow('Panel unavailable');
  });
});
