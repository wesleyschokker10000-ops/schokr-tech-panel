import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AppProvider } from './providers/AppProvider';
import { HalloweenProvider } from './providers/HalloweenProvider';
import { AdminProvider } from './providers/AdminProvider';
import { AuthProvider } from './providers/AuthProvider';
import { TenantProvider } from './providers/TenantProvider';
import { RoleAccessProvider } from './providers/RoleAccessProvider';
import { DataCacheProvider } from './providers/DataCacheProvider';
import { RecentPagesProvider } from './providers/RecentPagesProvider';
import { ThemeProvider } from './providers/ThemeProvider';
import { AppRoutes } from './routes';
import { initI18n } from './i18n';
import { AlertProvider } from './components/ui/Alert';
import { DeveloperModeBanner } from '@/components/DeveloperModeBanner';
import { LanguageModal } from '@/components/LanguageModal';
import { DiscordRequiredDialog } from '@/components/DiscordRequiredDialog';
import { ErrorBoundary } from './app/error-boundary';
import { AppFooter } from './components/AppFooter';

// inline styles: this renders when the providers (incl. theming) have crashed
const rootErrorFallback = (error: Error | null, reset: () => void) => (
  <div style={{ padding: '20px', textAlign: 'center', color: 'black' }}>
    <h1>Something went wrong</h1>
    {error && (
      <pre style={{ textAlign: 'left', background: '#eee', padding: '10px', marginTop: '10px', overflow: 'auto' }}>
        {error.toString()}
      </pre>
    )}
    <button onClick={reset}>Try again</button>
  </div>
);

initI18n();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <ErrorBoundary fallback={rootErrorFallback}>
    <AppProvider>
      <ThemeProvider>
        <AuthProvider>
          <AdminProvider>
            <TenantProvider>
              <RoleAccessProvider>
                <DataCacheProvider>
                  <AlertProvider>
                    <HalloweenProvider>
                      <BrowserRouter>
                        <RecentPagesProvider>
                          <div className="flex min-h-dvh flex-col bg-white md:pb-20 lg:pb-14 dark:bg-neutral-950">
                            <div className="flex flex-1 flex-col">
                              <AppRoutes />
                            </div>
                            <AppFooter />
                          </div>
                        </RecentPagesProvider>
                      </BrowserRouter>
                      <DeveloperModeBanner />
                      <LanguageModal />
                      <DiscordRequiredDialog />
                    </HalloweenProvider>
                  </AlertProvider>
                </DataCacheProvider>
              </RoleAccessProvider>
            </TenantProvider>
          </AdminProvider>
        </AuthProvider>
      </ThemeProvider>
    </AppProvider>
  </ErrorBoundary>,
);
