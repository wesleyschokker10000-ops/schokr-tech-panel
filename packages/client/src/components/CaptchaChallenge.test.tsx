import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { CaptchaChallenge } from './CaptchaChallenge';
vi.mock('@/providers/AppProvider', () => ({
  useApp: () => ({ config: { cap: { enabled: true, widgetApiEndpoint: '/challenge/' } } }),
}));
it('passes a verified token to the form and clears it on reset', async () => {
  const onToken = vi.fn();
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => {
    root.render(<CaptchaChallenge onToken={onToken} />);
  });
  const widget = container.querySelector('cap-widget')!;
  expect(widget.getAttribute('data-cap-api-endpoint')).toBe('/challenge/');
  widget.dispatchEvent(new CustomEvent('solve', { detail: { token: 'verified-token' } }));
  expect(onToken).toHaveBeenLastCalledWith('verified-token');
  widget.dispatchEvent(new CustomEvent('reset'));
  expect(onToken).toHaveBeenLastCalledWith(null);
  await act(async () => {
    root.unmount();
  });
  expect(container.querySelector('cap-widget')).toBeNull();
  document.querySelector('script[data-ph-cap]')?.remove();
});
