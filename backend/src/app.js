import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { query } from './db.js';
import authRoutes from './routes/auth.js';
import householdRoutes from './routes/households.js';
import categoryRoutes from './routes/categories.js';
import transactionRoutes from './routes/transactions.js';
import budgetRoutes from './routes/budgets.js';
import billRoutes from './routes/bills.js';
import summaryRoutes from './routes/summary.js';
import pocketRoutes from './routes/pockets.js';
import pocketMoveRoutes from './routes/pocketMoves.js';
import splitRuleRoutes from './routes/splitRules.js';
import allocationRoutes from './routes/allocations.js';
import notificationRoutes from './routes/notifications.js';
import bankRoutes from './routes/bank.js';
import { reportError } from './lib/sentry.js';

export function buildApp() {
  const app = Fastify({ logger: true, trustProxy: Number(process.env.TRUST_PROXY_HOPS ?? 1) });

  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET is required and must be at least 32 characters');

  // Log the real error, but never send internals (hosts, IPs, stack details) to clients.
  app.setErrorHandler((error, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) {
      request.log.error(error);
      reportError(error);
    } else request.log.warn(error.message);
    if (status >= 500) {
      return reply.code(status).send({ error: 'Something went wrong on our side. Try again in a moment.' });
    }
    return reply.code(status).send({ error: error.message });
  });

  // Responses hold private money data: never let a browser or proxy cache them.
  app.addHook('onSend', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  // Money has at most two decimals everywhere (schemas already cap the size).
  app.addHook('preHandler', async (request, reply) => {
    const b = request.body;
    if (!b || typeof b !== 'object') return;
    for (const key of ['amount', 'targetAmount']) {
      const v = b[key];
      if (typeof v === 'number' && Math.round(v * 100) / 100 !== v)
        return reply.code(400).send({ error: 'Use at most two decimal places for money.' });
    }
  });

  app.register(cors, { origin: process.env.CORS_ORIGIN, credentials: true });
  app.register(cookie);
  // Only routes that opt in with config.rateLimit are limited (sign-up, password reset, email resend).
  app.register(rateLimit, { global: false, allowList: () => process.env.RATE_LIMIT_OFF === '1' });
  app.register(jwt, {
    secret: process.env.JWT_SECRET,
    cookie: { cookieName: 'token', signed: false },
  });

  // Any signed-in user, verified or not (used for /me and resending the verification email).
  // The token carries the user's token_version; bumping it (password reset, log out everywhere) ends every older session.
  app.decorate('authenticateAny', async (request, reply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'Not authenticated' });
    }
    const { rows } = await query('select email_verified_at, token_version from public.users where id = $1', [request.user.sub]);
    if (!rows.length || (request.user.tv ?? 0) !== rows[0].token_version) {
      return reply.code(401).send({ error: 'Not authenticated' });
    }
    request.emailVerified = Boolean(rows[0].email_verified_at);
  });

  // Signed in AND email verified: every data route uses this.
  app.decorate('authenticate', async (request, reply) => {
    await app.authenticateAny(request, reply);
    if (reply.sent) return;
    if (!request.emailVerified) return reply.code(403).send({ error: 'Confirm your email to continue.', code: 'email_not_verified' });
  });

  app.get('/health', async () => ({ ok: true }));
  // For uptime monitors: also proves the database answers.
  app.get('/health/ready', async (request, reply) => {
    try {
      await query('select 1');
      return { ok: true };
    } catch (err) {
      request.log.error(err);
      return reply.code(503).send({ ok: false });
    }
  });
  app.register(authRoutes, { prefix: '/auth' });
  app.register(householdRoutes, { prefix: '/households' });
  app.register(notificationRoutes, { prefix: '/notifications' });
  const scoped = '/households/:householdId';
  app.register(categoryRoutes, { prefix: `${scoped}/categories` });
  app.register(transactionRoutes, { prefix: `${scoped}/transactions` });
  app.register(budgetRoutes, { prefix: `${scoped}/budgets` });
  app.register(billRoutes, { prefix: `${scoped}/bills` });
  app.register(summaryRoutes, { prefix: `${scoped}/summary` });
  app.register(pocketRoutes, { prefix: `${scoped}/pockets` });
  app.register(pocketMoveRoutes, { prefix: `${scoped}/pocket-moves` });
  app.register(splitRuleRoutes, { prefix: `${scoped}/split-rules` });
  app.register(allocationRoutes, { prefix: `${scoped}/allocations` });
  app.register(bankRoutes, { prefix: `${scoped}/bank` });

  return app;
}
