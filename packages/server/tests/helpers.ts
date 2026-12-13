import { type ServerConfig } from '../../types/index';
import { createApp } from '../index';
import YAML from 'yaml';

export interface FakePanelUser {
  id: number;
  uuid: string;
  username: string;
  email: string;
  root_admin?: boolean;
}

export interface FakePanel {
  url: string;
  pterodactyl: NonNullable<ServerConfig['pterodactyl']>;
  users: FakePanelUser[];
  requests: Array<{ method: string; path: string }>;
  stop(): void;
}

/**
 * Minimal hermetic Pterodactyl panel on a loopback port: application user
 * create/delete plus the empty list envelopes probed by the startup jobs
 * (egg sync, server reconcile). Anything else returns a JSON 404.
 */
export function startFakePanel(): FakePanel {
  let nextUserId = 1;
  const users: FakePanelUser[] = [];
  const requests: Array<{ method: string; path: string }> = [];
  const emptyList = () =>
    Response.json({
      object: 'list',
      data: [],
      meta: { pagination: { total: 0, count: 0, per_page: 100000, current_page: 1, total_pages: 1 } },
    });

  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req: Request): Promise<Response> {
      const { pathname } = new URL(req.url);
      requests.push({ method: req.method, path: pathname });

      if (req.method === 'GET' && pathname === '/api/application/users') {
        const email = new URL(req.url).searchParams.get('filter[email]');
        return Response.json({
          data: users
            .filter((u) => !email || u.email === email)
            .map((u) => ({ attributes: { ...u, root_admin: u.root_admin === true } })),
        });
      }
      if (req.method === 'GET' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
        const user = users.find((u) => u.id === Number(pathname.split('/').at(-1)));
        return user
          ? Response.json({ attributes: { ...user, root_admin: user.root_admin === true } })
          : Response.json({ error: 'Not found' }, { status: 404 });
      }

      if (req.method === 'POST' && pathname === '/api/application/users') {
        const body = (await req.json().catch(() => ({}))) as Partial<
          Pick<FakePanelUser, 'username' | 'email'> & { first_name: string; last_name: string }
        >;
        const id = nextUserId++;
        const user: FakePanelUser = {
          id,
          uuid: crypto.randomUUID(),
          username: body.username ?? `user${id}`,
          email: body.email ?? `user${id}@fake.panel`,
        };
        users.push(user);
        const now = new Date().toISOString();
        return Response.json(
          {
            object: 'user',
            attributes: {
              ...user,
              external_id: null,
              first_name: body.first_name ?? 'Test',
              last_name: body.last_name ?? 'User',
              language: 'en',
              root_admin: false,
              '2fa': false,
              created_at: now,
              updated_at: now,
            },
          },
          { status: 201 },
        );
      }

      const userDelete = pathname.match(/^\/api\/application\/users\/(\d+)$/);
      if (req.method === 'DELETE' && userDelete) {
        const id = Number(userDelete[1]);
        const idx = users.findIndex((u) => u.id === id);
        if (idx !== -1) users.splice(idx, 1);
        return new Response(null, { status: 204 });
      }

      if (
        req.method === 'GET' &&
        (pathname === '/api/application/nests' ||
          /^\/api\/application\/nests\/\d+\/eggs$/.test(pathname) ||
          pathname === '/api/application/servers')
      ) {
        return emptyList();
      }

      return Response.json({ error: 'Unhandled fake panel path', method: req.method, path: pathname }, { status: 404 });
    },
  });

  const url = `http://127.0.0.1:${server.port}`;
  return {
    url,
    pterodactyl: { url, apiKey: 'fake-app-key', clientKey: 'fake-client-key' },
    users,
    requests,
    stop: () => server.stop(true),
  };
}

let sharedPanel: FakePanel | null = null;

/** Lazily-started fake panel shared by suites that pass no pterodactyl override. */
export function sharedFakePanel(): FakePanel {
  sharedPanel ??= startFakePanel();
  return sharedPanel;
}

export async function makeTestConfig(overrides?: Partial<ServerConfig>): Promise<ServerConfig> {
  const cfg = YAML.parse(await Bun.file(new URL('../config.yml.example', import.meta.url)).text()) as ServerConfig;
  cfg.security.encryptionKey = 'hermetic-test-key-32-characters!!';
  // Override DB/Redis for tests; callers may override further (e.g. point
  // pterodactyl at their own faked panel). Without an explicit pterodactyl
  // override the shared fake panel is used, so tests never reach the live
  // panel from config.yml. Most test users have no Discord account; suites
  // exercising the Discord-link gate explicitly enable it with local stubs.
  const discord = overrides?.oauth?.discord ?? cfg.oauth?.discord;
  const oauth: ServerConfig['oauth'] = {
    ...cfg.oauth,
    discord: discord ? { ...discord, enabled: overrides?.oauth?.discord?.enabled ?? false } : undefined,
  };
  const pterodactyl = overrides && 'pterodactyl' in overrides ? overrides.pterodactyl : sharedFakePanel().pterodactyl;
  return {
    ...cfg,
    ...overrides,
    pterodactyl,
    server: { ...cfg.server, ...overrides?.server, port: 0 },
    security: {
      ...cfg.security,
      ...overrides?.security,
      passwordHashing: { algorithm: 'bcrypt', bcryptRounds: 6 },
      disableRateLimits: true,
    },
    database: { url: 'sqlite://:memory:' },
    // Unique namespace per run: rate-limit/session keys must not leak between runs
    redis: {
      ...(cfg.redis as unknown as Record<string, unknown>),
      url: 'redis://127.0.0.1:1',
      namespace: `heliactyl:test:${process.pid}-${Date.now().toString(36)}`,
      ...({ allowInMemoryFallback: true } as Record<string, unknown>),
    },
    oauth,
  };
}

export async function makeTestApp(overrides?: Partial<ServerConfig>) {
  const cfg = await makeTestConfig(overrides);
  const created = await createApp({ config: cfg, serve: false });
  const { jobs } = created;
  // Tests rely on the startup job run (egg sync), which is already in flight;
  // stop the recurring timers so test apps do not leak live intervals.
  await jobs.stop();
  return { ...created, cfg };
}

/** Explicitly enroll a fixture account in both independent staff authorities. */
export async function grantTestAdmin(
  fixture: Awaited<ReturnType<typeof makeTestApp>>,
  userId: string,
  panel = sharedFakePanel(),
) {
  const { client } = fixture.db;
  await client`UPDATE users SET isAdmin = TRUE WHERE id = ${userId}`;
  const [link] =
    await client`SELECT a.pteroUserId FROM tenant_ptero_accounts a JOIN tenants t ON t.id=a.tenantId WHERE t.ownerUserId=${userId} LIMIT 1`;
  const account = panel.users.find((u) => u.id === Number(link?.pteroUserId));
  if (!account) throw new Error('Fixture has no linked panel account');
  account.root_admin = true;
  return account;
}
