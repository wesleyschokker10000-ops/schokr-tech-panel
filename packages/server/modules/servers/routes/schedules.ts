/**
 * Schedule management routes
 */
import { Hono } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { requireMember } from '../../../lib/servers/auth';
import { createScheduleSchema, scheduleTaskSchema, updateScheduleSchema } from '../../../lib/servers/schemas';
import { getTenantServer } from '../../../lib/servers/queries';

const router = new Hono<AppEnv>();

type ScheduleResponse = Awaited<ReturnType<AppEnv['Variables']['ptero']['getServerSchedule']>>;

function mapSchedule(s: ScheduleResponse) {
  return {
    id: s.id,
    name: s.name,
    cron: s.cron,
    isActive: s.isActive,
    isProcessing: s.isProcessing,
    lastRunAt: s.lastRunAt,
    nextRunAt: s.nextRunAt,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    tasks: s.tasks,
  };
}

router.get('/:tenantId/servers/:id/schedules', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  try {
    const list = await ptero.listServerSchedules(srv.pteroIdentifier);
    const items = list.map(mapSchedule);
    return c.json({ items });
  } catch (error) {
    console.error('[Server Schedules List Error]:', error);
    return c.json({ error: 'Failed to list schedules' }, 502);
  }
});

router.post('/:tenantId/servers/:id/schedules', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);

  const parsed = createScheduleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid cron syntax' }, 400);

  try {
    const created = await ptero.createServerSchedule(srv.pteroIdentifier, parsed.data);
    return c.json(mapSchedule(created));
  } catch (error) {
    console.error('[Server Schedule Create Error]:', error);
    return c.json({ error: 'Failed to create schedule' }, 502);
  }
});

router.get('/:tenantId/servers/:id/schedules/:scheduleId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
    return c.json({ error: 'Invalid schedule id' }, 400);
  }

  try {
    const s = await ptero.getServerSchedule(srv.pteroIdentifier, scheduleId);
    return c.json(mapSchedule(s));
  } catch (error) {
    console.error('[Server Schedule Get Error]:', error);
    return c.json({ error: 'Failed to load schedule' }, 502);
  }
});

router.patch('/:tenantId/servers/:id/schedules/:scheduleId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
    return c.json({ error: 'Invalid schedule id' }, 400);
  }

  const parsed = updateScheduleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Missing required fields' }, 400);

  try {
    const updated = await ptero.updateServerSchedule(srv.pteroIdentifier, scheduleId, parsed.data);
    return c.json(mapSchedule(updated));
  } catch (error) {
    console.error('[Server Schedule Update Error]:', error);
    return c.json({ error: 'Failed to update schedule' }, 502);
  }
});

router.delete('/:tenantId/servers/:id/schedules/:scheduleId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
    return c.json({ error: 'Invalid schedule id' }, 400);
  }

  try {
    await ptero.deleteServerSchedule(srv.pteroIdentifier, scheduleId);
    return c.json({ ok: true });
  } catch (error) {
    console.error('[Server Schedule Delete Error]:', error);
    return c.json({ error: 'Failed to delete schedule' }, 502);
  }
});

router.post('/:tenantId/servers/:id/schedules/:scheduleId/tasks', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0) {
    return c.json({ error: 'Invalid schedule id' }, 400);
  }

  const parsed = scheduleTaskSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Missing required fields' }, 400);

  try {
    const task = await ptero.createServerScheduleTask(srv.pteroIdentifier, scheduleId, parsed.data);
    return c.json(task);
  } catch (error) {
    console.error('[Server Schedule Task Create Error]:', error);
    return c.json({ error: 'Failed to create task' }, 502);
  }
});

router.post('/:tenantId/servers/:id/schedules/:scheduleId/tasks/:taskId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const taskId = Number(c.req.param('taskId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0 || !Number.isFinite(taskId) || taskId <= 0) {
    return c.json({ error: 'Invalid ids' }, 400);
  }

  const parsed = scheduleTaskSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Missing required fields' }, 400);

  try {
    const task = await ptero.updateServerScheduleTask(srv.pteroIdentifier, scheduleId, taskId, parsed.data);
    return c.json(task);
  } catch (error) {
    console.error('[Server Schedule Task Update Error]:', error);
    return c.json({ error: 'Failed to update task' }, 502);
  }
});

router.delete('/:tenantId/servers/:id/schedules/:scheduleId/tasks/:taskId', async (c) => {
  const { client } = c.get('db');
  const ptero = c.get('ptero');
  const tenantId = c.req.param('tenantId');
  const r = await requireMember(c, tenantId);
  if (!r) return c.json({ error: 'Forbidden' }, 403);

  const id = c.req.param('id');
  const scheduleId = Number(c.req.param('scheduleId'));
  const taskId = Number(c.req.param('taskId'));
  const srv = await getTenantServer(client, tenantId, id);
  if (!srv) return c.json({ error: 'Server not found' }, 404);
  if (!Number.isFinite(scheduleId) || scheduleId <= 0 || !Number.isFinite(taskId) || taskId <= 0) {
    return c.json({ error: 'Invalid ids' }, 400);
  }

  try {
    await ptero.deleteServerScheduleTask(srv.pteroIdentifier, scheduleId, taskId);
    return c.json({ ok: true });
  } catch (error) {
    console.error('[Server Schedule Task Delete Error]:', error);
    return c.json({ error: 'Failed to delete task' }, 502);
  }
});

export default router;
