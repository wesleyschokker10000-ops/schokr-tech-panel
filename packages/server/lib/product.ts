import type { ProductBranding, ProductConfig, ServerConfig } from '../../types/index';

/**
 * Consumer features that the practice-hub profile hides by default. Internal
 * names and tables stay unchanged; only visibility changes.
 */
export const CONSUMER_FEATURES = ['afk', 'dailyRewards', 'referrals', 'halloween', 'staking', 'savings'] as const;
export type ConsumerFeature = (typeof CONSUMER_FEATURES)[number];

export const PRACTICE_HUB_BRANDING: ProductBranding = {
  name: 'Praktijk-Hub ICT',
  logoUrl: null,
  accentColor: '#0f766e',
  supportEmail: null,
  domain: null,
  legal: {
    privacyUrl: null,
    termsUrl: null,
    statusUrl: null,
    processorAgreementUrl: null,
  },
};

function isPracticeHub(profile: string | undefined): boolean {
  return profile === 'practice-hub';
}

/** Effective product configuration with profile defaults applied. */
export function productConfig(cfg: Pick<ServerConfig, 'product'> | undefined): ProductConfig {
  const raw = cfg?.product;
  const profile = raw?.profile === 'practice-hub' ? 'practice-hub' : 'heliactyl';
  const branding: ProductBranding = {
    ...(profile === 'practice-hub' ? PRACTICE_HUB_BRANDING : { name: 'Heliactyl Next' }),
    ...raw?.branding,
  };
  const defaults: Record<ConsumerFeature, boolean> = {
    afk: !isPracticeHub(profile),
    dailyRewards: !isPracticeHub(profile),
    referrals: !isPracticeHub(profile),
    halloween: !isPracticeHub(profile),
    staking: !isPracticeHub(profile),
    savings: !isPracticeHub(profile),
  };
  const features: Record<string, boolean> = { ...defaults };
  for (const [key, value] of Object.entries(raw?.features ?? {})) {
    if (typeof value === 'boolean') features[key] = value;
  }
  return { profile, branding, features };
}

/** True when a feature is visible. Unknown keys are treated as enabled. */
export function productFeature(cfg: Pick<ServerConfig, 'product'> | undefined, feature: string): boolean {
  return (productConfig(cfg).features ?? {})[feature] ?? true;
}

/**
 * The public subset exposed to the browser. Contains no secrets and no
 * per-user data, so it is safe on the unauthenticated `/config.json` route.
 */
export function publicProduct(cfg: Pick<ServerConfig, 'product'> | undefined) {
  const product = productConfig(cfg);
  return {
    profile: product.profile,
    branding: product.branding,
    features: product.features,
  };
}
