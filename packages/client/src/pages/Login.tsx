import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CaptchaChallenge } from '@/components/CaptchaChallenge';
import { useApp, useProduct } from '@/providers/AppProvider';
import { useAuth } from '@/providers/AuthProvider';
import { useAlert } from '@/components/ui/Alert';
import { Label } from '@/components/ui/Label';
import { Button } from '@/components/ui/Button';
import type { ApiError } from '@/api/client';

import { usernameError } from '@/utils/formValidation';

type Mode = 'login' | 'register';

function errorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as ApiError).message;
    if (message) return message;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, isLoading, login, register } = useAuth();
  const { notify } = useAlert();
  const { config } = useApp();
  const { branding } = useProduct();
  const [capToken, setCapToken] = useState<string | null>(null);
  const [capAttempt, setCapAttempt] = useState(0);

  const params = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const fromPath = params.get('from');
  const refCode = params.get('ref') || undefined;

  // URL is the single source of truth for which panel shows — keeps the
  // displayed mode and the address bar in sync across back/forward + links.
  const mode: Mode = location.pathname === '/register' || params.get('mode') === 'register' ? 'register' : 'login';
  const [submitting, setSubmitting] = useState(false);

  // Login fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerConfirm, setRegisterConfirm] = useState('');

  const redirectTarget = useCallback(() => {
    if (!fromPath || !fromPath.startsWith('/')) return '/';
    const target = new URL(fromPath, window.location.origin);
    if (target.origin !== window.location.origin) return '/';
    return target.pathname + target.search + target.hash;
  }, [fromPath]);

  // Already signed in → bounce to the destination.
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      void navigate(redirectTarget(), { replace: true });
    }
  }, [isAuthenticated, isLoading, navigate, redirectTarget]);

  const switchMode = useCallback(
    (next: Mode) => {
      const qs: string[] = [];
      if (fromPath) qs.push('from=' + encodeURIComponent(fromPath));
      if (refCode) qs.push('ref=' + encodeURIComponent(refCode));
      void navigate('/' + next + (qs.length ? '?' + qs.join('&') : ''), { replace: true });
    },
    [fromPath, refCode, navigate],
  );

  const onLogin = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const id = identifier.trim();
      if (id.length < 3) {
        notify({ type: 'error', title: 'Login failed', description: 'Enter a valid email or username.' });
        return;
      }
      if (loginPassword.length < 8) {
        notify({ type: 'error', title: 'Login failed', description: 'Password must be at least 8 characters.' });
        return;
      }
      setSubmitting(true);
      try {
        await login(id, loginPassword, capToken || undefined);
        void navigate(redirectTarget(), { replace: true });
      } catch (err) {
        notify({ type: 'error', title: 'Login failed', description: errorMessage(err, 'Invalid credentials.') });
        setSubmitting(false);
        setCapToken(null);
        setCapAttempt((attempt) => attempt + 1);
      }
    },
    [identifier, loginPassword, login, navigate, notify, redirectTarget, capToken],
  );

  const onRegister = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const mail = email.trim();
      const name = username.trim();
      if (!mail.includes('@')) {
        notify({ type: 'error', title: 'Registration failed', description: 'Enter a valid email address.' });
        return;
      }
      if (name.length < 3) {
        notify({ type: 'error', title: 'Registration failed', description: 'Username must be at least 3 characters.' });
        return;
      }
      if (registerPassword.length < 8) {
        notify({ type: 'error', title: 'Registration failed', description: 'Password must be at least 8 characters.' });
        return;
      }
      if (registerPassword !== registerConfirm) {
        notify({ type: 'error', title: 'Registration failed', description: 'Passwords do not match.' });
        return;
      }
      setSubmitting(true);
      try {
        await register(mail, name, registerPassword, refCode, capToken || undefined);
        void navigate(redirectTarget(), { replace: true });
      } catch (err) {
        notify({
          type: 'error',
          title: 'Registration failed',
          description: errorMessage(err, 'Could not create your account.'),
        });
        setSubmitting(false);
        setCapToken(null);
        setCapAttempt((attempt) => attempt + 1);
      }
    },
    [email, username, registerPassword, registerConfirm, register, refCode, navigate, notify, redirectTarget, capToken],
  );

  const isLogin = mode === 'login';

  return (
    <div className="flex-1 w-full grid place-items-center bg-neutral-50 dark:bg-black px-6 py-10">
      <div className="w-full max-w-md">
        {/* Logo + heading */}
        <div className="mb-8 space-y-3 text-center">
          <a href="/" aria-label={branding.name} className="inline-block">
            {branding.logoUrl ? (
              <img src={branding.logoUrl} alt={branding.name} className="mx-auto h-8 w-auto" />
            ) : (
              <span className="text-xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
                {branding.name}
              </span>
            )}
          </a>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            {isLogin ? `Log in to ${branding.name}` : `Create your ${branding.name} account`}
          </h1>
          <p className="text-base text-neutral-500 dark:text-neutral-400">
            {isLogin ? 'Welcome back. Enter your details to continue.' : 'Get started in a few seconds.'}
          </p>
        </div>

        <div>
          {isLogin ? (
            <ValidatedForm onSubmit={onLogin} className="space-y-4" noValidate>
              <div>
                <Label htmlFor="identifier">Email or username</Label>
                <Input
                  id="identifier"
                  minLength={3}
                  maxLength={254}
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  placeholder="you@example.com"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  minLength={8}
                  maxLength={128}
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  required
                />
              </div>
              <CaptchaChallenge key={`${mode}-${capAttempt}`} onToken={setCapToken} />
              <Button
                type="submit"
                className="w-full"
                isLoading={submitting}
                disabled={submitting || (config.cap?.enabled === true && !capToken)}
                busyText="Signing in…"
              >
                Log in
              </Button>
            </ValidatedForm>
          ) : (
            <ValidatedForm onSubmit={onRegister} className="space-y-4" noValidate>
              <div>
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  maxLength={254}
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoFocus
                  required
                />
              </div>
              <div>
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  minLength={3}
                  maxLength={32}
                  validate={usernameError}
                  name="username"
                  type="text"
                  autoComplete="username"
                  placeholder="coolhandle"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                />
              </div>
              <div>
                <Label htmlFor="new-password">Password</Label>
                <Input
                  id="new-password"
                  minLength={8}
                  maxLength={128}
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  value={registerPassword}
                  onChange={(e) => setRegisterPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="confirm-password">Confirm password</Label>
                <Input
                  id="confirm-password"
                  name="passwordConfirmation"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={registerConfirm}
                  onChange={(e) => setRegisterConfirm(e.target.value)}
                  validate={(value) => (value === registerPassword ? undefined : 'Passwords do not match.')}
                />
              </div>
              <CaptchaChallenge key={`${mode}-${capAttempt}`} onToken={setCapToken} />
              <Button
                type="submit"
                className="w-full"
                isLoading={submitting}
                disabled={submitting || (config.cap?.enabled === true && !capToken)}
                busyText="Creating account…"
              >
                Create account
              </Button>
            </ValidatedForm>
          )}
        </div>

        {/* Mode toggle */}
        <p className="mt-6 text-center text-base text-neutral-500 dark:text-neutral-400">
          {isLogin ? "Don't have an account?" : 'Already have an account?'}
          <button
            type="button"
            onClick={() => switchMode(isLogin ? 'register' : 'login')}
            className="ml-1.5 font-medium text-neutral-900 dark:text-neutral-100 hover:underline cursor-pointer"
          >
            {isLogin ? 'Create one' : 'Log in'}
          </button>
        </p>
      </div>
    </div>
  );
}
