import { expect, test } from 'bun:test';
import { createPteroClient } from '../lib/ptero';
import { makeTestConfig } from './helpers';
test('panel server inventory follows pagination so later pages are never treated as missing', async () => {
  const pages: number[] = [];
  const panel = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req) {
      const page = Number(new URL(req.url).searchParams.get('page'));
      pages.push(page);
      return Response.json({
        data: [{ attributes: { id: page, name: `server-${page}` } }],
        meta: { pagination: { total_pages: 3 } },
      });
    },
  });
  try {
    const ptero = createPteroClient(
      await makeTestConfig({
        pterodactyl: { url: `http://127.0.0.1:${panel.port}`, apiKey: 'test', clientKey: 'test' },
      }),
    );
    expect((await ptero.fetchAllServers()).map((s) => s.id)).toEqual([1, 2, 3]);
    expect(pages).toEqual([1, 2, 3]);
  } finally {
    panel.stop(true);
  }
});
