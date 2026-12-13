import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Badge, StatusBadge } from './Badge';
let root: Root;
let element: HTMLDivElement;
beforeEach(() => {
  element = document.createElement('div');
  document.body.append(element);
  root = createRoot(element);
});
afterEach(async () => {
  await act(async () => root.unmount());
  element.remove();
});
describe('badge labels', () => {
  it.each([
    ['COMPLETED', 'Completed'],
    ['pending', 'Pending'],
    ['in_progress', 'In progress'],
    ['STOPPING', 'Stopping'],
    ['', 'Unknown'],
  ])('formats machine status %s as %s', async (status, expected) => {
    await act(async () => root.render(<StatusBadge status={status} />));
    expect(element.textContent).toBe(expected);
  });
  it('keeps names, acronyms, and custom label content intact', async () => {
    await act(async () =>
      root.render(
        <>
          <Badge>CPU</Badge>
          <Badge>NeoForge</Badge>
          <Badge>API v2</Badge>
        </>,
      ),
    );
    expect(Array.from(element.querySelectorAll('span'), (node) => node.textContent)).toEqual([
      'CPU',
      'NeoForge',
      'API v2',
    ]);
  });
});
