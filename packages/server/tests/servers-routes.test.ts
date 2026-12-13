import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { makeTestApp } from './helpers';
import type { HeliaDBClient } from '../db';

// ---------------------------------------------------------------------------
// Fake Pterodactyl panel (loopback Bun.serve) covering the application and
// client endpoints used by the tenant server routes under test.
// ---------------------------------------------------------------------------

interface PanelEggVariable {
  id: number;
  key: string;
  name: string;
  description: string;
  defaultValue: string;
  viewable: boolean;
}

interface PanelEgg {
  id: number;
  nestId: number;
  name: string;
  dockerImage: string;
  startup: string;
  variables: PanelEggVariable[];
}

interface PanelAllocation {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
}

interface PanelBackup {
  uuid: string;
  name: string;
  sha256: string | null;
  bytes: number;
  createdAt: string;
  completedAt: string | null;
}

interface PanelTask {
  id: number;
  sequenceId: number;
  action: string;
  payload: string;
  timeOffset: number;
  isQueued: boolean;
  createdAt: string;
  updatedAt: string;
}

interface PanelSchedule {
  id: number;
  name: string;
  minute: string;
  hour: string;
  dayOfMonth: string;
  month: string;
  dayOfWeek: string;
  isActive: boolean;
  isProcessing: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  tasks: PanelTask[];
}

interface PanelActivity {
  uuid: string;
  event: string;
  description: string;
  ip: string | null;
  timestamp: string;
  properties: Record<string, unknown> | null;
}

interface PanelServer {
  id: number;
  uuid: string;
  identifier: string;
  name: string;
  description: string;
  eggId: number;
  dockerImage: string;
  startup: string;
  environment: Record<string, string>;
  limits: { memory: number; swap: number; disk: number; io: number; cpu: number };
  featureLimits: { databases: number; allocations: number; backups: number };
  allocations: PanelAllocation[];
  backups: PanelBackup[];
  schedules: PanelSchedule[];
  activity: PanelActivity[];
  powerSignals: string[];
  reinstalls: number;
  reinstallBlocked: boolean;
  startupValidationError: boolean;
  allocationsUnavailable: boolean;
  lastStartupPatch: Record<string, unknown> | null;
  lastBuildPatch: Record<string, unknown> | null;
  lastDetailsPatch: Record<string, unknown> | null;
}

interface PanelState {
  eggs: PanelEgg[];
  servers: PanelServer[];
  nextServerId: number;
  nextAllocationId: number;
  nextScheduleId: number;
  nextTaskId: number;
  nextUserId: number;
}

interface AppCreateServerBody {
  name?: string;
  egg?: number;
  docker_image?: string;
  startup?: string;
  environment?: Record<string, unknown>;
  limits?: { memory?: number; swap?: number; disk?: number; io?: number; cpu?: number };
  feature_limits?: { databases?: number; allocations?: number; backups?: number };
}

interface AppStartupPatchBody {
  startup?: unknown;
  image?: unknown;
  environment?: Record<string, unknown>;
  egg?: unknown;
  skip_scripts?: unknown;
}

interface AppDetailsPatchBody {
  name?: unknown;
  description?: unknown;
  user?: unknown;
}

interface AppBuildPatchBody {
  allocation?: unknown;
  memory?: unknown;
  disk?: unknown;
  cpu?: unknown;
  feature_limits?: { databases?: number; allocations?: number; backups?: number };
}

interface ClientScheduleBody {
  name?: unknown;
  minute?: unknown;
  hour?: unknown;
  day_of_month?: unknown;
  month?: unknown;
  day_of_week?: unknown;
  is_active?: unknown;
}

interface ClientTaskBody {
  action?: unknown;
  payload?: unknown;
  time_offset?: unknown;
}

const HIDDEN_VAR_KEY = 'SECRET_TOKEN';
const HIDDEN_VAR_DEFAULT = 'sekrit-default';
const TEST_EGG: PanelEgg = {
  id: 7,
  nestId: 1,
  name: 'Paper',
  dockerImage: 'ghcr.io/fake/paper:latest',
  startup: 'java -jar {{SERVER_JARFILE}}',
  variables: [
    {
      id: 101,
      key: 'SERVER_JARFILE',
      name: 'Server Jar File',
      description: 'Jar to run',
      defaultValue: 'server.jar',
      viewable: true,
    },
    { id: 102, key: 'MAX_PLAYERS', name: 'Max Players', description: 'Player cap', defaultValue: '20', viewable: true },
    {
      id: 103,
      key: HIDDEN_VAR_KEY,
      name: 'Secret Token',
      description: 'Internal token',
      defaultValue: HIDDEN_VAR_DEFAULT,
      viewable: false,
    },
  ],
};

