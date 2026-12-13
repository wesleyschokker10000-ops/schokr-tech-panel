import type { ServerConfig } from '../../types/index';
import type { HeliaDBClient } from '../db';
import type { RedisClient } from './redis';
import type { SessionService } from './session';
import type { OAuthProvider } from './oauth/types';
import type { AuditService } from './audit';
import type { PteroClient } from './ptero';
import type { CryptoService } from './crypto';
import type { SSEBroadcaster } from './sse-broadcast';
import type { ConsoleRelayManager } from './console-relay';

export type AppEnv = {
  Bindings: { remoteAddress?: string };
  Variables: {
    config: ServerConfig;
    adminUserId: string;
    db: { client: HeliaDBClient; adapter: 'postgres' | 'mysql' | 'sqlite' };
    redis: RedisClient;
    sessions: SessionService;
    oauthProviders: { discord: OAuthProvider | null };
    audit: AuditService;
    ptero: PteroClient;
    crypto: CryptoService;
    sseBroadcaster: SSEBroadcaster;
    consoleRelay: ConsoleRelayManager | null;
    bunServer: ReturnType<typeof Bun.serve> | null;
  };
};
