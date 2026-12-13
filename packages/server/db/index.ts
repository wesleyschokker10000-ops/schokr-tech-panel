import { SQL, sql } from 'bun';
import { isolateSqliteClient } from './sqlite';
import { resolve, dirname } from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import type { ServerConfig } from '../../types/index';
import YAML from 'yaml';

export type HeliaDBClient = typeof sql;

export interface HeliaDB {
  client: HeliaDBClient;
  adapter: 'postgres' | 'mysql' | 'sqlite';
  migrate: () => Promise<void>;
}

interface SchemaColumn {
  name: string;
  type: string;
  primaryKey?: boolean;
  unique?: boolean;
  notNull?: boolean;
  default?: string | number | boolean | null;
  references?: { table: string; column: string; onDelete?: 'CASCADE' | 'SET NULL' | 'RESTRICT' };
}

interface SchemaTable {
  name: string;
  columns: SchemaColumn[];
  indexes?: { name?: string; columns: string[]; unique?: boolean }[];
}

interface SchemaSpec {
  tables: SchemaTable[];
}

export async function createHeliaDB(cfg: ServerConfig): Promise<HeliaDB> {
  const url = cfg.database.url;
  // Ensure sqlite directory exists if used
  if (url.startsWith('sqlite://') || url.startsWith('file://')) {
    const pathPart = url.replace('sqlite://', '').replace('file://', '');
    if (pathPart !== ':memory:') {
      const abs = resolve(process.cwd(), pathPart);
      const dir = dirname(abs);
      await mkdir(dir, { recursive: true }).catch(() => {});
    }
  }

  const nativeClient = new SQL(url);

  const adapter: HeliaDB['adapter'] = url.startsWith('mysql')
    ? 'mysql'
    : url.startsWith('sqlite') || url.startsWith('file:') || url.startsWith('file://') || url === ':memory:'
      ? 'sqlite'
      : 'postgres';
  const client = adapter === 'sqlite' ? isolateSqliteClient(nativeClient) : nativeClient;

  async function migrate() {
    const schemaPath = new URL('../schema.yml', import.meta.url);
    let spec: SchemaSpec | null = null;
    try {
      const file = await readFile(schemaPath, 'utf8');
      spec = YAML.parse(file) as SchemaSpec;
    } catch {
      console.warn('[HeliaDB] No schema.yml found. Skipping automatic migrations.');
      return;
    }

    if (!spec?.tables?.length) return;

    const runRaw = async (statement: string): Promise<unknown> => {
      const rawClient = client as unknown as {
        unsafe?: (statement: string) => Promise<unknown>;
        execute?: (statement: string) => Promise<unknown>;
        query?: (statement: string) => Promise<unknown>;
      };
      if (typeof rawClient.unsafe === 'function') {
        return await rawClient.unsafe(statement);
      }
      if (typeof rawClient.execute === 'function') {
        return await rawClient.execute(statement);
      }
      if (typeof rawClient.query === 'function') {
        return await rawClient.query(statement);
      }
      // Last resort: try using a template literal with .simple()
      try {
        const taggedCall = client as unknown as (parts: string[]) => { simple(): Promise<unknown> };
        return await taggedCall([statement]).simple();
      } catch (err) {
        throw new Error('No supported raw execution method for Bun.SQL in this environment', { cause: err });
      }
    };

    for (const table of spec.tables) {
      const createSQL = buildCreateTableSQL(adapter, table);
      await runRaw(createSQL);

      // Non-destructive migrations: add missing columns
      try {
        const existingColumnNames = await getExistingColumns(adapter, runRaw, table.name);
        const missing = table.columns.filter((c) => !existingColumnNames.has(c.name));
        for (const col of missing) {
          const addColSQL = buildAddColumnSQL(adapter, table.name, col);
          await runRaw(addColSQL);
        }
      } catch (err) {
        console.warn(`[HeliaDB] Column sync skipped for table ${table.name}:`, (err as Error).message);
      }

      if (table.indexes && table.indexes.length) {
        for (const idx of table.indexes) {
          const idxSQL = buildCreateIndexSQL(adapter, table.name, idx);
          await runRaw(idxSQL);
        }
      }
    }
    if (adapter === 'sqlite') {
      await runRaw('PRAGMA foreign_keys = ON');
      await runRaw('PRAGMA busy_timeout = 5000');
    }
  }

  return { client, adapter, migrate };
}