function startServersFakePanel() {
  const state: PanelState = {
    eggs: [TEST_EGG],
    servers: [],
    nextServerId: 1,
    nextAllocationId: 1,
    nextScheduleId: 1,
    nextTaskId: 1,
    nextUserId: 1,
  };

  const json = (data: unknown, status = 200) => Response.json(data, { status });
  const noContent = () => new Response(null, { status: 204 });
  const readBody = async <T>(req: Request): Promise<T> => (await req.json().catch(() => ({}))) as T;

  const pushActivity = (
    server: PanelServer,
    event: string,
    description: string,
    properties: Record<string, unknown> | null,
  ) => {
    server.activity.unshift({
      uuid: crypto.randomUUID(),
      event,
      description,
      ip: '203.0.113.9',
      timestamp: new Date().toISOString(),
      properties,
    });
  };

  const backupJson = (b: PanelBackup) => ({
    object: 'backup',
    attributes: {
      uuid: b.uuid,
      name: b.name,
      sha256_hash: b.sha256,
      bytes: b.bytes,
      created_at: b.createdAt,
      completed_at: b.completedAt,
      is_successful: b.completedAt != null,
      is_locked: false,
    },
  });

  const taskJson = (t: PanelTask) => ({
    object: 'schedule_task',
    attributes: {
      id: t.id,
      sequence_id: t.sequenceId,
      action: t.action,
      payload: t.payload,
      time_offset: t.timeOffset,
      is_queued: t.isQueued,
      created_at: t.createdAt,
      updated_at: t.updatedAt,
    },
  });

  const scheduleJson = (s: PanelSchedule) => ({
    object: 'server_schedule',
    attributes: {
      id: s.id,
      name: s.name,
      cron: {
        minute: s.minute,
        hour: s.hour,
        day_of_month: s.dayOfMonth,
        month: s.month,
        day_of_week: s.dayOfWeek,
      },
      is_active: s.isActive,
      is_processing: s.isProcessing,
      last_run_at: s.lastRunAt,
      next_run_at: s.nextRunAt,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      relationships: { tasks: { object: 'list', data: s.tasks.map(taskJson) } },
    },
  });

  const allocationJson = (a: PanelAllocation) => ({
    object: 'allocation',
    attributes: {
      id: a.id,
      ip: a.ip,
      ip_alias: a.ipAlias,
      port: a.port,
      notes: a.notes,
      is_default: a.isPrimary,
    },
  });

  const eggVariableJson = (v: PanelEggVariable, serverValue?: string) => ({
    object: 'egg_variable',
    attributes: {
      id: v.id,
      env_variable: v.key,
      name: v.name,
      description: v.description,
      default_value: v.defaultValue,
      ...(serverValue !== undefined ? { server_value: serverValue } : {}),
      user_viewable: v.viewable,
      user_editable: v.viewable,
      rules: '',
    },
  });

  const handleApplication = async (req: Request, url: URL): Promise<Response> => {
    const { pathname } = url;
    const method = req.method.toUpperCase();

    if (method === 'POST' && pathname === '/api/application/users') {
      return json({ object: 'user', attributes: { id: state.nextUserId++ } }, 201);
    }
    if (method === 'DELETE' && /^\/api\/application\/users\/\d+$/.test(pathname)) {
      return noContent();
    }

    if (method === 'GET' && pathname === '/api/application/nests') {
      return json({ data: [{ object: 'nest', attributes: { id: 1, name: 'Fake Nest' } }] });
    }
    const nestEggs = pathname.match(/^\/api\/application\/nests\/(\d+)\/eggs$/);
    if (method === 'GET' && nestEggs) {
      const nestId = Number(nestEggs[1]);
      return json({
        data: state.eggs
          .filter((egg) => egg.nestId === nestId)
          .map((egg) => ({
            object: 'egg',
            attributes: { id: egg.id, name: egg.name, docker_image: egg.dockerImage, startup: egg.startup },
            relationships: { variables: { object: 'list', data: egg.variables.map((v) => eggVariableJson(v)) } },
          })),
      });
    }

    if (pathname === '/api/application/servers') {
      if (method === 'GET') {
        return json({
          data: state.servers.map((server) => ({
            object: 'server',
            attributes: { id: server.id, uuid: server.uuid, identifier: server.identifier, name: server.name },
          })),
        });
      }
      if (method === 'POST') {
        const body = await readBody<AppCreateServerBody>(req);
        const id = state.nextServerId++;
        const environment: Record<string, string> = {};
        Object.entries(body.environment ?? {}).forEach(([key, value]) => {
          environment[key] = value == null ? '' : String(value);
        });
        const server: PanelServer = {
          id,
          uuid: crypto.randomUUID(),
          identifier: `fake${id}`,
          name: body.name ?? `Server ${id}`,
          description: '',
          eggId: Number(body.egg ?? TEST_EGG.id),
          dockerImage: body.docker_image ?? TEST_EGG.dockerImage,
          startup: body.startup ?? TEST_EGG.startup,
          environment,
          limits: {
            memory: Number(body.limits?.memory ?? 0),
            swap: Number(body.limits?.swap ?? 0),
            disk: Number(body.limits?.disk ?? 0),
            io: Number(body.limits?.io ?? 500),
            cpu: Number(body.limits?.cpu ?? 0),
          },
          featureLimits: {
            databases: Number(body.feature_limits?.databases ?? 0),
            allocations: Number(body.feature_limits?.allocations ?? 0),
            backups: Number(body.feature_limits?.backups ?? 0),
          },
          allocations: [
            {
              id: state.nextAllocationId++,
              ip: '10.0.0.5',
              ipAlias: 'game.fake.host',
              port: 25000 + id,
              notes: null,
              isPrimary: true,
            },
          ],
          backups: [],
          schedules: [],
          activity: [],
          powerSignals: [],
          reinstalls: 0,
          reinstallBlocked: false,
          startupValidationError: false,
          allocationsUnavailable: false,
          lastStartupPatch: null,
          lastBuildPatch: null,
          lastDetailsPatch: null,
        };
        state.servers.push(server);
        return json(
          {
            object: 'server',
            attributes: { id: server.id, uuid: server.uuid, identifier: server.identifier, name: server.name },
          },
          201,
        );
      }
    }

    const serverMatch = pathname.match(/^\/api\/application\/servers\/(\d+)(\/(startup|details|build))?$/);
    if (serverMatch) {
      const server = state.servers.find((s) => s.id === Number(serverMatch[1]));
      if (!server) return json({ error: 'Server not found' }, 404);
      const section = serverMatch[3] ?? '';

      if (!section && method === 'GET') {
        const includes = new Set(
          (url.searchParams.get('include') ?? '')
            .split(',')
            .map((part) => part.trim().toLowerCase())
            .filter(Boolean),
        );
        const primary = server.allocations.find((a) => a.isPrimary) ?? server.allocations[0];
        const relationships: Record<string, unknown> = {
          node: {
            attributes: { id: 1, name: 'fake-node-01', fqdn: 'node01.fake.host', scheme: 'https', public: true },
          },
        };
        if (includes.has('egg')) {
          const egg = state.eggs.find((e) => e.id === server.eggId) ?? TEST_EGG;
          relationships.egg = {
            data: {
              object: 'egg',
              id: egg.id,
              attributes: { id: egg.id, name: egg.name, docker_image: egg.dockerImage, startup: egg.startup },
            },
          };
        }
        if (includes.has('variables')) {
          const egg = state.eggs.find((e) => e.id === server.eggId) ?? TEST_EGG;
          relationships.variables = {
            data: egg.variables.map((v) => eggVariableJson(v, server.environment[v.key] ?? v.defaultValue)),
          };
        }
        return json({
          object: 'server',
          attributes: {
            id: server.id,
            uuid: server.uuid,
            identifier: server.identifier,
            name: server.name,
            description: server.description,
            allocation: primary ? primary.id : null,
            feature_limits: server.featureLimits,
            container: {
              startup_command: server.startup,
              image: server.dockerImage,
              environment: server.environment,
            },
            sftp_details: { ip: '127.0.0.1', port: 2022 },
          },
          relationships,
        });
      }
      if (!section && method === 'DELETE') {
        state.servers.splice(state.servers.indexOf(server), 1);
        return noContent();
      }
      if (section === 'startup' && method === 'PATCH') {
        if (server.startupValidationError) {
          return json(
            { errors: [{ code: 'ValidationException', detail: 'The Jar File variable format is invalid.' }] },
            422,
          );
        }
        const body = await readBody<AppStartupPatchBody>(req);
        server.lastStartupPatch = { ...body };
        if (typeof body.startup === 'string') server.startup = body.startup;
        if (typeof body.image === 'string') server.dockerImage = body.image;
        if (body.environment && typeof body.environment === 'object') {
          const next: Record<string, string> = {};
          Object.entries(body.environment).forEach(([key, value]) => {
            next[key] = value == null ? '' : String(value);
          });
          server.environment = next;
        }
        return json({ ok: true });
      }
      if (section === 'details' && method === 'PATCH') {
        const body = await readBody<AppDetailsPatchBody>(req);
        server.lastDetailsPatch = { ...body };
        if (typeof body.name === 'string') server.name = body.name;
        if (typeof body.description === 'string') server.description = body.description;
        return json({ ok: true });
      }
      if (section === 'build' && method === 'PATCH') {
        const body = await readBody<AppBuildPatchBody>(req);
        server.lastBuildPatch = { ...body };
        if (body.memory != null) server.limits.memory = Number(body.memory);
        if (body.disk != null) server.limits.disk = Number(body.disk);
        if (body.cpu != null) server.limits.cpu = Number(body.cpu);
        if (body.feature_limits) {
          server.featureLimits = {
            databases: Number(body.feature_limits.databases ?? 0),
            allocations: Number(body.feature_limits.allocations ?? 0),
            backups: Number(body.feature_limits.backups ?? 0),
          };
        }
        return json({ ok: true });
      }
    }

    return json({ error: 'Unhandled application path', method, path: pathname }, 404);
  };

  const handleClient = async (req: Request, url: URL): Promise<Response> => {
    const method = req.method.toUpperCase();
    const match = url.pathname.match(/^\/api\/client\/servers\/([^/]+)(\/.*)?$/);
    if (!match) return json({ error: 'Unhandled client path' }, 404);
    const server = state.servers.find((s) => s.identifier === match[1]);
    if (!server) return json({ error: 'Server not found' }, 404);
    const sub = match[2] ?? '';

    if (sub === '/files/upload' && method === 'GET') {
      // Pterodactyl returns a Wings URL without the requested directory.
      return json({
        object: 'signed_url',
        attributes: { url: 'https://wings.fake.invalid/upload/file?token=signed-test-token' },
      });
    }

    if (sub === '/backups') {
      if (method === 'GET') return json({ data: server.backups.map(backupJson) });
      if (method === 'POST') {
        const body = await readBody<{ name?: unknown }>(req);
        const backup: PanelBackup = {
          uuid: crypto.randomUUID(),
          name: typeof body.name === 'string' && body.name ? body.name : `Backup ${server.backups.length + 1}`,
          sha256: 'a'.repeat(64),
          bytes: 1024,
          createdAt: new Date().toISOString(),
          completedAt: new Date().toISOString(),
        };
        server.backups.push(backup);
        return json(backupJson(backup), 201);
      }
    }

    const backupDownload = sub.match(/^\/backups\/([^/]+)\/download$/);
    if (backupDownload && method === 'GET') {
      const backup = server.backups.find((b) => b.uuid === backupDownload[1]);
      if (!backup) return json({ error: 'Backup not found' }, 404);
      return json({
        object: 'signed_url',
        attributes: { url: `https://wings.fake.invalid/download/backup?token=${backup.uuid}` },
      });
    }

    const backupOne = sub.match(/^\/backups\/([^/]+)$/);
    if (backupOne) {
      const backup = server.backups.find((b) => b.uuid === backupOne[1]);
      if (!backup) return json({ error: 'Backup not found' }, 404);
      if (method === 'GET') return json(backupJson(backup));
      if (method === 'DELETE') {
        server.backups.splice(server.backups.indexOf(backup), 1);
        return noContent();
      }
    }

    if (sub === '/schedules') {
      if (method === 'GET') return json({ data: server.schedules.map(scheduleJson) });
      if (method === 'POST') {
        const body = await readBody<ClientScheduleBody>(req);
        const now = new Date().toISOString();
        const schedule: PanelSchedule = {
          id: state.nextScheduleId++,
          name: String(body.name ?? ''),
          minute: String(body.minute ?? '*'),
          hour: String(body.hour ?? '*'),
          dayOfMonth: String(body.day_of_month ?? '*'),
          month: String(body.month ?? '*'),
          dayOfWeek: String(body.day_of_week ?? '*'),
          isActive: body.is_active !== false,
          isProcessing: false,
          lastRunAt: null,
          nextRunAt: '2027-01-01T00:00:00+00:00',
          createdAt: now,
          updatedAt: now,
          tasks: [],
        };
        server.schedules.push(schedule);
        return json(scheduleJson(schedule), 201);
      }
    }

    const taskOne = sub.match(/^\/schedules\/(\d+)\/tasks\/(\d+)$/);
    if (taskOne) {
      const schedule = server.schedules.find((s) => s.id === Number(taskOne[1]));
      if (!schedule) return json({ error: 'Schedule not found' }, 404);
      const task = schedule.tasks.find((t) => t.id === Number(taskOne[2]));
      if (!task) return json({ error: 'Task not found' }, 404);
      if (method === 'POST') {
        const body = await readBody<ClientTaskBody>(req);
        task.action = String(body.action ?? task.action);
        task.payload = String(body.payload ?? task.payload);
        task.timeOffset = Number(body.time_offset ?? task.timeOffset);
        task.updatedAt = new Date().toISOString();
        return json(taskJson(task));
      }
      if (method === 'DELETE') {
        schedule.tasks.splice(schedule.tasks.indexOf(task), 1);
        return noContent();
      }
    }

    const taskCreate = sub.match(/^\/schedules\/(\d+)\/tasks$/);
    if (taskCreate && method === 'POST') {
      const schedule = server.schedules.find((s) => s.id === Number(taskCreate[1]));
      if (!schedule) return json({ error: 'Schedule not found' }, 404);
      const body = await readBody<ClientTaskBody>(req);
      const now = new Date().toISOString();
      const task: PanelTask = {
        id: state.nextTaskId++,
        sequenceId: schedule.tasks.length + 1,
        action: String(body.action ?? ''),
        payload: String(body.payload ?? ''),
        timeOffset: Number(body.time_offset ?? 0),
        isQueued: false,
        createdAt: now,
        updatedAt: now,
      };
      schedule.tasks.push(task);
      return json(taskJson(task), 201);
    }

    const scheduleOne = sub.match(/^\/schedules\/(\d+)$/);
    if (scheduleOne) {
      const schedule = server.schedules.find((s) => s.id === Number(scheduleOne[1]));
      if (!schedule) return json({ error: 'Schedule not found' }, 404);
      if (method === 'GET') return json(scheduleJson(schedule));
      if (method === 'POST') {
        const body = await readBody<ClientScheduleBody>(req);
        if (body.name != null) schedule.name = String(body.name);
        if (body.minute != null) schedule.minute = String(body.minute);
        if (body.hour != null) schedule.hour = String(body.hour);
        if (body.day_of_month != null) schedule.dayOfMonth = String(body.day_of_month);
        if (body.month != null) schedule.month = String(body.month);
        if (body.day_of_week != null) schedule.dayOfWeek = String(body.day_of_week);
        if (body.is_active != null) schedule.isActive = Boolean(body.is_active);
        schedule.updatedAt = new Date().toISOString();
        return json(scheduleJson(schedule));
      }
      if (method === 'DELETE') {
        server.schedules.splice(server.schedules.indexOf(schedule), 1);
        return noContent();
      }
    }

    if (sub === '/network/allocations') {
      if (method === 'GET') {
        if (server.allocationsUnavailable) {
          return json(
            {
              errors: [
                {
                  code: 'ServerStateConflictException',
                  detail: 'This server has not yet completed its installation process.',
                },
              ],
            },
            409,
          );
        }
        return json({ data: server.allocations.map(allocationJson) });
      }
      if (method === 'POST') {
        const allocation: PanelAllocation = {
          id: state.nextAllocationId++,
          ip: '10.0.0.5',
          ipAlias: 'game.fake.host',
          port: 30000 + server.allocations.length,
          notes: null,
          isPrimary: false,
        };
        server.allocations.push(allocation);
        return json(allocationJson(allocation), 201);
      }
    }

    const allocationPrimary = sub.match(/^\/network\/allocations\/(\d+)\/primary$/);
    if (allocationPrimary && method === 'POST') {
      const allocation = server.allocations.find((a) => a.id === Number(allocationPrimary[1]));
      if (!allocation) return json({ error: 'Allocation not found' }, 404);
      server.allocations.forEach((a) => {
        a.isPrimary = a.id === allocation.id;
      });
      return noContent();
    }

    const allocationOne = sub.match(/^\/network\/allocations\/(\d+)$/);
    if (allocationOne && method === 'DELETE') {
      const allocation = server.allocations.find((a) => a.id === Number(allocationOne[1]));
      if (!allocation) return json({ error: 'Allocation not found' }, 404);
      if (allocation.isPrimary) return json({ error: 'Cannot delete the primary allocation' }, 400);
      server.allocations.splice(server.allocations.indexOf(allocation), 1);
      return noContent();
    }

    if (sub === '/power' && method === 'POST') {
      const body = await readBody<{ signal?: unknown }>(req);
      const signal = String(body.signal ?? '');
      server.powerSignals.push(signal);
      pushActivity(server, `server:power.${signal}`, `Power signal ${signal} sent`, { signal });
      return noContent();
    }

    if (sub === '/settings/reinstall' && method === 'POST') {
      if (server.reinstallBlocked) {
        return json(
          {
            errors: [
              {
                code: 'DaemonConnectionException',
                detail: 'Cannot execute server reinstall event while another power action is running.',
              },
            ],
          },
          409,
        );
      }
      server.reinstalls += 1;
      pushActivity(server, 'server:reinstall', 'Server reinstall started', null);
      return noContent();
    }

    if (sub === '/activity' && method === 'GET') {
      return json({
        data: server.activity.map((entry) => ({
          object: 'activity_log',
          attributes: {
            id: entry.uuid,
            uuid: entry.uuid,
            event: entry.event,
            description: entry.description,
            ip: entry.ip,
            properties: entry.properties,
            timestamp: entry.timestamp,
          },
        })),
      });
    }

    return json({ error: 'Unhandled client path', method, path: url.pathname }, 404);
  };

  const bunServer = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      if (url.pathname.startsWith('/api/application/')) return handleApplication(req, url);
      if (url.pathname.startsWith('/api/client/')) return handleClient(req, url);
      return json({ error: 'Unhandled path', path: url.pathname }, 404);
    },
  });

  const url = `http://127.0.0.1:${bunServer.port}`;
  return {
    url,
    pterodactyl: { url, apiKey: 'fake-app-key', clientKey: 'fake-client-key' },
    state,
    stop: () => bunServer.stop(true),
  };
}

