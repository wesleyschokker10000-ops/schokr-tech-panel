import { useEffect, useRef, useState } from 'react';
import type { ResourceSample } from './resourceHistory';

export interface PositionedSample extends ResourceSample {
  position: number;
}
type Maxima = Record<'memory' | 'cpu' | 'disk' | 'network', number>;
export interface ChartFrame {
  samples: PositionedSample[];
  maxima: Maxima;
}
const maximaFor = (samples: PositionedSample[]): Maxima => ({
  memory: Math.max(0, ...samples.map((sample) => sample.memory)),
  cpu: Math.max(0, ...samples.map((sample) => sample.cpu)),
  disk: Math.max(0, ...samples.map((sample) => sample.disk)),
  network: Math.max(0, ...samples.flatMap((sample) => [sample.rx ?? 0, sample.tx ?? 0])),
});
const DURATION = 320;
const metrics = ['memory', 'cpu', 'disk', 'rx', 'tx'] as const;
export const positionSamples = (samples: ResourceSample[]): PositionedSample[] =>
  samples.map((sample, index) => ({ ...sample, position: 60 - samples.length + index }));

/** Match samples by timestamp so existing readings slide left instead of changing their values. */
export function interpolateHistory(
  from: PositionedSample[],
  target: PositionedSample[],
  progress: number,
): PositionedSample[] {
  if (progress >= 1 || !from.length) return target;
  const previous = new Map(from.map((sample) => [sample.time, sample]));
  const times = new Set(target.map((sample) => sample.time));
  const anchor = target.find((sample) => previous.has(sample.time));
  if (!anchor) return target;
  const shift = previous.get(anchor.time)!.position - anchor.position;
  const exited = from
    .filter((sample) => !times.has(sample.time))
    .map((sample) => ({ ...sample, position: sample.position - shift * progress }));
  const incoming = target.map((sample) => {
    const old = previous.get(sample.time) ?? from.at(-1)!;
    const next = { ...sample, position: old.position + (sample.position - old.position) * progress };
    for (const metric of metrics) {
      const start = old[metric];
      const end = sample[metric];
      if (start != null && end != null) next[metric] = start + (end - start) * progress;
    }
    return next;
  });
  return [...exited, ...incoming];
}

/** One animation clock for all four charts. Rebase interrupted updates on the visible frame. */
export function useAnimatedResourceHistory(samples: ResourceSample[]): ChartFrame {
  const [frame, setFrame] = useState<ChartFrame>({ samples: [], maxima: maximaFor([]) });
  const visible = useRef<PositionedSample[]>([]);
  const visibleMaxima = useRef<Maxima>(maximaFor([]));
  useEffect(() => {
    const target = positionSamples(samples);
    const from = visible.current;
    const fromMaxima = visibleMaxima.current;
    const targetMaxima = maximaFor(target);
    if (!from.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      visible.current = target;
      visibleMaxima.current = targetMaxima;
      setFrame({ samples: target, maxima: targetMaxima });
      return;
    }
    let animation: number;
    let started: number | undefined;
    const step = (time: number) => {
      started ??= time;
      const elapsed = Math.min(1, (time - started) / DURATION);
      const progress = 1 - (1 - elapsed) ** 3;
      const rendered = interpolateHistory(from, target, progress);
      visible.current = rendered;
      const maxima = { ...targetMaxima };
      for (const key of Object.keys(maxima) as (keyof Maxima)[]) {
        maxima[key] = fromMaxima[key] + (targetMaxima[key] - fromMaxima[key]) * progress;
      }
      visibleMaxima.current = maxima;
      setFrame({ samples: rendered, maxima });
      if (elapsed < 1) animation = requestAnimationFrame(step);
    };
    animation = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animation);
  }, [samples]);
  return frame;
}
