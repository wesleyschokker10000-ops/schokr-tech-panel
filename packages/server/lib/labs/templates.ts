import { randomUUID } from 'node:crypto';
import type { HeliaDBClient } from '../../db';
import type { LabTemplateRow } from './types';

export interface LabTemplateInput {
  name: string;
  descriptionMd?: string;
  eggId: number;
  startupVariables?: Record<string, string>;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId?: number | null;
  initialSnapshotId?: string | null;
  initialFiles?: Array<{ path: string; content: string }>;
  expiryDays?: number;
  checks?: Array<{ label: string; description?: string; sortOrder?: number }>;
}

export async function listLabTemplates(client: HeliaDBClient, tenantId: string): Promise<LabTemplateRow[]> {
  return (await client`
    SELECT * FROM lab_templates
    WHERE tenantId = ${tenantId} OR tenantId IS NULL
    ORDER BY isStarter DESC, name
  `) as LabTemplateRow[];
}

export async function getLabTemplate(
  client: HeliaDBClient,
  tenantId: string,
  templateId: string,
): Promise<LabTemplateRow | undefined> {
  const [row] = (await client`
    SELECT * FROM lab_templates
    WHERE id = ${templateId} AND (tenantId = ${tenantId} OR tenantId IS NULL)
    LIMIT 1
  `) as [LabTemplateRow?];
  return row;
}

export async function createLabTemplate(
  client: HeliaDBClient,
  tenantId: string,
  userId: string,
  input: LabTemplateInput,
): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  await client`INSERT INTO lab_templates ${client([
    {
      id,
      tenantId,
      name: input.name,
      descriptionMd: input.descriptionMd ?? null,
      eggId: input.eggId,
      startupVariables: JSON.stringify(input.startupVariables ?? {}),
      memoryMb: input.memoryMb,
      diskMb: input.diskMb,
      cpuPercent: input.cpuPercent,
      locationId: input.locationId ?? null,
      initialSnapshotId: input.initialSnapshotId ?? null,
      initialFiles: JSON.stringify(input.initialFiles ?? []),
      expiryDays: input.expiryDays ?? 30,
      isStarter: 0,
      isActive: 1,
      createdByUserId: userId,
      createdAt: now,
      updatedAt: now,
    },
  ])}`;
  if (input.checks?.length) await replaceChecks(client, id, input.checks);
  return id;
}

export async function updateLabTemplate(
  client: HeliaDBClient,
  tenantId: string,
  templateId: string,
  input: Partial<LabTemplateInput>,
): Promise<boolean> {
  const [existing] = (await client`
    SELECT id FROM lab_templates WHERE id = ${templateId} AND tenantId = ${tenantId} LIMIT 1
  `) as [{ id: string }?];
  if (!existing) return false;
  if (input.name !== undefined)
    await client`UPDATE lab_templates SET name = ${input.name} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.descriptionMd !== undefined)
    await client`UPDATE lab_templates SET descriptionMd = ${input.descriptionMd} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.eggId !== undefined)
    await client`UPDATE lab_templates SET eggId = ${input.eggId} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.startupVariables !== undefined)
    await client`UPDATE lab_templates SET startupVariables = ${JSON.stringify(input.startupVariables)} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.memoryMb !== undefined)
    await client`UPDATE lab_templates SET memoryMb = ${input.memoryMb} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.diskMb !== undefined)
    await client`UPDATE lab_templates SET diskMb = ${input.diskMb} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.cpuPercent !== undefined)
    await client`UPDATE lab_templates SET cpuPercent = ${input.cpuPercent} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.locationId !== undefined)
    await client`UPDATE lab_templates SET locationId = ${input.locationId} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.initialSnapshotId !== undefined)
    await client`UPDATE lab_templates SET initialSnapshotId = ${input.initialSnapshotId} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.initialFiles !== undefined)
    await client`UPDATE lab_templates SET initialFiles = ${JSON.stringify(input.initialFiles)} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.expiryDays !== undefined)
    await client`UPDATE lab_templates SET expiryDays = ${input.expiryDays} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  await client`UPDATE lab_templates SET updatedAt = ${new Date().toISOString()} WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  if (input.checks !== undefined) await replaceChecks(client, templateId, input.checks);
  return true;
}

export async function deleteLabTemplate(
  client: HeliaDBClient,
  tenantId: string,
  templateId: string,
): Promise<'deleted' | 'not_found' | 'in_use'> {
  const [existing] = (await client`
    SELECT id FROM lab_templates WHERE id = ${templateId} AND tenantId = ${tenantId} LIMIT 1
  `) as [{ id: string }?];
  if (!existing) return 'not_found';
  const [used] = (await client`SELECT 1 FROM cohorts WHERE labTemplateId = ${templateId} LIMIT 1`) as [
    { '1'?: number }?,
  ];
  if (used) return 'in_use';
  await client`DELETE FROM lab_templates WHERE id = ${templateId} AND tenantId = ${tenantId}`;
  return 'deleted';
}

export async function listChecks(client: HeliaDBClient, templateId: string) {
  return await client`
    SELECT id, label, description, sortOrder FROM lab_template_checks
    WHERE labTemplateId = ${templateId} ORDER BY sortOrder, createdAt
  `;
}

