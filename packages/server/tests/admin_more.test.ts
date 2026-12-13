import { describe, expect, test, beforeAll } from 'bun:test';
import { makeTestApp, grantTestAdmin } from './helpers';

let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let fetcher: (request: Request) => Response | Promise<Response>;

beforeAll(async () => {
  fixture = await makeTestApp();
  fetcher = fixture.app.fetch;
});

async function adminToken() {
  const email = `adm${Math.random().toString(36).slice(2)}@t.com`;
  const username = `admin_${Math.random().toString(36).slice(2, 8)}`;
  const password = 'P@ssw0rd123';
  const res = await fetcher(
    new Request('http://test/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, username, password }),
    }),
  );
  const json = await res.json();
  await grantTestAdmin(fixture, json.userId);
  return json.token as string;
}

describe('Admin more', () => {
  test('diagnostics and eggs list', async () => {
    const token = await adminToken();
    let res = await fetcher(
      new Request('http://test/admin/diagnostics', { headers: { Authorization: `Bearer ${token}` } }),
    );
    expect(res.status).toBe(200);
    res = await fetcher(new Request('http://test/admin/eggs', { headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
  });
});
