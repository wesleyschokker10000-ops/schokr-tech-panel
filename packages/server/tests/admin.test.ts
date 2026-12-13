import { describe, expect, test, beforeAll } from 'bun:test';
import { makeTestApp, grantTestAdmin } from './helpers';

let fixture: Awaited<ReturnType<typeof makeTestApp>>;
let fetcher: (request: Request) => Response | Promise<Response>;

beforeAll(async () => {
  fixture = await makeTestApp();
  fetcher = fixture.app.fetch;
});

async function loginAsFirstAdmin() {
  // First registration becomes admin in our implementation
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

describe('Admin', () => {
  test('admin users list, packages view, and mutations', async () => {
    const token = await loginAsFirstAdmin();
    let res = await fetcher(new Request('http://test/admin/users', { headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const users = await res.json();
    const targetUser = users.items?.[0];
    expect(targetUser?.id).toBeTruthy();

    res = await fetcher(
      new Request(`http://test/admin/users/${targetUser.id}/max-tenants`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ maxTenants: 5 }),
      }),
    );
    expect(res.status).toBe(200);
    const maxUpdate = await res.json();
    expect(maxUpdate.maxTenants).toBe(5);

    res = await fetcher(new Request('http://test/admin/users', { headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const refreshedUsers = await res.json();
    const refreshed = refreshedUsers.items?.find((u: any) => u.id === targetUser.id);
    expect(refreshed?.maxTenants).toBe(5);

    res = await fetcher(new Request('http://test/admin/tenants', { headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
    const tenantsJson = await res.json();
    const tenant = tenantsJson.items?.[0];
    if (tenant) {
      res = await fetcher(
        new Request(`http://test/admin/tenants/${tenant.id}/package`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ packageId: tenant.packageId }),
        }),
      );
      expect(res.status).toBe(200);
    }

    res = await fetcher(new Request('http://test/admin/packages', { headers: { Authorization: `Bearer ${token}` } }));
    expect(res.status).toBe(200);
  });
});
