import { afterEach, describe, expect, test, vi } from 'vitest';
import { createServersApi } from '../servers';

afterEach(() => vi.unstubAllGlobals());

describe('server control errors', () => {
  test('shows the server-offline message returned by the control API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('Start the server before sending commands.', { status: 409 })),
    );
    const api = createServersApi('/', () => 'test-token');
    await expect(api.sendServerCommand('server-id', 'tenant-id', 'list')).rejects.toThrow(
      'Start the server before sending commands.',
    );
  });
});