// ---------------------------------------------------------------------------
// Response shapes returned by the routes under test
// ---------------------------------------------------------------------------

interface BackupItem {
  id: string;
  name: string;
  status: string;
  sizeBytes: number | null;
  checksumSha256: string | null;
  createdAt: string;
  completedAt: string | null;
}

interface AllocationItem {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isPrimary: boolean;
  displayHost: string;
  displayAddress: string;
}

interface TaskItem {
  id: number;
  sequenceId: number;
  action: string;
  payload: string;
  timeOffset: number;
  isQueued: boolean;
}

interface ScheduleItem {
  id: number;
  name: string;
  cron: { minute: string; hour: string; dayOfMonth: string; month: string; dayOfWeek: string };
  isActive: boolean;
  isProcessing: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  tasks: TaskItem[];
}

interface StartupVariableItem {
  key: string;
  name: string;
  description: string;
  value: string;
  defaultValue: string;
  isEditable: boolean;
  rules: string | null;
}

interface StartupResponse {
  server: { id: string; name: string | null };
  startup: string;
  dockerImage: string;
  environment: Record<string, string>;
  variables: StartupVariableItem[];
  egg: { id: number | null; name: string | null };
}

interface SettingsResponse {
  id: string;
  name: string;
  description: string;
  sftp: { host: string; port: number; username: string; url: string };
  node: { id: number | null; name: string | null; fqdn: string | null; scheme: string | null; public: boolean | null };
  pteroServerId: number;
  identifier: string;
}

