import type { AuditAction, AuditActorType, AuditLogRecord } from '../../types/index';
import type { HeliaDBClient } from '../db/index';
import { randomUUID } from 'node:crypto';

interface AuditLogMeta {
  tenantId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AuditLogWithActor extends AuditLogRecord {
  actorEmail: string | null;
  actorUsername: string | null;
}

export interface AuditService {
  log(userId: string, action: AuditAction, actorType: AuditActorType, meta?: AuditLogMeta): Promise<void>;
  listForUser(userId: string, page: number, pageSize: number): Promise<{ items: AuditLogWithActor[]; total: number }>;
  listForTenant(
    tenantId: string,
    page: number,
    pageSize: number,
  ): Promise<{ items: AuditLogWithActor[]; total: number }>;
}

/** Row inserted into `audit_logs` (metadata is pre-serialized for sqlite). */
type AuditInsertRow = {
  id: string;
  userId: string;
  tenantId: string | null;
  action: AuditAction;
  actorType: AuditActorType;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | string | null;
};

/**
 * `audit_logs` row joined with the actor's `users` row.
 * sqlite stores `metadata` as JSON text and `createdAt` as text;
 * postgres/mysql drivers may hydrate them as object/Date respectively.
 */
interface AuditLogJoinRow {
  id: string;
  userId: string;
  tenantId: string | null;
  action: AuditAction;
  actorType: AuditActorType;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | string | null;
  createdAt: string | Date;
  actorUsername: string | null;
  actorEmail: string | null;
}

/**
 * Create an AuditService backed by the provided DB client.
 * The implementation stores audit events in `audit_logs` and
 * serializes metadata for sqlite adapters.
 */
export function createAuditService(
  db: { client: HeliaDBClient },
  adapter: 'postgres' | 'mysql' | 'sqlite',
): AuditService {
  const { client } = db;
  return {
    async log(userId, action, actorType, meta) {
      const id =
        typeof randomUUID === 'function' ? randomUUID() : String(Date.now()) + Math.random().toString().slice(2);
      const payload: AuditInsertRow = {
        id,
        userId,
        tenantId: meta?.tenantId ?? null,
        action,
        actorType,
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
        metadata: meta?.metadata ?? null,
      };
      if (adapter === 'sqlite') {
        if (payload.metadata && typeof payload.metadata !== 'string') {
          payload.metadata = JSON.stringify(payload.metadata);
        }
      }
      const [actor] = await client`SELECT id FROM users WHERE id = ${userId}`;
      if (!actor) {
        await client`INSERT INTO security_events ${client([payload])}`;
        return;
      }
      if (payload.tenantId) {
        const [tenant] = await client`SELECT id FROM tenants WHERE id = ${payload.tenantId}`;
        if (!tenant) payload.tenantId = null;
      }
      await client`INSERT INTO audit_logs ${client([payload])}`;
    },
    async listForUser(userId, page, pageSize) {
      const offset = (page - 1) * pageSize;
      const [rows, [countRow]] = await Promise.all([
        client`SELECT l.id, l.userId, l.tenantId, l.action, l.actorType, l.ip, l.userAgent, l.metadata, l.createdAt, u.username as actorUsername, u.email as actorEmail FROM audit_logs l LEFT JOIN users u ON u.id = l.userId WHERE l.userId = ${userId} ORDER BY l.createdAt DESC LIMIT ${pageSize} OFFSET ${offset}` as Promise<
          AuditLogJoinRow[]
        >,
        client`SELECT COUNT(*) as count FROM audit_logs WHERE userId = ${userId}` as Promise<Array<{ count: number }>>,
      ]);
      return {
        items: rows.map(mapRow(adapter)),
        total: Number(countRow.count) || 0,
      };
    },
    async listForTenant(tenantId, page, pageSize) {
      const offset = (page - 1) * pageSize;
      const [rows, [countRow]] = await Promise.all([
        client`SELECT l.id, l.userId, l.tenantId, l.action, l.actorType, l.ip, l.userAgent, l.metadata, l.createdAt, u.username as actorUsername, u.email as actorEmail FROM audit_logs l LEFT JOIN users u ON u.id = l.userId WHERE l.tenantId = ${tenantId} ORDER BY l.createdAt DESC LIMIT ${pageSize} OFFSET ${offset}` as Promise<
          AuditLogJoinRow[]
        >,
        client`SELECT COUNT(*) as count FROM audit_logs WHERE tenantId = ${tenantId}` as Promise<
          Array<{ count: number }>
        >,
      ]);
      return {
        items: rows.map(mapRow(adapter)),
        total: Number(countRow.count) || 0,
      };
    },
  };
}

function mapRow(adapter: 'postgres' | 'mysql' | 'sqlite') {
  return (row: AuditLogJoinRow): AuditLogWithActor => ({
    id: row.id,
    userId: row.userId,
    tenantId: row.tenantId,
    action: row.action,
    actorType: row.actorType,
    ip: row.ip ?? null,
    userAgent: row.userAgent ?? null,
    metadata:
      adapter === 'sqlite' && typeof row.metadata === 'string'
        ? safeParse(row.metadata)
        : ((row.metadata ?? null) as Record<string, unknown> | null),
    createdAt: row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt),
    actorEmail: row.actorEmail ?? null,
    actorUsername: row.actorUsername ?? null,
  });
}

function safeParse(input: string): Record<string, unknown> | null {
  try {
    return JSON.parse(input) as Record<string, unknown>;
  } catch (err) {
    console.warn('[Audit] Failed to parse metadata JSON:', (err as Error).message);
    return null;
  }
}
