import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { z } from 'zod';

export interface ProductBranding {
  name: string;
  logoUrl?: string | null;
  accentColor?: string;
  supportEmail?: string | null;
  domain?: string | null;
  legal?: {
    privacyUrl?: string | null;
    termsUrl?: string | null;
    statusUrl?: string | null;
    processorAgreementUrl?: string | null;
  };
}

export interface ProductRuntime {
  profile: 'heliactyl' | 'practice-hub';
  branding: ProductBranding;
  features: Record<string, boolean>;
}

export interface RuntimeConfig {
  apiBaseUrl: string;
  developer?: boolean;
  discordOAuthEnabled?: boolean;
  locationFlags?: Record<string, string>;
  product?: ProductRuntime;
  cap?: {
    enabled: boolean;
    siteKey: string | null;
    scriptUrl?: string | null;
    widgetApiEndpoint: string | null;
  };
}

/**
 * Validates the untrusted /config.json response (see the server's `/config.json`
 * handler in packages/server/index.ts). Loose objects: additive server fields
 * must not break older clients.
 */
const runtimeConfigSchema = z.looseObject({
  apiBaseUrl: z.string().optional(),
  developer: z.boolean().optional(),
  discordOAuthEnabled: z.boolean().optional(),
  locationFlags: z.record(z.string(), z.string()).optional(),
  product: z
    .looseObject({
      profile: z.enum(['heliactyl', 'practice-hub']),
      branding: z.looseObject({
        name: z.string(),
        logoUrl: z.string().nullable().optional(),
        accentColor: z.string().optional(),
        supportEmail: z.string().nullable().optional(),
        domain: z.string().nullable().optional(),
        legal: z
          .looseObject({
            privacyUrl: z.string().nullable().optional(),
            termsUrl: z.string().nullable().optional(),
            statusUrl: z.string().nullable().optional(),
            processorAgreementUrl: z.string().nullable().optional(),
          })
          .optional(),
      }),
      features: z.record(z.string(), z.boolean()).optional(),
    })
    .optional(),
  cap: z
    .looseObject({
      enabled: z.boolean(),
      siteKey: z.string().nullable(),
      scriptUrl: z.string().nullable().optional(),
      widgetApiEndpoint: z.string().nullable(),
    })
    .optional(),
});

interface AppContextValue {
  config: RuntimeConfig;
}

const AppContext = createContext<AppContextValue | undefined>(undefined);

/** Branding shown before `/config.json` resolves. The server always overrides it. */
const DEFAULT_PRODUCT: ProductRuntime = {
  profile: 'practice-hub',
  branding: { name: 'Praktijk-Hub ICT', logoUrl: null, accentColor: '#0f766e' },
  features: { afk: false, dailyRewards: false, referrals: false, halloween: false, staking: false, savings: false },
};

function loadDefaultConfig(): RuntimeConfig {
  return { apiBaseUrl: '/', developer: false, product: DEFAULT_PRODUCT };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<RuntimeConfig>(loadDefaultConfig());

  useEffect(() => {
    fetch('/config.json')
      .then((r) => (r.ok ? r.json() : loadDefaultConfig()))
      .then((raw: unknown) => {
        const parsed = runtimeConfigSchema.safeParse(raw);
        if (!parsed.success) {
          setConfig(loadDefaultConfig());
          return;
        }
        const j = parsed.data;
        const base = j.apiBaseUrl || '/';
        setConfig({
          apiBaseUrl: base,
          developer: Boolean(j.developer),
          discordOAuthEnabled: Boolean(j.discordOAuthEnabled),
          locationFlags: j.locationFlags,
          product: j.product ? { ...j.product, features: j.product.features ?? {} } : undefined,
          cap: j.cap,
        });
      })
      .catch(() => setConfig(loadDefaultConfig()));
  }, []);

  const value = useMemo<AppContextValue>(() => ({ config }), [config]);
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

/** Effective product profile and branding for the running instance. */
export function useProduct(): ProductRuntime {
  return useApp().config.product ?? DEFAULT_PRODUCT;
}

/** A feature is visible unless the server explicitly disables it. */
export function isFeatureVisible(product: ProductRuntime, feature: string): boolean {
  return product.features[feature] ?? true;
}
