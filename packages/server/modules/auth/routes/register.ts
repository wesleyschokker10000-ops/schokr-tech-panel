/**
 * User registration route
 */
import { requireFeature } from '../../../lib/features';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../../../lib/hono-env';
import { randomUUID } from 'node:crypto';
import { createPasswordService } from '../../../lib/password';
import { registerSchema } from '../../../lib/auth/validation';
import { extractSessionMetadata, extractIp } from '../../../lib/auth/session-helpers';
import { createRateLimiter } from '../../../lib/ratelimit';
import { createDefaultTenant, processReferralCode } from '../../../lib/auth/registration';
import { canonicalizeEmail, isDisposableEmailDomain } from '../../../lib/auth/email';
import { setSessionCookie } from './cookies';
import { zodErrorResponse, verifyCapIfEnabled } from '../helpers';
import { reserveAccountIdentities } from '../../../lib/auth/identities';
import { randomDiscriminator } from '../../../lib/users/profile';

const router = new Hono<AppEnv>();

// [POST /register] Creates a new user account, default tenant, and processes referral codes
router.post('/', async (c: Context<AppEnv>) => {
  const cfg = c.get('config');
  const { client } = c.get('db');
  await requireFeature(client, 'registrations');
  const sessions = c.get('sessions');
  const audit = c.get('audit');
  const passwords = createPasswordService(cfg);

  const ipLimiter = createRateLimiter(c.get('redis'), 'auth:register:ip', {
    limit: 5,
    windowSeconds: 3600,
    disabled: c.get('config').security?.disableRateLimits,
  });
  const ipCheck = await ipLimiter(extractIp(c) || 'unknown');
  if (!ipCheck.allowed) {
    return c.json({ error: 'Too many registration attempts. Please wait and try again.' }, 429);
  }

  const body = await c.req.json().catch(() => ({}));
  const parse = registerSchema.safeParse(body);

  if (!parse.success) {
    return c.json(zodErrorResponse(parse.error), 400);
  }

  const { email, username, password, referralCode } = parse.data;

  const capError = await verifyCapIfEnabled(c, body);
  if (capError) return capError;

  // Block disposable inboxes and collapse +tag / gmail-dot aliases to one
  // canonical key, so a single real inbox cannot mint many "unique" accounts.
  if (isDisposableEmailDomain(email)) {
    return c.json({ error: 'Disposable email addresses are not allowed' }, 400);
  }
  const emailCanonical = canonicalizeEmail(email);

  const existing = (await client`
    SELECT id FROM users WHERE emailCanonical = ${emailCanonical} OR email = ${email} OR lower(username) = ${username.toLowerCase()} LIMIT 1
  `) as { id: string }[];
  if (existing.length) {
    return c.json({ error: 'Email or username already in use' }, 409);
  }

  const id = randomUUID();
  const passwordHash = await passwords.hashPassword(password);
  await client.begin(async (handle) => {
    const tx = handle as typeof client;
    const [{ count }] = await tx`SELECT COUNT(*) as count FROM users`;
    const isAdmin = Number(count) === 0;
    await tx`
    INSERT INTO users ${tx([
      {
        id,
        email,
        emailCanonical,
        username,
        discriminator: randomDiscriminator(),
        passwordHash,
        discordId: null,
        isAdmin,
        createdAt: new Date().toISOString(),
      },
    ])}
  `;
    await reserveAccountIdentities(tx, id, { email, username });
    if (isAdmin)
      await tx`INSERT INTO auth_identity_keys ${tx([{ id: 'bootstrap-admin', userId: id, kind: 'bootstrap' }])}`;
  });

  const session = await sessions.issue(id);

  // Attach IP and User-Agent to the session record
  const { ip, userAgent } = extractSessionMetadata(c);
  await client`UPDATE user_sessions SET ip = ${ip}, userAgent = ${userAgent} WHERE id = ${session.id}`;

  await audit.log(id, 'auth:register', 'user', {
    ip: extractIp(c),
    userAgent: c.req.header('user-agent') || null,
  });
  await audit.log(id, 'auth:success', 'user', {
    ip: extractIp(c),
    userAgent: c.req.header('user-agent') || null,
  });
  await audit.log(id, 'session:issue', 'user', { metadata: { sessionId: session.id } });

  const { tenantId } = await createDefaultTenant(c, id, email, username);
  if (!tenantId) {
    // Keep registration atomic from the user's perspective.
    // If tenant bootstrap fails, remove the partial account and session.
    await sessions.revoke(session.token).catch(() => {});
    await client`DELETE FROM users WHERE id = ${id}`;
    return c.json({ error: 'Registration failed while creating your tenant. Please try again.' }, 503);
  }

  if (referralCode) {
    await processReferralCode(c, { referralCode, userId: id, tenantId });
  }

  setSessionCookie(c, session.token);
  return c.json({ token: session.token, userId: id }, 201);
});

export default router;
