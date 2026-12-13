import type { Context } from 'hono';
import type { AppEnv } from '../hono-env';
import { extractIp } from './session-helpers';

type CapVerifyResult = {
  success: boolean;
  error?: string;
  details?: unknown;
};

type CapSecurityConfig = {
  enabled?: boolean;
  verifyUrl?: string;
  secretKey?: string;
};

/** Response body returned by the CAP siteverify endpoint (unvalidated external API). */
type CapSiteverifyResponse = {
  success?: boolean;
  error?: unknown;
  'error-codes'?: unknown;
};

export function getCapConfig(c: Context<AppEnv>): CapSecurityConfig {
  const cfg = c.get('config');
  return cfg?.security?.cap || {};
}

export function isCapEnabled(c: Context<AppEnv>): boolean {
  const cap = getCapConfig(c);
  return Boolean(cap.enabled && cap.verifyUrl && cap.secretKey);
}

export async function verifyCap(
  verifyUrl: string,
  secretKey: string,
  token: string,
  c: Context<AppEnv>,
): Promise<CapVerifyResult> {
  const formData = new FormData();
  formData.append('secret', secretKey);
  formData.append('response', token);

  const ip = extractIp(c);
  if (ip) formData.append('remoteip', ip);

  try {
    const verification = await fetch(verifyUrl, {
      method: 'POST',
      body: formData,
    });

    const payload = (await verification.json().catch(() => null)) as CapSiteverifyResponse | null;
    if (!verification.ok) {
      return {
        success: false,
        error: 'Security check failed',
        details: payload || { status: verification.status },
      };
    }

    if (!payload?.success) {
      return {
        success: false,
        error: 'Security check failed',
        details: payload?.['error-codes'] || payload?.error || payload || null,
      };
    }

    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: 'Security verification unavailable',
      details: error instanceof Error ? error.message : 'unknown_error',
    };
  }
}
