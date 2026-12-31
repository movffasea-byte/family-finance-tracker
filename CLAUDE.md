# Family Finance Tracker

Household money tracker (income, expenses, budgets, savings goals) for families. Each household has one currency (`households.currency`, ISO code; short list in `backend/src/lib/currency.js`, default NGN). The frontend formats money through `src/format.js`, which follows the active household. Currencies without 2 decimals need `lib/split.js` and `lib/bills.js` changed first.

## Stack
- `backend/`: Fastify (Node, ESM), `pg` straight to the Supabase Postgres, argon2 password hashes, JWT in an httpOnly cookie.
- `frontend/`: React with Vite and react-router, plain CSS in `src/styles.css`.
- `supabase/migrations/`: the schema. RLS is on for every table with no policies, so only the backend (server-side connection) reads or writes data.

## Commands
- Backend: `npm run dev` or `npm start` in `backend/`. Needs `backend/.env` (see `.env.example`: DATABASE_URL, JWT_SECRET, CORS_ORIGIN, PORT).
- Backend tests: `npm test` in `backend/`. Needs a local Postgres database ending in `_test`, set as DATABASE_URL in `backend/.env.test` (see `.env.test.example`). The tests wipe and rebuild its `public` schema, and refuse to run against anything else.
- Frontend: `npm run dev` or `npm run build` in `frontend/`. Dev proxies `/api` to the backend on port 3000. `VITE_API_URL` is set only in production.

## Conventions
- All data routes live under `/households/:householdId/...` and use the `requireMember` preHandler (`backend/src/plugins/membership.js`). Every query filters by household id.
- Validate request bodies and params with Fastify JSON schema. Return 404 (not 403) for households the caller isn't in.
- Money is `numeric` in the database and returned as numbers via `::float8`.
- Frontend pages fetch with `useLoad` and call the backend through `src/api.js`. Every page handles loading, error and empty states. Mobile-first.
- Design: flat fintech look (Chime-style Home, OnePay-style pocket cards): off-white page, white surfaces with a hairline border, an accordion side menu (a slide-in panel opened by the menu button on phones, a fixed 260px sidebar on wide screens: profile at the top, a teal Add a transaction button, Home, Money group with Pockets, Transactions, Approvals (count), Budgets, Goals, Household group with Members and Settings, Alerts, Log out; the group holding the current page opens itself; the profile photo is a 256px JPEG data URL in `users.avatar`, set on the Profile page), a green deposit card for new bank deposits, pockets as gradient cards coloured by kind (bill purple, spending blue, savings lime, goal and emergency teal), palette from the logo (teal brand, purple accent and links). Light and dark follow the phone (`prefers-color-scheme`): every colour is a variable in `:root`, with the dark set in one media block in `styles.css`; never hard-code a surface or text colour. Money in is green (`--pos`). New Year touches (`src/season.js`: 31 Dec to 7 Jan by the phone's date) add gold sparkle to the splash, one confetti burst and a plan card on Home, then switch off by themselves. Manrope headings and money, Inter body, outline icons on the nav tabs (`src/icons.jsx`), CSS-only motion that respects reduced motion. Keep the teal hero card on Home as the one bold element.

## Envelope budgeting (plan: `docs/envelope-budgeting-plan.md`)
- Phase 1 (pockets and the ledger) is built. Pocket balances and Ready to assign are never stored: `backend/src/lib/ledger.js` computes them from `transactions` and `pocket_moves`. Income lands in Ready to assign; expenses may name a `pocketId`.
- Any write that touches more than one money row uses `withTransaction` (`backend/src/db.js`) plus `lockHousehold` (`lib/ledger.js`). Compare money in SQL as numeric, not as JS floats.
- Admin-only routes add `requireAdmin` (`plugins/membership.js`) after `requireMember`: members get 403, non-members still get 404.
- Migrations are applied to Finance DB by the owner, never by Claude.
- Phase 2 (split rules and approval) is built: `lib/split.js` is a pure kobo-based function; proposing is open to members, approve/discard/rule edits are admin-only; approving takes the household lock and re-checks Ready to assign inside the transaction.
- Phase 3 (guardrails) is built: bills with monthly reserves (`lib/bills.js`), safe to spend, cover moves (`kind: 'cover'`), locked pockets (moves out become `pending` for 24 hours; only `done` moves count in `ledger.js`; admin confirms, anyone cancels), and goals are goal-kind pockets (`savings_goals` is kept as `savings_goals_legacy`). Opening moves do not touch Ready to assign.
- Never call `reply.send` inside `withTransaction`: return `{ code, body }` and send after it commits, so clients never see a success before the data is committed.
- Phase 4 is a research document only: `docs/real-money-research.md`. No provider SDKs, keys or transfer code are added until the owner signs off on it.

## Bank deposits, sessions and monitoring
- Read-only bank link (Plaid, Transactions product only, `PLAID_ENV=production` on the free trial): `routes/bank.js` (admin only), `lib/plaid.js` (plain HTTPS, test hook `setPlaidCaller`), `lib/bankSync.js` (hourly, proposes settled incoming deposits only), `lib/secretBox.js` (AES-256-GCM for the stored token, key `BANK_TOKEN_KEY`). Statement upload (`POST /bank/statement`, `lib/statement.js`, admin only, CSV read in the browser and sent as text; PDF statements are read on the phone by `frontend/src/pdfStatement.js` with `pdfjs-dist`, loaded only when a PDF is chosen, which keeps just the money-in rows and sends them as CSV; tested against one bank's table layout) proposes money-in rows the same way, with a per-row fingerprint (`import_key`) so re-uploads never double up; for banks with no live link (Nigeria). Approving a proposed deposit creates an income transaction. The app never moves money.
- Fingerprint/face unlock: WebAuthn passkeys (`routes/passkeys.js`, `@simplewebauthn/server`, frontend `src/passkeys.js`): platform authenticator, user verification required, discoverable login (no email needed). The relying party is the host of `APP_URL` (else `CORS_ORIGIN`). Password reset and log-out-everywhere delete all passkeys. The password always still works.
- Sessions: JWT carries `tv`, compared with `users.token_version` in `authenticateAny`; password reset and `POST /auth/logout-all` bump it. The frontend signs out after 10 idle minutes (`auth.jsx`).
- Monitoring: `/health/ready` checks the database; `lib/sentry.js` is on only when `SENTRY_DSN` is set; CI is `.github/workflows/ci.yml`.

## Not built yet
- Inviting members to a household, showing who created a transaction, clearing optional fields (description, deadline) once set, role limits (any member can currently edit and delete).
