import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { query, withTransaction } from '../db.js';

const MAX_PASSKEYS = 10;
const CHALLENGE_MINUTES = 5;

// The app's own address decides where a passkey works. APP_URL (or CORS_ORIGIN) is the frontend's address.
function site() {
  const url = new URL(process.env.APP_URL || process.env.CORS_ORIGIN || 'http://localhost:5173');
  return { rpID: url.hostname, origin: url.origin };
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const fromB64 = (s) => new Uint8Array(Buffer.from(s, 'base64url'));

const responseBody = {
  type: 'object',
  required: ['id', 'response'],
  properties: { id: { type: 'string', maxLength: 1400 }, response: { type: 'object' } },
};

// Fingerprint or face unlock. The phone proves who you are; the password always still works.
export default async function passkeyRoutes(app, { issueToken }) {
  const saveChallenge = async (challenge, userId, purpose) => {
    await query('delete from public.webauthn_challenges where expires_at < now()');
    await query(
      `insert into public.webauthn_challenges (challenge, user_id, purpose, expires_at)
       values ($1, $2, $3, now() + make_interval(mins => $4::int))`,
      [challenge, userId, purpose, CHALLENGE_MINUTES],
    );
  };
  // Challenges are single use: taking one removes it.
  const takeChallenge = async (challenge, purpose) => {
    const { rows } = await query(
      'delete from public.webauthn_challenges where challenge = $1 and purpose = $2 and expires_at > now() returning user_id',
      [challenge, purpose],
    );
    return rows[0] ?? null;
  };
  const challengeOf = (response) => {
    try {
      return JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString()).challenge ?? null;
    } catch {
      return null;
    }
  };

  app.get('/', { onRequest: [app.authenticate] }, async (request) => {
    const { rows } = await query(
      `select id, name, created_at as "createdAt", last_used_at as "lastUsedAt"
         from public.passkeys where user_id = $1 order by created_at`,
      [request.user.sub],
    );
    return { passkeys: rows };
  });

  app.delete(
    '/:id',
    { onRequest: [app.authenticate], schema: { params: { type: 'object', properties: { id: { type: 'string', format: 'uuid' } } } } },
    async (request, reply) => {
      const { rowCount } = await query('delete from public.passkeys where id = $1 and user_id = $2', [request.params.id, request.user.sub]);
      if (!rowCount) return reply.code(404).send({ error: 'Not found' });
      return reply.code(204).send();
    },
  );

  app.post('/register/options', { onRequest: [app.authenticate], config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (request, reply) => {
    const { rows: user } = await query('select id, email, name from public.users where id = $1', [request.user.sub]);
    const { rows: mine } = await query('select credential_id from public.passkeys where user_id = $1', [request.user.sub]);
    if (mine.length >= MAX_PASSKEYS) return reply.code(400).send({ error: `You can save up to ${MAX_PASSKEYS} phones. Remove one first.` });
    const { rpID } = site();
    const options = await generateRegistrationOptions({
      rpName: 'Family Finance',
      rpID,
      userName: user[0].email,
      userDisplayName: user[0].name,
      userID: new TextEncoder().encode(user[0].id),
      attestationType: 'none',
      excludeCredentials: mine.map((p) => ({ id: p.credential_id })),
      authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
    });
    await saveChallenge(options.challenge, request.user.sub, 'register');
    return options;
  });

  app.post(
    '/register/verify',
    {
      onRequest: [app.authenticate],
      config: { rateLimit: { max: 20, timeWindow: '1 hour' } },
      schema: {
        body: {
          type: 'object',
          required: ['response'],
          additionalProperties: false,
          properties: { response: responseBody, name: { type: 'string', maxLength: 60 } },
        },
      },
    },
    async (request, reply) => {
      const { response, name } = request.body;
      const challenge = challengeOf(response);
      const taken = challenge && (await takeChallenge(challenge, 'register'));
      if (!taken || taken.user_id !== request.user.sub) return reply.code(400).send({ error: 'That setup expired. Try again.' });
      const { rpID, origin } = site();
      let result;
      try {
        result = await verifyRegistrationResponse({
          response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        });
      } catch (err) {
        request.log.warn(err.message);
        return reply.code(400).send({ error: 'Could not verify this phone. Try again.' });
      }
      if (!result.verified) return reply.code(400).send({ error: 'Could not verify this phone. Try again.' });
      const { credential } = result.registrationInfo;
      const out = await withTransaction(async (client) => {
        const { rows } = await client.query('select count(*)::int as n from public.passkeys where user_id = $1', [request.user.sub]);
        if (rows[0].n >= MAX_PASSKEYS) return { code: 400, body: { error: `You can save up to ${MAX_PASSKEYS} phones. Remove one first.` } };
        const ins = await client.query(
          `insert into public.passkeys (user_id, credential_id, public_key, counter, transports, name)
           values ($1, $2, $3, $4, $5, $6) on conflict (credential_id) do nothing returning id`,
          [request.user.sub, credential.id, b64(credential.publicKey), credential.counter, credential.transports ?? null, (name || 'This phone').trim() || 'This phone'],
        );
        if (!ins.rowCount) return { code: 409, body: { error: 'This phone is already saved.' } };
        return { code: 201, body: { ok: true } };
      });
      return reply.code(out.code).send(out.body);
    },
  );

  // No email needed: the phone picks its own saved passkey, so this never reveals which emails have accounts.
  app.post('/login/options', { config: { rateLimit: { max: 60, timeWindow: '15 minutes' } } }, async () => {
    const { rpID } = site();
    const options = await generateAuthenticationOptions({ rpID, userVerification: 'required' });
    await saveChallenge(options.challenge, null, 'login');
    return options;
  });

  app.post(
    '/login/verify',
    {
      config: { rateLimit: { max: 60, timeWindow: '15 minutes' } },
      schema: { body: { type: 'object', required: ['response'], additionalProperties: false, properties: { response: responseBody } } },
    },
    async (request, reply) => {
      const fail = () => reply.code(401).send({ error: 'Fingerprint unlock did not work. Use your password.' });
      const { response } = request.body;
      const challenge = challengeOf(response);
      if (!challenge || !(await takeChallenge(challenge, 'login'))) return fail();
      const { rows } = await query(
        `select p.id, p.credential_id, p.public_key, p.counter::float8 as counter, p.transports,
                u.id as user_id, u.email, u.name, u.token_version
           from public.passkeys p join public.users u on u.id = p.user_id where p.credential_id = $1`,
        [response.id],
      );
      const p = rows[0];
      if (!p) return fail();
      const { rpID, origin } = site();
      let result;
      try {
        result = await verifyAuthenticationResponse({
          response, expectedChallenge: challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
          credential: { id: p.credential_id, publicKey: fromB64(p.public_key), counter: p.counter, transports: p.transports ?? undefined },
        });
      } catch (err) {
        request.log.warn(err.message);
        return fail();
      }
      if (!result.verified) return fail();
      await query('update public.passkeys set counter = $2, last_used_at = now() where id = $1', [p.id, result.authenticationInfo.newCounter]);
      issueToken(reply, { id: p.user_id, token_version: p.token_version });
      return { user: { id: p.user_id, email: p.email, name: p.name } };
    },
  );
}