interface ActivityItem {
  uuid: string;
  action: string;
  description: string;
  ip: string | null;
  occurredAt: string;
  context: Record<string, unknown> | null;
}

interface ErrorResponse {
  error: string;
}

// ---------------------------------------------------------------------------
// Suite setup
// ---------------------------------------------------------------------------

const panel = startServersFakePanel();
const LOCATION = { id: 9, slug: 'fake-loc', name: 'Fake Location' };

let fetcher: (request: Request) => Promise<Response>;

let testDb: HeliaDBClient;
beforeAll(async () => {
  const { app, db } = await makeTestApp({
    pterodactyl: panel.pterodactyl,
    locations: [LOCATION],
    cloudSnapshots: { enabled: true },
  });
  fetcher = (request: Request) => Promise.resolve(app.fetch(request));
  testDb = db.client;
});

afterAll(() => {
  panel.stop();
});

function api(method: string, path: string, token?: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetcher(
    new Request(`http://test${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
}

async function expectJson<T>(res: Response, status: number): Promise<T> {
  expect(res.status).toBe(status);
  return (await res.json()) as T;
}

async function registerUser(): Promise<{ token: string; tenantId: string }> {
  const email = `user_${crypto.randomUUID().slice(0, 12)}@test.local`;
  const username = `u${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
  const res = await api('POST', '/auth/register', undefined, { email, username, password: 'P@ssw0rd123' });
  const { token } = await expectJson<{ token: string }>(res, 201);
  const tenantsRes = await api('GET', '/tenants', token);
  const tenants = await expectJson<{ items: Array<{ id: string }> }>(tenantsRes, 200);
  expect(tenants.items.length).toBeGreaterThan(0);
  return { token, tenantId: tenants.items[0].id };
}

async function waitForEggSync(token: string): Promise<void> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const res = await api('GET', '/core/eggs', token);
    const body = await expectJson<{ items: Array<{ eggId: number }> }>(res, 200);
    if (body.items.some((egg) => egg.eggId === TEST_EGG.id)) return;
    await Bun.sleep(20);
  }
  throw new Error('Egg sync did not complete in time');
}

async function createServer(token: string, tenantId: string, name: string) {
  await waitForEggSync(token);
  const res = await api('POST', `/tenants/${tenantId}/servers`, token, {
    name,
    eggId: TEST_EGG.id,
    memoryMb: 512,
    diskMb: 512,
    cpuPercent: 100,
    location: LOCATION.slug,
  });
  const created = await expectJson<{ id: string; pteroServerId: number; name: string }>(res, 200);
  const panelServer = panel.state.servers.find((s) => s.id === Number(created.pteroServerId));
  if (!panelServer) throw new Error('Server missing from fake panel state');
  return { serverId: created.id, pteroServerId: Number(created.pteroServerId), panelServer };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Server backups routes', () => {
  test('list, create, limit, download, and delete backups', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Backups Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/backups`;

    const emptyList = await expectJson<{ items: BackupItem[] }>(await api('GET', base, token), 200);
    expect(emptyList.items).toEqual([]);

    const created = await expectJson<BackupItem>(await api('POST', base, token, { name: 'First backup' }), 202);
    expect(created.name).toBe('First backup');
    expect(created.status).toBe('completed');
    expect(created.sizeBytes).toBe(1024);
    expect(created.checksumSha256).toBe('a'.repeat(64));
    expect(created.completedAt).not.toBeNull();
    expect(panelServer.backups.length).toBe(1);

    panelServer.backups.push({
      uuid: crypto.randomUUID(),
      name: '[SNAPSHOT] daily',
      sha256: null,
      bytes: 99,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
    const filtered = await expectJson<{ items: BackupItem[] }>(await api('GET', base, token), 200);
    expect(filtered.items.length).toBe(2);
    expect(filtered.items[0].id).toBe(created.id);
    expect(filtered.items[1].name).toBe('[SNAPSHOT] daily');

    const download = await expectJson<{ url: string }>(await api('POST', `${base}/${created.id}/download`, token), 200);
    expect(download.url).toBe(`https://wings.fake.invalid/download/backup?token=${created.id}`);

    const pendingUuid = crypto.randomUUID();
    panelServer.backups.push({
      uuid: pendingUuid,
      name: 'Still processing',
      sha256: null,
      bytes: 0,
      createdAt: new Date().toISOString(),
      completedAt: null,
    });
    const notReady = await expectJson<ErrorResponse>(await api('POST', `${base}/${pendingUuid}/download`, token), 409);
    expect(notReady.error).toBe('Backup not ready');

    await expectJson<BackupItem>(await api('POST', base, token, { name: 'Second backup' }), 202);
    const overLimit = await expectJson<ErrorResponse>(await api('POST', base, token, { name: 'Third backup' }), 400);
    expect(overLimit.error).toContain('Backup limit reached');

    const deleted = await expectJson<{ ok: boolean }>(await api('DELETE', `${base}/${created.id}`, token), 200);
    expect(deleted.ok).toBe(true);
    expect(panelServer.backups.some((b) => b.uuid === created.id)).toBe(false);

    const third = await expectJson<BackupItem>(await api('POST', base, token, {}), 202);
    expect(third.name).toBe(`Backup ${panelServer.backups.length}`);

    const missingDelete = await expectJson<ErrorResponse>(
      await api('DELETE', `${base}/${crypto.randomUUID()}`, token),
      502,
    );
    expect(missingDelete.error).toBe('Failed to delete backup');
  });

  test('backups on unknown server return 404', async () => {
    const { token, tenantId } = await registerUser();
    const res = await api('GET', `/tenants/${tenantId}/servers/${crypto.randomUUID()}/backups`, token);
    const body = await expectJson<ErrorResponse>(res, 404);
    expect(body.error).toBe('Server not found');
  });

  test('backups require authentication', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId } = await createServer(token, tenantId, 'Backups Auth Server');
    const res = await api('GET', `/tenants/${tenantId}/servers/${serverId}/backups`);
    expect(res.status).toBe(403);
  });
});

