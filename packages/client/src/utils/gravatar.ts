async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getGravatarUrl(
  email: string | null | undefined,
  size: number = 80,
  options?: { forceDefault?: boolean },
): Promise<string | null> {
  if (!email) return null;

  const trimmedEmail = email.trim().toLowerCase();
  const hash = await sha256(trimmedEmail);
  const force = options?.forceDefault ? '&f=y' : '';
  return `https://www.gravatar.com/avatar/${hash}?s=${size}&d=identicon${force}`;
}
