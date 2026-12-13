import { useEffect, useId, useRef, useState } from 'react';
import { useApp } from '@/providers/AppProvider';

/** Share a single widget script while keeping challenge state isolated to its form. */
export function CaptchaChallenge({ onToken }: { onToken: (token: string | null) => void }) {
  const { config } = useApp();
  const mount = useRef<HTMLDivElement>(null);
  const callback = useRef(onToken);
  callback.current = onToken;
  const id = useId().replace(/\W/g, '');
  const [error, setError] = useState(false);
  const endpoint = config.cap?.widgetApiEndpoint;
  const scriptUrl = config.cap?.scriptUrl;
  useEffect(() => {
    if (!config.cap?.enabled || !endpoint || !mount.current) return;
    const widget = document.createElement('cap-widget');
    widget.setAttribute('data-cap-api-endpoint', endpoint.replace(/\/+$/, '') + '/');
    const callbackName = 'phCap' + id;
    widget.setAttribute('data-cap-callback', callbackName);
    const globals = window as unknown as Record<string, unknown>;
    const verified = (value: unknown) => {
      const detail = value && typeof value === 'object' && 'detail' in value ? value.detail : value;
      const token =
        typeof detail === 'string'
          ? detail
          : detail && typeof detail === 'object' && 'token' in detail && typeof detail.token === 'string'
            ? detail.token
            : null;
      callback.current(token);
    };
    const reset = () => callback.current(null);
    globals[callbackName] = verified;
    widget.addEventListener('solve', verified);
    widget.addEventListener('cap-verified', verified);
    widget.addEventListener('reset', reset);
    widget.addEventListener('error', reset);
    mount.current.append(widget);
    let script = document.querySelector<HTMLScriptElement>('script[data-ph-cap]');
    if (!customElements.get('cap-widget') && !script) {
      script = document.createElement('script');
      script.src = scriptUrl || 'https://unpkg.com/@cap.js/widget@0.1.56/cap.min.js';
      script.async = true;
      script.dataset.phCap = 'true';
      document.head.append(script);
    }
    const failed = () => {
      if (script) script.dataset.capStatus = 'failed';
      setError(true);
    };
    if (script?.dataset.capStatus === 'failed') setError(true);
    script?.addEventListener('error', failed);
    return () => {
      script?.removeEventListener('error', failed);
      widget.remove();
      delete globals[callbackName];
    };
  }, [config.cap?.enabled, endpoint, scriptUrl, id]);
  if (!config.cap?.enabled) return null;
  return (
    <div className="space-y-2">
      <div ref={mount} aria-label="Security verification" />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          The security check could not load. Reload the page to try again.
        </p>
      )}
    </div>
  );
}
