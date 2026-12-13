import { ExtraResourcesPanel } from '@/pages/account/ExtraResources';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { useApi } from '@/api/client';
import { Button } from '@/components/ui/Button';
import { ValidatedInput as Input, ValidatedForm } from '@/components/ui/ValidatedInput';
import { usernameError } from '@/utils/formValidation';
import { Label } from '@/components/ui/Label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { useAlert } from '@/components/ui/Alert';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { AccountHero } from '@/pages/account/AccountHero';
import { AccountPrivacy } from '@/pages/account/AccountPrivacy';
export function AccountPage() {
  const { token, user, refreshUser } = useAuth();
  const getTokenFn = useCallback(() => token, [token]);
  const api = useApi(getTokenFn);
  const [email, setEmail] = useState(user?.email || '');
  const [pwdCur, setPwdCur] = useState('');
  const [pwdNew, setPwdNew] = useState('');
  const { notify } = useAlert();
  const [convertOpen, setConvertOpen] = useState(false);
  const [convEmail, setConvEmail] = useState('');
  const [convUsername, setConvUsername] = useState('');
  const [convPassword, setConvPassword] = useState('');
  const [convConfirm, setConvConfirm] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [convLoading, setConvLoading] = useState(false);
  useEffect(() => {
    // Check for Discord link success from URL redirect
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('discord_linked') === 'true') {
      notify({
        type: 'success',
        title: 'Discord linked',
        description: 'Your Discord account has been successfully linked!',
      });
      window.history.replaceState({}, '', window.location.pathname);
      void refreshUser();
    }
  }, [notify, refreshUser]);
  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.account.update({
        email,
      });
      await refreshUser();
      notify({
        type: 'success',
        title: 'Profile updated',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Profile update failed',
        description: (err as Error)?.message || '',
      });
    }
  }
  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.account.changePassword({
        currentPassword: pwdCur,
        newPassword: pwdNew,
      });
      setPwdCur('');
      setPwdNew('');
      setPwdConfirm('');
      notify({
        type: 'success',
        title: 'Password changed',
      });
    } catch (err) {
      notify({
        type: 'error',
        title: 'Password change failed',
        description: (err as Error)?.message || '',
      });
    }
  }
  const oauthOnly = !user?.hasPassword && !!user?.discordId;
  async function handleConvert(e: React.FormEvent) {
    e.preventDefault();
    setConvLoading(true);
    try {
      await api.account.convert({
        email: convEmail,
        username: convUsername,
        password: convPassword,
      });
      notify({
        type: 'success',
        title: 'Account converted',
        description: 'You can now unlink and manage password.',
      });
      setConvertOpen(false);
      setConvEmail('');
      setConvUsername('');
      setConvPassword('');
      setConvConfirm('');
      await refreshUser();
    } catch (err) {
      notify({
        type: 'error',
        title: 'Conversion failed',
        description: (err as Error)?.message || '',
      });
    } finally {
      setConvLoading(false);
    }
  }
  return (
    <div className="min-h-screen">
      <div className="max-w-3xl mx-auto px-0 sm:px-6 lg:px-8 py-4 sm:py-8">
        <div className="max-w-3xl space-y-6">
          <AccountHero />

          <Tabs
            defaultValue={
              new URLSearchParams(window.location.search).get('tab') === 'resources' ? 'resources' : 'security'
            }
          >
            <TabsList>
              <TabsTrigger value="security">Security</TabsTrigger>
              <TabsTrigger value="privacy">Privacy</TabsTrigger>
              <TabsTrigger value="resources">Extra resources</TabsTrigger>
            </TabsList>

            <TabsContent value="security">
              <div className="space-y-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold">Email</CardTitle>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Change the email address on this account.
                    </p>
                  </CardHeader>
                  <CardContent>
                    <ValidatedForm onSubmit={saveProfile} className="space-y-6">
                      <div className="grid grid-cols-1 gap-6">
                        <div>
                          <Label
                            htmlFor="email"
                            className="text-sm font-semibold text-neutral-700 dark:text-neutral-300"
                          >
                            Email address
                          </Label>
                          <Input
                            id="email"
                            required
                            maxLength={254}
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            disabled={oauthOnly}
                            className="mt-1"
                            placeholder="Enter your email"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end">
                        <Button type="submit" variant="primary" size="md" disabled={oauthOnly}>
                          Save changes
                        </Button>
                      </div>
                      {oauthOnly && (
                        <p className="text-xs text-neutral-500 mt-2">
                          Convert to a password account to edit profile details.
                        </p>
                      )}
                    </ValidatedForm>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-lg font-semibold">Change password</CardTitle>
                    <p className="text-sm text-neutral-600 dark:text-neutral-400">
                      Ensure your account is using a long, random password to stay secure.
                    </p>
                  </CardHeader>
                  <CardContent>
                    <ValidatedForm onSubmit={changePassword} className="space-y-6">
                      <div>
                        <Label
                          htmlFor="current-password"
                          className="text-sm font-semibold text-neutral-700 dark:text-neutral-300"
                        >
                          Current password
                        </Label>
                        <Input
                          id="current-password"
                          required
                          minLength={8}
                          maxLength={128}
                          type="password"
                          value={pwdCur}
                          onChange={(e) => setPwdCur(e.target.value)}
                          disabled={!user?.hasPassword}
                          className="mt-1"
                          placeholder="Enter your current password"
                        />
                      </div>
                      <div>
                        <Label
                          htmlFor="new-password"
                          className="text-sm font-semibold text-neutral-700 dark:text-neutral-300"
                        >
                          New password
                        </Label>
                        <Input
                          id="new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          type="password"
                          value={pwdNew}
                          onChange={(e) => setPwdNew(e.target.value)}
                          disabled={!user?.hasPassword}
                          className="mt-1"
                          placeholder="Enter your new password"
                        />
                        <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                          Password must be at least 8 characters long.
                        </p>
                      </div>
                      <div>
                        <Label htmlFor="confirm-new-password">Confirm new password</Label>
                        <Input
                          id="confirm-new-password"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          maxLength={128}
                          value={pwdConfirm}
                          onChange={(e) => setPwdConfirm(e.target.value)}
                          disabled={!user?.hasPassword}
                          className="mt-1"
                          validate={(value) => (value === pwdNew ? undefined : 'Passwords do not match.')}
                        />
                      </div>
                      <div className="flex justify-end">
                        <Button type="submit" variant="primary" size="md" disabled={!user?.hasPassword}>
                          Update password
                        </Button>
                      </div>
                      {!user?.hasPassword && (
                        <div className="text-xs text-neutral-500">Convert your account to set a password.</div>
                      )}
                    </ValidatedForm>
                  </CardContent>
                </Card>
              </div>
            </TabsContent>

            <TabsContent value="privacy">
              <AccountPrivacy />
            </TabsContent>
            <TabsContent value="resources">
              <ExtraResourcesPanel />
            </TabsContent>
          </Tabs>
        </div>
      </div>
      <HiddenPumpkin id="wick" className="ml-auto mt-2 flex" />
      <Modal
        open={convertOpen}
        onClose={() => setConvertOpen(false)}
        title="Convert to password account"
        subtitle="Set your credentials"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConvertOpen(false)}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" isLoading={convLoading}>
              Convert
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleConvert} />}
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="convert-email">Email</Label>
            <Input
              id="convert-email"
              maxLength={254}
              type="email"
              value={convEmail}
              onChange={(e) => setConvEmail(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="convert-username">Username</Label>
            <Input
              id="convert-username"
              minLength={3}
              maxLength={32}
              validate={usernameError}
              value={convUsername}
              onChange={(e) => setConvUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="convert-password">Password</Label>
            <Input
              id="convert-password"
              minLength={8}
              maxLength={128}
              type="password"
              value={convPassword}
              onChange={(e) => setConvPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <Label htmlFor="confirm-convert-password">Confirm password</Label>
            <Input
              id="confirm-convert-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              maxLength={128}
              value={convConfirm}
              onChange={(e) => setConvConfirm(e.target.value)}
              validate={(value) => (value === convPassword ? undefined : 'Passwords do not match.')}
            />
          </div>
        </div>
      </Modal>
    </div>
  );
}