describe('Offsite snapshot configuration', () => {
  test('does not accept new snapshots without independent offsite storage', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId } = await createServer(token, tenantId, 'Snapshot Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/snapshots`;
    const initial = await expectJson<{ configured: boolean; limit: number; used: number; items: unknown[] }>(
      await api('GET', base, token),
      200,
    );
    expect(initial.configured).toBe(false);
    expect(initial.limit).toBe(3);
    expect(initial.used).toBe(0);
    await expectJson(await api('POST', base, token), 503);
  });
});

describe('Server schedules routes', () => {
  test('schedule CRUD and task lifecycle', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Schedules Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/schedules`;

    const emptyList = await expectJson<{ items: ScheduleItem[] }>(await api('GET', base, token), 200);
    expect(emptyList.items).toEqual([]);

    const created = await expectJson<ScheduleItem>(
      await api('POST', base, token, {
        name: 'Nightly restart',
        minute: '0',
        hour: '4',
        day_of_month: '*',
        month: '*',
        day_of_week: '*',
      }),
      200,
    );
    expect(created.id).toBeGreaterThan(0);
    expect(created.name).toBe('Nightly restart');
    expect(created.cron).toEqual({ minute: '0', hour: '4', dayOfMonth: '*', month: '*', dayOfWeek: '*' });
    expect(created.isActive).toBe(true);
    expect(created.tasks).toEqual([]);
    expect(panelServer.schedules.length).toBe(1);

    const badCron = await expectJson<ErrorResponse>(
      await api('POST', base, token, {
        name: 'Bad',
        minute: 'every',
        hour: '*',
        day_of_month: '*',
        month: '*',
        day_of_week: '*',
      }),
      400,
    );
    expect(badCron.error).toContain('Invalid cron syntax for minute');

    const missingFields = await expectJson<ErrorResponse>(await api('POST', base, token, { name: 'No cron' }), 400);
    expect(missingFields.error).toContain('Missing required fields');

    const list = await expectJson<{ items: ScheduleItem[] }>(await api('GET', base, token), 200);
    expect(list.items.length).toBe(1);
    expect(list.items[0].id).toBe(created.id);

    const fetched = await expectJson<ScheduleItem>(await api('GET', `${base}/${created.id}`, token), 200);
    expect(fetched.name).toBe('Nightly restart');
    expect(fetched.nextRunAt).toBe('2027-01-01T00:00:00+00:00');

    const badId = await expectJson<ErrorResponse>(await api('GET', `${base}/abc`, token), 400);
    expect(badId.error).toBe('Invalid schedule id');

    const updated = await expectJson<ScheduleItem>(
      await api('PATCH', `${base}/${created.id}`, token, {
        name: 'Weekly restart',
        minute: '30',
        hour: '6',
        dayOfMonth: '*',
        month: '*',
        dayOfWeek: '1',
        is_active: false,
      }),
      200,
    );
    expect(updated.name).toBe('Weekly restart');
    expect(updated.cron.dayOfWeek).toBe('1');
    expect(updated.isActive).toBe(false);
    expect(panelServer.schedules[0].name).toBe('Weekly restart');
    expect(panelServer.schedules[0].isActive).toBe(false);

    const task = await expectJson<TaskItem>(
      await api('POST', `${base}/${created.id}/tasks`, token, {
        action: 'command',
        payload: 'say restarting',
        time_offset: 30,
      }),
      200,
    );
    expect(task.id).toBeGreaterThan(0);
    expect(task.action).toBe('command');
    expect(task.payload).toBe('say restarting');
    expect(task.timeOffset).toBe(30);
    expect(task.sequenceId).toBe(1);

    const secondTask = await expectJson<TaskItem>(
      await api('POST', `${base}/${created.id}/tasks`, token, { action: 'power', payload: 'restart' }),
      200,
    );
    expect(secondTask.sequenceId).toBe(2);

    const withTasks = await expectJson<ScheduleItem>(await api('GET', `${base}/${created.id}`, token), 200);
    expect(withTasks.tasks.length).toBe(2);
    expect(withTasks.tasks.map((t) => t.action)).toEqual(['command', 'power']);

    const missingTaskFields = await expectJson<ErrorResponse>(
      await api('POST', `${base}/${created.id}/tasks`, token, { payload: 'x' }),
      400,
    );
    expect(missingTaskFields.error).toBe('Missing required fields');

    const updatedTask = await expectJson<TaskItem>(
      await api('POST', `${base}/${created.id}/tasks/${task.id}`, token, {
        action: 'backup',
        payload: 'pre-restart',
        time_offset: 0,
      }),
      200,
    );
    expect(updatedTask.id).toBe(task.id);
    expect(updatedTask.action).toBe('backup');
    expect(updatedTask.payload).toBe('pre-restart');
    expect(updatedTask.timeOffset).toBe(0);

    const taskDeleted = await expectJson<{ ok: boolean }>(
      await api('DELETE', `${base}/${created.id}/tasks/${secondTask.id}`, token),
      200,
    );
    expect(taskDeleted.ok).toBe(true);
    expect(panelServer.schedules[0].tasks.length).toBe(1);

    const scheduleDeleted = await expectJson<{ ok: boolean }>(await api('DELETE', `${base}/${created.id}`, token), 200);
    expect(scheduleDeleted.ok).toBe(true);
    expect(panelServer.schedules.length).toBe(0);

    const deleteMissing = await expectJson<ErrorResponse>(await api('DELETE', `${base}/9999`, token), 502);
    expect(deleteMissing.error).toBe('Failed to delete schedule');
  });
});

describe('Server network routes', () => {
  test('allocations list, create, set primary, and delete', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Network Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/network/allocations`;
    await testDb`UPDATE tenants SET creditsCents = 10000 WHERE id = ${tenantId}`;

    const initial = await expectJson<{ items: AllocationItem[] }>(await api('GET', base, token), 200);
    expect(initial.items.length).toBe(1);
    const primary = initial.items[0];
    expect(primary.isPrimary).toBe(true);
    expect(primary.ip).toBe('10.0.0.5');
    expect(primary.ipAlias).toBe('game.fake.host');
    expect(primary.displayHost).toBe('game.fake.host');
    expect(primary.displayAddress).toBe(`game.fake.host:${primary.port}`);

    const capped = await expectJson<ErrorResponse>(await api('POST', base, token), 409);
    expect(capped.error).toContain('Allocation limit reached');
    await expectJson(await api('POST', `/tenants/${tenantId}/store/allocation-slots`, token, { quantity: 1 }), 200);
    await expectJson(
      await api('PATCH', `/tenants/${tenantId}/servers/${serverId}/network/slots`, token, { assigned: 1 }),
      200,
    );
    const afterCreate = await expectJson<{ items: AllocationItem[] }>(await api('POST', base, token), 201);
    expect(afterCreate.items.length).toBe(2);
    const added = afterCreate.items.find((item) => item.id !== primary.id);
    if (!added) throw new Error('Expected a newly created allocation in the list');
    expect(added.isPrimary).toBe(false);
    expect(added.notes).toBeNull();
    expect(panelServer.allocations.length).toBe(2);

    const afterPrimary = await expectJson<{ items: AllocationItem[] }>(
      await api('POST', `${base}/${added.id}/primary`, token),
      200,
    );
    expect(afterPrimary.items.find((item) => item.id === added.id)?.isPrimary).toBe(true);
    expect(afterPrimary.items.find((item) => item.id === primary.id)?.isPrimary).toBe(false);

    const badPrimary = await expectJson<ErrorResponse>(await api('POST', `${base}/abc/primary`, token), 400);
    expect(badPrimary.error).toBe('Invalid allocation id');

    const unknownPrimary = await expectJson<ErrorResponse>(await api('POST', `${base}/424242/primary`, token), 502);
    expect(unknownPrimary.error).toBe('Failed to set primary allocation');

    const primaryDelete = await expectJson<ErrorResponse>(await api('DELETE', `${base}/${added.id}`, token), 502);
    expect(primaryDelete.error).toBe('Failed to delete allocation');

    const afterDelete = await expectJson<{ items: AllocationItem[] }>(
      await api('DELETE', `${base}/${primary.id}`, token),
      200,
    );
    expect(afterDelete.items.length).toBe(1);
    expect(afterDelete.items[0].id).toBe(added.id);
    expect(afterDelete.items[0].isPrimary).toBe(true);
    expect(panelServer.allocations.length).toBe(1);

    const badDelete = await expectJson<ErrorResponse>(await api('DELETE', `${base}/0`, token), 400);
    expect(badDelete.error).toBe('Invalid allocation id');
  });
});

