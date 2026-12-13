import type { ServerConfig } from '../../../types/index';
import type { PteroClient } from './types';
import { createPteroHttp } from './http';
import { createUserOps } from './users';
import { createServerOps } from './servers';
import { createEggOps } from './eggs';
import { createFileOps } from './files';
import { createAllocationOps } from './allocations';
import { createActivityOps } from './activity';
import { createStartupOps } from './startup';
import { createBackupOps } from './backups';
import { createScheduleOps } from './schedules';
import { createNodeOps } from './nodes';

export function createPteroClient(cfg: ServerConfig): PteroClient {
  const http = createPteroHttp(cfg);

  return {
    ...createUserOps(http),
    ...createServerOps(http),
    ...createEggOps(http),
    ...createFileOps(http),
    ...createAllocationOps(http),
    ...createActivityOps(http),
    ...createStartupOps(http),
    ...createBackupOps(http),
    ...createScheduleOps(http),
    ...createNodeOps(http),
  };
}
