import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { registerApiForwards, registerFrontend } from '../lib/frontend';
import type { AppEnv } from '../lib/hono-env';

const dir = await mkdtemp(join(tmpdir(), 'altare-frontend-'));
await writeFile(join(dir, 'index.html'), '<!doctype html><title>Nexus-Schokr dashboard</title>');
afterAll(() => rm(dir, { recursive: true, force: true }));
const app = new Hono<AppEnv>();
const api = new Hono<AppEnv>();
api.all('/admin/*', (c) => c.json({ error: 'Forbidden' }, 403));
app.route('/api', api);
registerApiForwards(app, api);
registerFrontend(app, dir);

describe('admin document routing', () => {
  test('reloads and direct links receive the SPA', async () => {
    for (const path of ['/admin', '/admin/', '/admin/users', '/admin/users/user-id', '/admin/referrals']) {
      const response = await app.request(path, { headers: { Accept: 'text/html,application/xhtml+xml' } });
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('text/html');
      expect(await response.text()).toContain('Nexus-Schokr dashboard');
    }
  });

  test('canonical API and legacy JSON requests retain authorization', async () => {
    for (const [path, accept, method] of [
      ['/api/admin/users', 'text/html', 'GET'],
      ['/api/admin/users', 'application/json', 'GET'],
      ['/admin/users', 'application/json', 'GET'],
      ['/admin/users', '*/*', 'GET'],
      ['/admin/users', 'text/html', 'POST'],
    ]) {
      const response = await app.request(path, { method, headers: { Accept: accept } });
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: 'Forbidden' });
    }
  });
});