describe('Server startup routes', () => {
  test('returns panel validation details without turning them into a gateway error', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Invalid Startup Server');
    panelServer.startupValidationError = true;
    const result = await expectJson<ErrorResponse>(
      await api('PATCH', `/tenants/${tenantId}/servers/${serverId}/startup`, token, {
        variables: [{ key: 'SERVER_JARFILE', value: 'invalid file name' }],
      }),
      422,
    );
    expect(result.error).toBe('The Jar File variable format is invalid.');
  });
  test('GET exposes only visible variables', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Startup Read Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/startup`;
    // Panel container env carries the hidden value; the response must not
    panelServer.environment[HIDDEN_VAR_KEY] = 'sekrit-live';

    const startup = await expectJson<StartupResponse>(await api('GET', base, token), 200);
    expect(startup.environment[HIDDEN_VAR_KEY]).toBeUndefined();
    expect(Object.values(startup.environment)).not.toContain('sekrit-live');
    expect(startup.server.id).toBe(serverId);
    expect(startup.startup).toBe(TEST_EGG.startup);
    expect(startup.dockerImage).toBe(TEST_EGG.dockerImage);
    expect(startup.egg.id).toBe(TEST_EGG.id);
    expect(startup.egg.name).toBe(TEST_EGG.name);

    expect(startup.variables.map((v) => v.key)).toEqual(['MAX_PLAYERS', 'SERVER_JARFILE']);
    expect(startup.variables.find((v) => v.key === HIDDEN_VAR_KEY)).toBeUndefined();
    const jarfile = startup.variables.find((v) => v.key === 'SERVER_JARFILE');
    expect(jarfile?.value).toBe('server.jar');
    expect(jarfile?.defaultValue).toBe('server.jar');
    expect(jarfile?.name).toBe('Server Jar File');
    expect(jarfile?.isEditable).toBe(true);
    const maxPlayers = startup.variables.find((v) => v.key === 'MAX_PLAYERS');
    expect(maxPlayers?.value).toBe('20');
  });

  test('PATCH updates visible variables and preserves hidden panel variables', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Startup Write Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/startup`;

    const noChanges = await expectJson<ErrorResponse>(await api('PATCH', base, token, {}), 400);
    expect(noChanges.error).toBe('No changes provided');

    const updated = await expectJson<StartupResponse>(
      await api('PATCH', base, token, {
        startup: 'java -Xmx2G -jar {{SERVER_JARFILE}}',
        dockerImage: 'ghcr.io/fake/paper:21',
        variables: [
          { key: 'SERVER_JARFILE', value: 'custom.jar' },
          { key: 'MAX_PLAYERS', value: '64' },
        ],
      }),
      200,
    );
    expect(updated.startup).toBe('java -Xmx2G -jar {{SERVER_JARFILE}}');
    expect(updated.dockerImage).toBe('ghcr.io/fake/paper:21');
    expect(updated.variables.find((v) => v.key === 'SERVER_JARFILE')?.value).toBe('custom.jar');
    expect(updated.variables.find((v) => v.key === 'MAX_PLAYERS')?.value).toBe('64');

    expect(panelServer.startup).toBe('java -Xmx2G -jar {{SERVER_JARFILE}}');
    expect(panelServer.dockerImage).toBe('ghcr.io/fake/paper:21');
    expect(panelServer.environment['SERVER_JARFILE']).toBe('custom.jar');
    expect(panelServer.environment['MAX_PLAYERS']).toBe('64');
    // Hidden (user_viewable=false) variable is written back with its panel
    // value rather than dropped from the environment payload.
    expect(panelServer.environment[HIDDEN_VAR_KEY]).toBe(HIDDEN_VAR_DEFAULT);

    const patchBody = panelServer.lastStartupPatch;
    expect(patchBody).not.toBeNull();
    expect(patchBody?.egg).toBe(TEST_EGG.id);
    expect(patchBody?.skip_scripts).toBe(false);
  });
});

