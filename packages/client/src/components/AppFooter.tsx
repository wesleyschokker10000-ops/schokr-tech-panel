import { useLocation } from 'react-router-dom';
import { hasSidebar } from './layout/sidebarLayout';
import { version, codename } from '../../../../package.json';
import { useProduct } from '@/providers/AppProvider';

export function AppFooter() {
  const { pathname } = useLocation();
  const { branding } = useProduct();
  const commit = import.meta.env.VITE_APP_COMMIT || 'development';
  const released = /^[a-f0-9]{40}$/.test(commit);
  const legal = branding.legal ?? {};
  const links = [
    legal.statusUrl ? ['Status', legal.statusUrl] : null,
    legal.privacyUrl ? ['Privacy policy', legal.privacyUrl] : null,
    legal.termsUrl ? ['Terms of service', legal.termsUrl] : null,
    legal.processorAgreementUrl ? ['Processor agreement', legal.processorAgreementUrl] : null,
  ].filter((entry): entry is [string, string] => entry !== null);

  return (
    <footer className="app-footer relative z-30 shrink-0 text-xs text-neutral-500 dark:text-neutral-400">
      <div aria-hidden="true" className="footer-haze pointer-events-none hidden md:block">
        <span />
        <span />
        <span />
      </div>
      <div
        data-sidebar={hasSidebar(pathname)}
        className="footer-content relative mx-auto flex w-full flex-col items-center gap-3 px-6 py-6 md:flex-row md:gap-4 md:py-4"
      >
        <span className="order-3 md:order-1">          © 2026 {branding.name}. Powered by Heliactyl Next.</span>
        <span data-no-i18n className="order-1 text-center tracking-tight md:order-2 md:text-left">
          Schokr-Panel {version} @{' '}
          {released ? (
            <span className="font-mono" title={commit}>
              {commit.slice(0, 7)}
            </span>
          ) : (
            <span className="font-mono">development</span>
          )}
          <span> ({codename})</span>
        </span>
        {links.length > 0 && (
          <nav
            aria-label="Footer"
            className="order-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 md:order-3 md:ml-auto md:justify-end"
          >
            {links.map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="hover:text-neutral-900 dark:hover:text-neutral-100"
                target="_blank"
                rel="noopener noreferrer"
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </div>
    </footer>
  );
}