function mapType(adapter: HeliaDB['adapter'], t: string): string {
  const type = t.toLowerCase();
  const isPg = adapter === 'postgres';
  const isMy = adapter === 'mysql';
  const isSq = adapter === 'sqlite';
  if (['uuid', 'guid'].includes(type)) {
    return isPg ? 'uuid' : isMy ? 'char(36)' : 'text';
  }
  if (['string', 'varchar', 'text', 'longtext'].includes(type)) {
    return type === 'string' ? (isMy ? 'varchar(255)' : isPg ? 'varchar(255)' : 'text') : type;
  }
  if (['float', 'double', 'real'].includes(type)) return isPg ? 'double precision' : isMy ? 'double' : 'real';
  if (['int', 'integer'].includes(type)) return isSq ? 'integer' : 'integer';
  if (['bigint'].includes(type)) return isMy ? 'bigint' : isPg ? 'bigint' : 'integer';
  if (['boolean', 'bool'].includes(type)) return isMy ? 'boolean' : isPg ? 'boolean' : 'integer';
  if (['json', 'jsonb'].includes(type)) return isPg ? 'jsonb' : isMy ? 'json' : 'text';
  if (['datetime', 'timestamp', 'timestamptz'].includes(type)) return isPg ? 'timestamptz' : isMy ? 'datetime' : 'text';
  return 'text';
}

function quoteIdent(adapter: HeliaDB['adapter'], name: string): string {
  return adapter === 'mysql' ? `\`${name}\`` : `"${name}"`;
}

function renderColumnDef(adapter: HeliaDB['adapter'], col: SchemaColumn): string {
  const parts: string[] = [quoteIdent(adapter, col.name), mapType(adapter, col.type)];
  if (col.notNull) parts.push('NOT NULL');
  if (col.unique) parts.push('UNIQUE');
  if (col.default !== undefined && col.default !== null) {
    if (typeof col.default === 'string' && col.default.toLowerCase() === 'now') {
      parts.push('DEFAULT CURRENT_TIMESTAMP');
    } else {
      const val = typeof col.default === 'string' ? `'${col.default}'` : String(col.default);
      parts.push('DEFAULT ' + val);
    }
  }
  if (col.references) {
    const ref = col.references;
    const onDelete = ref.onDelete ? ` ON DELETE ${ref.onDelete}` : '';
    parts.push(`REFERENCES ${quoteIdent(adapter, ref.table)}(${quoteIdent(adapter, ref.column)})${onDelete}`);
  }
  return parts.join(' ');
}

function buildCreateTableSQL(adapter: HeliaDB['adapter'], table: SchemaTable): string {
  const columnSQL: string[] = [];
  const pkColumns: string[] = [];

  for (const col of table.columns) {
    columnSQL.push(renderColumnDef(adapter, col));
    if (col.primaryKey) pkColumns.push(col.name);
  }

  if (pkColumns.length) {
    columnSQL.push(`PRIMARY KEY (${pkColumns.map((c) => quoteIdent(adapter, c)).join(', ')})`);
  }

  const create = `CREATE TABLE IF NOT EXISTS ${quoteIdent(adapter, table.name)} (\n  ${columnSQL.join(',\n  ')}\n);`;
  return create;
}

async function getExistingColumns(
  adapter: HeliaDB['adapter'],
  runRaw: (sql: string) => Promise<unknown>,
  tableName: string,
): Promise<Set<string>> {
  const cols = new Set<string>();
  if (adapter === 'sqlite') {
    const rows = (await runRaw(`PRAGMA table_info("${tableName}")`)) as Array<{ name: string }>;
    for (const r of rows || []) if (r && r.name) cols.add(r.name);
    return cols;
  }
  if (adapter === 'postgres') {
    const rows = (await runRaw(
      `SELECT column_name as name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = '${tableName}'`,
    )) as Array<{ name: string }>;
    for (const r of rows || []) if (r && r.name) cols.add(r.name);
    return cols;
  }
  // mysql
  const rows = (await runRaw(
    `SELECT COLUMN_NAME as name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = '${tableName}'`,
  )) as Array<{ name: string }>;
  for (const r of rows || []) if (r && r.name) cols.add(r.name);
  return cols;
}

function buildAddColumnSQL(adapter: HeliaDB['adapter'], tableName: string, col: SchemaColumn): string {
  return `ALTER TABLE ${quoteIdent(adapter, tableName)} ADD COLUMN ${renderColumnDef(adapter, col)};`;
}

function buildCreateIndexSQL(
  adapter: HeliaDB['adapter'],
  table: string,
  idx: { name?: string; columns: string[]; unique?: boolean },
): string {
  const quoted = (name: string) =>
    adapter === 'mysql' ? `\`${name}\`` : adapter === 'postgres' ? `"${name}"` : `"${name}"`;
  const indexName = idx.name || `${table}_${idx.columns.join('_')}_idx`;
  const unique = idx.unique ? 'UNIQUE ' : '';
  return `CREATE ${unique}INDEX IF NOT EXISTS ${quoted(indexName)} ON ${quoted(table)} (${idx.columns
    .map((c) => quoted(c))
    .join(', ')});`;
}
