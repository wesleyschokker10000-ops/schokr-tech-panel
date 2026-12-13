import { describe, expect, test } from 'bun:test';
import { createStartupOps } from '../lib/ptero/startup';
import type { PteroHttp } from '../lib/ptero/http';

describe('startup image alternatives', () => {
  const images = {
    'Java 25': 'ghcr.io/pterodactyl/yolks:java_25',
    'Java 21': 'ghcr.io/pterodactyl/yolks:java_21',
    'Java 17': 'ghcr.io/pterodactyl/yolks:java_17',
    'Java 16': 'ghcr.io/pterodactyl/yolks:java_16',
    'Java 11': 'ghcr.io/pterodactyl/yolks:java_11',
    'Java 8': 'ghcr.io/pterodactyl/yolks:java_8',
  };
  for (const nested of [false, true]) {
    test(`retains all egg alternatives with ${nested ? 'nested' : 'production'} relationship envelope`, async () => {
      const attributes = { id: 4, docker_images: images };
      const egg = nested ? { data: { attributes } } : { attributes };
      const http = {
        appGet: async () => ({
          object: 'server',
          attributes: {
            id: 1,
            container: { image: images['Java 25'] },
            relationships: { egg },
          },
        }),
      } as unknown as PteroHttp;
      const result = await createStartupOps(http).getServerStartup(1);
      expect(result.dockerImages).toEqual(images);
      expect(result.dockerImage).toBe(images['Java 25']);
      expect(result.eggId).toBe(4);
    });
  }
  test('accepts older panels without alternative images', async () => {
    const http = {
      appGet: async () => ({ attributes: { container: { image: 'custom:latest' } } }),
    } as unknown as PteroHttp;
    expect((await createStartupOps(http).getServerStartup(1)).dockerImages).toEqual({});
  });
});
