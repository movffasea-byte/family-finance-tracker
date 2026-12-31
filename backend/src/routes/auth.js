import argon2 from 'argon2';
import crypto from 'node:crypto';
import { pool, query } from '../db.js';
import { sendResetEmail, sendVerificationEmail } from '../email.js';
import { createFailureLimiter } from '../lib/rateLimit.js';
import { CURRENCIES, DEFAULT_CURRENCY } from '../lib/currency.js';
import passkeyRoutes from './passkeys.js';

const RESET_MINUTES = 30;
const RESET_COOLDOWN_SECONDS = 60;
const VERIFY_HOURS = 24;
const loginFailures = createFailureLimiter({ max: 10, windowMs: 15 * 60 * 1000 });
// Verified against when the email is unknown, so a miss takes as long as a hit.
const DUMMY_HASH = await argon2.hash('not-a-real-password');
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const cookieOptions = {
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production',
  maxAge: 60 * 60 * 24 * 7,
};

const credentials = {
  email: { type: 'string', format: 'email', maxLength: 254 },
  password: { type: 'string', minLength: 8, maxLength: 128 },
};

export default async function authRoutes(app) {
  const issueToken = (reply, user) => {
    const token = app.jwt.sign({ sub: user.id, tv: user.token_version ?? 0 }, { expiresIn: '7d' });
    reply.setCookie('token', token, cookieOptions);
  };
  app.register(passkeyRoutes, { prefix: '/passkeys', issueToken });

  // Stores a fresh verification token and emails the link. Email failures are logged, not thrown.
  const sendVerification = async (user, log) => {
    const token = crypto.randomBytes(32).toString('base64url');
    await query(
      `insert into public.email_verifications (user_id, token_hash, expires_at)
       values ($1, $2, now() + make_interval(hours => $3::int))`,
      [user.id, hashToken(token), VERIFY_HOURS],
    );
    const base = (process.env.APP_URL || process.env.CORS_ORIGIN || '').replace(/\/$/, '');
    try {
      await sendVerificationEmail(user.email, `${base}/verify-email?token=${token}`);
    } catch (err) {
      log.error(err, 'verification email failed');
    }
  };

  // Creates the user, a household and an admin membership in one transaction.
  app.post(
    '/register',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'name', 'householdName'],
          additionalProperties: false,
          properties: {
            ...credentials,
            name: { type: 'string', minLength: 1, maxLength: 100 },
            householdName: { type: 'string', minLength: 1, maxLength: 100 },
            currency: { type: 'string', enum: CURRENCIES, default: DEFAULT_CURRENCY },
          },
        },
      },
    },
    async (request, reply) => {
      const { email, password, name, householdName, currency } = request.body;
      const passwordHash = await argon2.hash(password);
      const client = await pool.connect();
      try {
        await client.query('begin');
        const userRes = await client.query(
          'insert into public.users (email, password_hash, name) values (lower($1), $2, $3) returning id, email, name',
          [email, passwordHash, name],
        );
        const user = userRes.rows[0];
        const hhRes = await client.query(
          'insert into public.households (name, currency) values ($1, $2) returning id, name, currency',
          [householdName, currency],
        );
        await client.query(
          "insert into public.memberships (user_id, household_id, role) values ($1, $2, 'admin')",
          [user.id, hhRes.rows[0].id],
        );
        await client.query('commit');
        issueToken(reply, user);
        await sendVerification(user, request.log);
        return reply.code(201).send({ user, household: hhRes.rows[0] });
      } catch (err) {
        await client.query('rollback');
        if (err.code === '23505') return reply.code(409).send({ error: 'Email already registered' });
        throw err;
      } finally {
        client.release();
      }
    },
  );

  app.post(
    '/login',
    {
      config: { rateLimit: { max: 60, timeWindow: '15 minutes' } },
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          additionalProperties: false,
          properties: credentials,
        },
      },
    },
    async (request, reply) => {
      const { email, password } = request.body;
      const key = email.toLowerCase();
      if (loginFailures.blocked(key))
        return reply.code(429).send({ error: 'Too many failed attempts. Wait 15 minutes, or reset your password.' });
      const { rows } = await query(
        'select id, email, name, password_hash, token_version from public.users where email = lower($1)',
        [email],
      );
      const user = rows[0];
      const ok = await argon2.verify(user ? user.password_hash : DUMMY_HASH, password).then((m) => m && Boolean(user));
      if (!ok) {
        loginFailures.fail(key);
        return reply.code(401).send({ error: 'Invalid email or password' });
      }
      loginFailures.clear(key);
      issueToken(reply, user);
      return { user: { id: user.id, email: user.email, name: user.name } };
    },
  );

  // Always answers the same way, so nobody can learn which emails have accounts.
  app.post(
    '/forgot-password',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['email'],
          additionalProperties: false,
          properties: { email: credentials.email },
        },
      },
    },
    async (request) => {
      // Always answers at once; the lookup and the email happen after, so timing reveals nothing.
      const email = request.body.email;
      void (async () => {
        const found = await query('select id, email from public.users where email = lower($1)', [email]);
        const user = found.rows[0];
        if (!user) return;
        const recent = await query(
          `select count(*)::int as n from public.password_resets
            where user_id = $1 and created_at > now() - make_interval(secs => $2::int)`,
          [user.id, RESET_COOLDOWN_SECONDS],
        );
        if (recent.rows[0].n > 0) return;
        const token = crypto.randomBytes(32).toString('base64url');
        await query(
          `insert into public.password_resets (user_id, token_hash, expires_at)
           values ($1, $2, now() + make_interval(mins => $3::int))`,
          [user.id, hashToken(token), RESET_MINUTES],
        );
        const base = (process.env.APP_URL || process.env.CORS_ORIGIN || '').replace(/\/$/, '');
        await sendResetEmail(user.email, `${base}/reset-password?token=${token}`);
      })().catch((err) => request.log.error(err, 'password reset failed'));
      return { ok: true };
    },
  );

  app.post(
    '/reset-password',
    {
      config: { rateLimit: { max: 10, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['token', 'password'],
          additionalProperties: false,
          properties: {
            token: { type: 'string', minLength: 20, maxLength: 200 },
            password: credentials.password,
          },
        },
      },
    },
    async (request, reply) => {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const found = await client.query(
          `select user_id from public.password_resets
            where token_hash = $1 and used_at is null and expires_at > now()
              for update`,
          [hashToken(request.body.token)],
        );
        if (!found.rowCount) {
          await client.query('rollback');
          return reply.code(400).send({ error: 'This reset link is invalid or has expired. Request a new one.' });
        }
        const userId = found.rows[0].user_id;
        const passwordHash = await argon2.hash(request.body.password);
        // Following a reset link proves the inbox is theirs, so it also verifies the email.
        await client.query(
          'update public.users set password_hash = $2, token_version = token_version + 1, email_verified_at = coalesce(email_verified_at, now()) where id = $1',
          [userId, passwordHash],
        );
        await client.query('delete from public.passkeys where user_id = $1', [userId]);
        await client.query(
          'update public.password_resets set used_at = now() where user_id = $1 and used_at is null',
          [userId],
        );
        await client.query('commit');
        reply.clearCookie('token', { path: '/' });
        return { ok: true };
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  );

  app.post(
    '/verify-email',
    {
      config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['token'],
          additionalProperties: false,
          properties: { token: { type: 'string', minLength: 20, maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const client = await pool.connect();
      try {
        await client.query('begin');
        const found = await client.query(
          `select user_id from public.email_verifications
            where token_hash = $1 and used_at is null and expires_at > now()
              for update`,
          [hashToken(request.body.token)],
        );
        if (!found.rowCount) {
          await client.query('rollback');
          return reply.code(400).send({ error: 'This confirmation link is invalid or has expired. Log in to get a new one.' });
        }
        const userId = found.rows[0].user_id;
        await client.query('update public.users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [userId]);
        await client.query('update public.email_verifications set used_at = now() where user_id = $1 and used_at is null', [userId]);
        await client.query('commit');
        return { ok: true };
      } catch (err) {
        await client.query('rollback').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  );

  app.post('/resend-verification', { onRequest: [app.authenticateAny], config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const { rows } = await query('select id, email, email_verified_at from public.users where id = $1', [request.user.sub]);
    const user = rows[0];
    if (!user) return reply.code(401).send({ error: 'Not authenticated' });
    if (user.email_verified_at) return { ok: true };
    const recent = await query(
      `select count(*)::int as n from public.email_verifications
        where user_id = $1 and created_at > now() - make_interval(secs => $2::int)`,
      [user.id, RESET_COOLDOWN_SECONDS],
    );
    if (recent.rows[0].n > 0) return reply.code(429).send({ error: 'Wait a minute before asking for another email.' });
    await sendVerification(user, request.log);
    return { ok: true };
  });

  app.post('/logout', async (request, reply) => {
    // Revoke this token too, so a copied cookie stops working. Best effort: logging out must never fail.
    try {
      await request.jwtVerify();
      await query('update public.users set token_version = token_version + 1 where id = $1', [request.user.sub]);
    } catch {
      /* no valid session: just clear the cookie */
    }
    reply.clearCookie('token', { path: '/' });
    return { ok: true };
  });

  // Profile photo: a small square JPEG as a data URL. Only the signed-in user can set or clear their own.
  const MAX_AVATAR_BYTES = 100 * 1024;
  const jpegDataUrl = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/;
  app.put(
    '/avatar',
    {
      onRequest: [app.authenticate],
      schema: { body: { type: 'object', required: ['image'], additionalProperties: false, properties: { image: { type: 'string', maxLength: 150000 } } } },
    },
    async (request, reply) => {
      const m = jpegDataUrl.exec(request.body.image);
      const bytes = m ? Buffer.from(m[1], 'base64') : null;
      const isJpeg = bytes && bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      if (!isJpeg) return reply.code(400).send({ error: 'Choose a JPEG photo.' });
      if (bytes.length > MAX_AVATAR_BYTES) return reply.code(400).send({ error: 'That photo is too large.' });
      await query('update public.users set avatar = $2 where id = $1', [request.user.sub, request.body.image]);
      return { ok: true };
    },
  );
  app.delete('/avatar', { onRequest: [app.authenticate] }, async (request) => {
    await query('update public.users set avatar = null where id = $1', [request.user.sub]);
    return { ok: true };
  });

  // Ends every session on every device (this one too).
  app.post('/logout-all', { onRequest: [app.authenticateAny] }, async (request, reply) => {
    await query('update public.users set token_version = token_version + 1 where id = $1', [request.user.sub]);
    await query('delete from public.passkeys where user_id = $1', [request.user.sub]);
    reply.clearCookie('token', { path: '/' });
    return { ok: true };
  });

  app.get('/me', { onRequest: [app.authenticateAny] }, async (request, reply) => {
    const { rows } = await query(
      'select id, email, name, avatar, (email_verified_at is not null) as "emailVerified" from public.users where id = $1',
      [request.user.sub],
    );
    if (!rows.length) return reply.code(401).send({ error: 'Not authenticated' });
    return { user: rows[0] };
  });
}
