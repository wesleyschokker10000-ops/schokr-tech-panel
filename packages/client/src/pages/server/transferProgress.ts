export interface TransferProgress {
  phase: 'preparing' | 'streaming' | 'verifying' | 'cancelling' | 'failed';
  percent: number | null;
  transferred?: string;
  total?: string;
}

function bytes(value: string, unit: string) {
  const power = ['b', 'kb', 'mb', 'gb', 'tb', 'pb'].indexOf(unit.toLowerCase().replace('i', ''));
  return power < 0 ? NaN : Number(value) * 1024 ** power;
}

/** Wings reports file bytes read, not a percentage of destination verification. */
export function parseTransferProgress(line: string, previous?: TransferProgress): TransferProgress | null {
  if (!line.startsWith('[transfer')) return null;
  const progress = /Uploading\s+\[[= ]*\]\s+([\d.]+)\s*([KMGTPE]?i?B)\s*\/\s*([\d.]+)\s*([KMGTPE]?i?B)/i.exec(line);
  if (progress) {
    const written = bytes(progress[1], progress[2]);
    const total = bytes(progress[3], progress[4]);
    return {
      phase: 'streaming',
      percent: total > 0 && Number.isFinite(written) ? Math.min(100, Math.max(0, (written / total) * 100)) : null,
      transferred: `${progress[1]} ${progress[2]}`,
      total: `${progress[3]} ${progress[4]}`,
    };
  }
  if (/finished streaming|\bcompleted\b/i.test(line))
    return { ...previous, phase: 'verifying', percent: previous?.percent ?? null };
  if (/cancell?ing|cancell?ed/i.test(line))
    return { ...previous, phase: 'cancelling', percent: previous?.percent ?? null };
  if (/failed|failure/i.test(line)) return { ...previous, phase: 'failed', percent: previous?.percent ?? null };
  if (/streaming archive|\bprocessing\b/i.test(line)) return { phase: 'streaming', percent: null };
  return previous ?? { phase: 'preparing', percent: null };
}