describe('Server settings routes', () => {
  test('GET settings returns panel details with tenant sftp username', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, pteroServerId, panelServer } = await createServer(token, tenantId, 'Settings Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/settings`;

    const settings = await expectJson<SettingsResponse>(await api('GET', base, token), 200);
    expect(settings.id).toBe(serverId);
    expect(settings.name).toBe('Settings Server');
    expect(settings.description).toBe('');
    expect(settings.pteroServerId).toBe(pteroServerId);
    expect(settings.identifier).toBe(panelServer.identifier);
    expect(settings.sftp.host).toBe('127.0.0.1');
    expect(settings.sftp.port).toBe(2022);
    expect(settings.sftp.url).toBe('sftp://127.0.0.1:2022');
    expect(settings.sftp.username).toBe(`tenant_${tenantId.slice(0, 8)}.${panelServer.identifier}`);
    expect(settings.node.name).toBe('fake-node-01');
    expect(settings.node.fqdn).toBe('node01.fake.host');
  });

  test('PATCH renames the server and updates the description', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Rename Me');
    const base = `/tenants/${tenantId}/servers/${serverId}/settings`;

    const noChanges = await expectJson<ErrorResponse>(await api('PATCH', base, token, {}), 400);
    expect(noChanges.error).toBe('No changes provided');

    const renamed = await expectJson<SettingsResponse>(
      await api('PATCH', base, token, { name: 'Renamed Server' }),
      200,
    );
    expect(renamed.name).toBe('Renamed Server');
    expect(panelServer.name).toBe('Renamed Server');
    expect(typeof panelServer.lastDetailsPatch?.user).toBe('number');

    const described = await expectJson<SettingsResponse>(
      await api('PATCH', base, token, { description: 'My server' }),
      200,
    );
    expect(described.name).toBe('Renamed Server');
    expect(described.description).toBe('My server');
    expect(panelServer.description).toBe('My server');

    const list = await expectJson<{ items: Array<{ id: string; name: string }> }>(
      await api('GET', `/tenants/${tenantId}/servers`, token),
      200,
    );
    expect(list.items.find((item) => item.id === serverId)?.name).toBe('Renamed Server');
  });
});

