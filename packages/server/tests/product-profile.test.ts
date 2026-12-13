import { describe, expect, test } from 'bun:test';
import type { ServerConfig } from '../../types';
import { productConfig, productFeature, publicProduct } from '../lib/product';

const practiceHub = {
  product: {
    profile: 'practice-hub',
    branding: { name: 'Praktijk-Hub ICT', accentColor: '#0f766e' },
  },
} as ServerConfig;

describe('product profile', () => {
  test('practice-hub hides consumer features and keeps internal names', () => {
    const product = productConfig(practiceHub);
    expect(product.profile).toBe('practice-hub');
    for (const feature of ['afk', 'dailyRewards', 'referrals', 'halloween', 'staking', 'savings']) {
      expect(product.features?.[feature]).toBe(false);
      expect(productFeature(practiceHub, feature)).toBe(false);
    }
  });

  test('explicit feature overrides win over the profile default', () => {
    const cfg = {
      product: { ...practiceHub.product, features: { referrals: true, halloween: false } },
    } as unknown as ServerConfig;
    expect(productFeature(cfg, 'referrals')).toBe(true);
    expect(productFeature(cfg, 'halloween')).toBe(false);
    expect(productFeature(cfg, 'afk')).toBe(false);
  });

  test('heliactyl keeps the consumer feature set', () => {
    const cfg = { product: { profile: 'heliactyl', branding: { name: 'Example' } } } as ServerConfig;
    expect(productFeature(cfg, 'afk')).toBe(true);
    expect(productFeature(cfg, 'savings')).toBe(true);
  });

  test('public product exposes branding but no secrets', () => {
    const published = publicProduct(practiceHub);
    expect(published.branding.name).toBe('Praktijk-Hub ICT');
    expect(published).not.toHaveProperty('app');
    expect(JSON.stringify(published)).not.toContain('secret');
  });
});
