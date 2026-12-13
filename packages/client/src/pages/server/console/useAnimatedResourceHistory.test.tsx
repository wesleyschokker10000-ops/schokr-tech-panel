import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  interpolateHistory,
  positionSamples,
  useAnimatedResourceHistory,
  type ChartFrame,
} from './useAnimatedResourceHistory';
import type { ResourceSample } from './resourceHistory';
const sample = (time: number, cpu: number): ResourceSample => ({
  time,
  cpu,
  memory: cpu,
  disk: cpu,
  rx: cpu,
  tx: cpu,
  rxTotal: 0,
  txTotal: 0,
});

describe('chart interpolation', () => {
  it('slides existing readings and grows only the incoming point from the previous endpoint', () => {
    const from = positionSamples([sample(1, 10), sample(2, 20)]);
    const target = positionSamples([sample(1, 10), sample(2, 20), sample(3, 40)]);
    const half = interpolateHistory(from, target, 0.5);
    expect(half.map((point) => point.position)).toEqual([57.5, 58.5, 59]);
    expect(half.map((point) => point.cpu)).toEqual([10, 20, 30]);
    expect(interpolateHistory(from, target, 1)).toBe(target);
  });
  it('lets the oldest point leave the plot smoothly when the history window rolls over', () => {
    const from = positionSamples(Array.from({ length: 60 }, (_, i) => sample(i, 10)));
    const target = positionSamples(Array.from({ length: 60 }, (_, i) => sample(i + 1, 20)));
    expect(interpolateHistory(from, target, 0.5)[0].position).toBe(-0.5);
    expect(interpolateHistory(from, target, 1)).toHaveLength(60);
  });
});
let root: Root | undefined;
let element: HTMLDivElement;
let frame: ChartFrame;
function Harness({ samples }: { samples: ResourceSample[] }) {
  frame = useAnimatedResourceHistory(samples);
  return null;
}
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = undefined;
  element?.remove();
  vi.unstubAllGlobals();
});

describe('chart animation clock', () => {
  async function setup(reduced = false) {
    vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
    const callbacks = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callbacks.set(++id, callback);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (key: number) => callbacks.delete(key));
    element = document.createElement('div');
    document.body.append(element);
    root = createRoot(element);
    const render = async (samples: ResourceSample[]) => {
      await act(async () => root!.render(<Harness samples={samples} />));
    };
    const step = async (time: number) => {
      const pending = [...callbacks.values()];
      callbacks.clear();
      await act(async () => {
        for (const callback of pending) callback(time);
      });
    };
    return { callbacks, render, step };
  }
  it('animates to actual readings and cancels pending frames on unmount', async () => {
    const { render, step, callbacks } = await setup();
    await render([sample(1, 10)]);
    await render([sample(1, 10), sample(2, 30)]);
    await step(0);
    await step(160);
    expect(frame.samples.at(-1)!.cpu).toBeGreaterThan(10);
    expect(frame.samples.at(-1)!.cpu).toBeLessThan(30);
    await step(320);
    expect(frame.samples.at(-1)!.cpu).toBe(30);
    expect(callbacks.size).toBe(0);
    await render([sample(1, 10), sample(2, 30), sample(3, 50)]);
    expect(callbacks.size).toBe(1);
    await act(async () => root!.unmount());
    root = undefined;
    expect(callbacks.size).toBe(0);
  });
  it('rebases interrupted range changes on the visible scale', async () => {
    const { render, step } = await setup();
    const original = Array.from({ length: 60 }, (_, i) => sample(i, i === 0 ? 100 : 20));
    await render(original);
    const next = [...original.slice(1), sample(60, 20)];
    await render(next);
    await step(0);
    await step(160);
    const visibleScale = frame.maxima.cpu;
    expect(visibleScale).toBeGreaterThan(20);
    expect(visibleScale).toBeLessThan(100);
    await render([...next.slice(1), sample(61, 40)]);
    await step(160);
    expect(frame.maxima.cpu).toBe(visibleScale);
  });
  it('uses immediate updates for reduced motion', async () => {
    const { render, callbacks } = await setup(true);
    await render([sample(1, 10)]);
    await render([sample(1, 10), sample(2, 30)]);
    expect(frame.samples.at(-1)!.cpu).toBe(30);
    expect(callbacks.size).toBe(0);
  });
});
