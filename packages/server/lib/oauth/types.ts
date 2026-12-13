export interface OAuthProfile {
  id: string;
  email: string | null;
  username: string | null;
  avatarUrl: string | null;
}

export interface OAuthProvider {
  name: string;
  getAuthorizationUrl(state: string, redirectUriOverride?: string): string;
  exchangeCode(code: string, redirectUriOverride?: string): Promise<{ accessToken: string; expiresIn?: number }>;
  fetchProfile(accessToken: string): Promise<OAuthProfile>;
}