async function replaceChecks(
  client: HeliaDBClient,
  templateId: string,
  checks: Array<{ label: string; description?: string; sortOrder?: number }>,
) {
  await client`DELETE FROM lab_template_checks WHERE labTemplateId = ${templateId}`;
  if (!checks.length) return;
  const rows = checks.map((check, index) => ({
    id: randomUUID(),
    labTemplateId: templateId,
    label: check.label,
    description: check.description ?? null,
    sortOrder: check.sortOrder ?? index,
    createdAt: new Date().toISOString(),
  }));
  await client`INSERT INTO lab_template_checks ${client(rows)}`;
}

interface EggLookupRow {
  eggId: number;
  name: string;
}

function pickEgg(eggs: EggLookupRow[], pattern: RegExp, exclude?: RegExp): EggLookupRow | undefined {
  return eggs.find((egg) => pattern.test(egg.name) && !(exclude?.test(egg.name) ?? false));
}

/**
 * Creates the five starter templates once the panel has synchronized real eggs.
 * Templates whose egg is absent are skipped instead of pointing at a guessed id.
 */
export async function seedStarterTemplates(client: HeliaDBClient): Promise<number> {
  const eggs = (await client`SELECT eggId, name FROM eggs ORDER BY eggId`) as EggLookupRow[];
  if (!eggs.length) return 0;
  const starters: Array<{
    name: string;
    egg: EggLookupRow | undefined;
    memoryMb: number;
    diskMb: number;
    cpuPercent: number;
    descriptionMd: string;
    checks: Array<{ label: string }>;
  }> = [
    {
      name: 'Linux shell',
      egg: pickEgg(eggs, /linux|ubuntu|debian|shell/i, /node|python|go|static/i),
      memoryMb: 1024,
      diskMb: 2048,
      cpuPercent: 100,
      descriptionMd:
        '# Linux shell\n\nWerk in een veilige Linux-omgeving.\n\n1. Bekijk je huidige map met `pwd`.\n2. Maak een map `oefening` en een bestand `notities.txt`.\n3. Zoek uit welke gebruiker je bent en welke rechten een bestand heeft.',
      checks: [{ label: 'Map `oefening` aangemaakt' }, { label: 'Bestand `notities.txt` aangemaakt' }],
    },
    {
      name: 'Node.js webapp',
      egg: pickEgg(eggs, /node/i),
      memoryMb: 2048,
      diskMb: 5120,
      cpuPercent: 100,
      descriptionMd:
        '# Node.js webapp\n\nBouw een kleine webserver.\n\n1. Maak `server.js` die luistert op de toegewezen poort.\n2. Geef een HTML-pagina terug.\n3. Start de server en open de URL.',
      checks: [{ label: '`server.js` aangemaakt' }, { label: 'Server bereikbaar via de URL' }],
    },
    {
      name: 'Python',
      egg: pickEgg(eggs, /python/i),
      memoryMb: 1024,
      diskMb: 2048,
      cpuPercent: 100,
      descriptionMd:
        '# Python\n\nOefen met Python.\n\n1. Maak `main.py` dat je naam print.\n2. Lees een bestand in en tel de regels.\n3. Start het script.',
      checks: [{ label: '`main.py` draait zonder fouten' }, { label: 'Regels geteld uit een bestand' }],
    },
    {
      name: 'Go',
      egg: pickEgg(eggs, /^go$|golang/i),
      memoryMb: 2048,
      diskMb: 5120,
      cpuPercent: 100,
      descriptionMd:
        '# Go\n\nBouw een kleine Go-service.\n\n1. Maak `main.go` met een HTTP-handler.\n2. Start met `go run .`.\n3. Controleer de response.',
      checks: [{ label: '`main.go` aangemaakt' }, { label: 'Service antwoordt' }],
    },
    {
      name: 'Statische website',
      egg: pickEgg(eggs, /static|nginx|web/i, /node|python|go/i),
      memoryMb: 512,
      diskMb: 1024,
      cpuPercent: 50,
      descriptionMd:
        '# Statische website\n\nPubliceer een eenvoudige website.\n\n1. Maak `index.html` met een titel en een paragraaf.\n2. Voeg een stylesheet toe.\n3. Open de website via de URL.',
      checks: [{ label: '`index.html` aangemaakt' }, { label: 'Website bereikbaar' }],
    },
  ];

  let created = 0;
  for (const starter of starters) {
    if (!starter.egg) continue;
    const [existing] = (await client`
      SELECT id FROM lab_templates WHERE tenantId IS NULL AND name = ${starter.name} LIMIT 1
    `) as [{ id: string }?];
    if (existing) continue;
    const id = randomUUID();
    const now = new Date().toISOString();
    await client`INSERT INTO lab_templates ${client([
      {
        id,
        tenantId: null,
        name: starter.name,
        descriptionMd: starter.descriptionMd,
        eggId: starter.egg.eggId,
        startupVariables: JSON.stringify({}),
        memoryMb: starter.memoryMb,
        diskMb: starter.diskMb,
        cpuPercent: starter.cpuPercent,
        locationId: null,
        initialSnapshotId: null,
        initialFiles: JSON.stringify([]),
        expiryDays: 30,
        isStarter: 1,
        isActive: 1,
        createdByUserId: null,
        createdAt: now,
        updatedAt: now,
      },
    ])}`;
    const checks = starter.checks.map((check, index) => ({
      id: randomUUID(),
      labTemplateId: id,
      label: check.label,
      description: null,
      sortOrder: index,
      createdAt: now,
    }));
    await client`INSERT INTO lab_template_checks ${client(checks)}`;
    created++;
  }
  return created;
}