describe('Server lifecycle routes', () => {
  test('details report a server that is still installing as a conflict', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Installing Server');
    panelServer.allocationsUnavailable = true;
    const result = await expectJson<ErrorResponse>(
      await api('GET', `/tenants/${tenantId}/servers/${serverId}/details`, token),
      409,
    );
    expect(result.error).toContain('not ready yet');
  });
  test('power actions forward valid signals and reject invalid ones', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Power Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/power`;

    for (const signal of ['start', 'stop', 'restart', 'kill']) {
      const ok = await expectJson<{ ok: boolean }>(await api('POST', base, token, { signal }), 200);
      expect(ok.ok).toBe(true);
    }
    expect(panelServer.powerSignals).toEqual(['start', 'stop', 'restart', 'kill']);

    const upperCased = await expectJson<{ ok: boolean }>(await api('POST', base, token, { signal: 'START' }), 200);
    expect(upperCased.ok).toBe(true);
    expect(panelServer.powerSignals.at(-1)).toBe('start');

    const invalid = await expectJson<ErrorResponse>(await api('POST', base, token, { signal: 'explode' }), 400);
    expect(invalid.error).toBe('Invalid signal');

    const missing = await expectJson<ErrorResponse>(await api('POST', base, token, {}), 400);
    expect(missing.error).toBe('Invalid signal');

    const unknownServer = await expectJson<ErrorResponse>(
      await api('POST', `/tenants/${tenantId}/servers/${crypto.randomUUID()}/power`, token, { signal: 'start' }),
      404,
    );
    expect(unknownServer.error).toBe('Server not found');
  });

  test('reinstall triggers a panel reinstall', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Reinstall Server');

    const res = await expectJson<{ ok: boolean }>(
      await api('POST', `/tenants/${tenantId}/servers/${serverId}/settings/reinstall`, token),
      200,
    );
    expect(res.ok).toBe(true);
    expect(panelServer.reinstalls).toBe(1);
  });

  test('reinstall reports a busy server as a conflict', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Busy Server');
    panelServer.reinstallBlocked = true;

    const result = await expectJson<ErrorResponse>(
      await api('POST', `/tenants/${tenantId}/servers/${serverId}/settings/reinstall`, token),
      409,
    );
    expect(result.error).toContain('server is busy');
    expect(panelServer.reinstalls).toBe(0);
  });
});

describe('Server activity routes', () => {
  test('lists activity with context and strips ip for non-admins', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId } = await createServer(token, tenantId, 'Activity Server');

    await expectJson<{ ok: boolean }>(
      await api('POST', `/tenants/${tenantId}/servers/${serverId}/power`, token, { signal: 'start' }),
      200,
    );

    const activity = await expectJson<{ items: ActivityItem[] }>(
      await api('GET', `/tenants/${tenantId}/servers/${serverId}/activity`, token),
      200,
    );
    expect(activity.items.some((item) => item.action === 'server:create')).toBe(true);
    const entry = activity.items.find((item) => item.action === 'server:power.start')!;
    expect(entry.action).toBe('server:power.start');
    expect(entry.description).toBe('Power signal start sent');
    expect(entry.occurredAt).toBeDefined();
    expect(entry.ip).toBeNull();
    expect(entry.context).toEqual({ signal: 'start' });
  });
});

describe('Server resources routes', () => {
  test('PATCH updates panel build and local row within package limits', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId, panelServer } = await createServer(token, tenantId, 'Resources Server');
    const base = `/tenants/${tenantId}/servers/${serverId}/resources`;

    const updated = await expectJson<{ memoryMb: number; diskMb: number; cpuPercent: number }>(
      await api('PATCH', base, token, { memoryMb: 1024, diskMb: 2048, cpuPercent: 120 }),
      200,
    );
    expect(updated).toEqual({ memoryMb: 1024, diskMb: 2048, cpuPercent: 120 });
    expect(panelServer.limits.memory).toBe(1024);
    expect(panelServer.limits.disk).toBe(2048);
    expect(panelServer.limits.cpu).toBe(120);

    const buildPatch = panelServer.lastBuildPatch;
    expect(buildPatch).not.toBeNull();
    expect(buildPatch?.allocation).toBe(panelServer.allocations[0].id);
    expect(buildPatch?.feature_limits).toEqual({ databases: 0, allocations: 1, backups: 6 });

    const list = await expectJson<{
      items: Array<{ id: string; memoryMb: number; diskMb: number; cpuPercent: number }>;
    }>(await api('GET', `/tenants/${tenantId}/servers`, token), 200);
    const row = list.items.find((item) => item.id === serverId);
    expect(row?.memoryMb).toBe(1024);
    expect(row?.diskMb).toBe(2048);
    expect(row?.cpuPercent).toBe(120);

    const invalid = await expectJson<ErrorResponse>(
      await api('PATCH', base, token, { memoryMb: 0, diskMb: 2048, cpuPercent: 120 }),
      400,
    );
    expect(invalid.error).toBe('Invalid payload');

    const tooLarge = await expectJson<ErrorResponse>(
      await api('PATCH', base, token, { memoryMb: 999999, diskMb: 2048, cpuPercent: 120 }),
      400,
    );
    expect(tooLarge.error).toBe('Insufficient resources');
  });
});

describe('Server file uploads', () => {
  test('signed Wings URL retains its token and targets the requested subdirectory', async () => {
    const { token, tenantId } = await registerUser();
    const { serverId } = await createServer(token, tenantId, 'Upload Server');
    const response = await expectJson<{ url: string }>(
      await api('POST', `/tenants/${tenantId}/servers/${serverId}/files/uploads/url`, token, {
        directory: '/plugins/icons',
      }),
      200,
    );
    const uploadUrl = new URL(response.url);
    expect(uploadUrl.pathname).toBe('/upload/file');
    expect(uploadUrl.searchParams.get('token')).toBe('signed-test-token');
    expect(uploadUrl.searchParams.get('directory')).toBe('/plugins/icons');
  });
});
