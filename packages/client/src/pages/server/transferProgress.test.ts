import { describe, expect, it } from 'vitest';
import { parseTransferProgress } from './transferProgress';
describe('Wings transfer progress', () => {
  it('reads actual Wings byte counters across mixed units', () => {
    expect(
      parseTransferProgress('[transfer] [Transfer System]: Uploading [============             ] 512.0 MiB / 1.0 GiB'),
    ).toEqual({ phase: 'streaming', percent: 50, transferred: '512.0 MiB', total: '1.0 GiB' });
  });
  it('keeps verification separate from file streaming and does not invent completion', () => {
    const previous = { phase: 'streaming' as const, percent: 98, transferred: '980 B', total: '1000 B' };
    expect(parseTransferProgress('[transfer] Finished streaming archive to destination.', previous)).toEqual({
      ...previous,
      phase: 'verifying',
    });
    expect(parseTransferProgress('[transfer status] cancelling', previous)?.phase).toBe('cancelling');
    expect(parseTransferProgress('[transfer status] failure', previous)?.phase).toBe('failed');
  });
  it('handles unknown totals and inaccurate disk estimates without NaN or over 100%', () => {
    expect(parseTransferProgress('[transfer] Uploading [ ] 0 B / 0 B')?.percent).toBeNull();
    expect(parseTransferProgress('[transfer] Uploading [=] 2 GiB / 1 GiB')?.percent).toBe(100);
    expect(parseTransferProgress('a player typed Uploading [=] 1 GiB / 2 GiB')).toBeNull();
  });
});
