# Family Finance Tracker

A household money tracker for families: income, expenses, budgets and savings goals, built around **envelope budgeting**. Every bit of money that comes in gets a job, a family agrees on a split, and the app shows what is safe to spend.

Each household has one currency (USD, NGN and others), so a family in the US and a family in Nigeria can both use it. The app can read bank deposits but **never moves money**.

<p>
  <img src="docs/screenshots/home-light.png" width="240" alt="Home, light mode">
  <img src="docs/screenshots/home-dark.png" width="240" alt="Home, dark mode">
  <img src="docs/screenshots/pockets-light.png" width="240" alt="Pockets">
</p>
<p>
  <img src="docs/screenshots/approvals-light.png" width="240" alt="Approvals">
  <img src="docs/screenshots/transactions-light.png" width="240" alt="Transactions">
  <img src="docs/screenshots/settings-dark.png" width="240" alt="Settings, dark mode">
</p>

The screenshots use made-up data.

## What it does

- **Pockets and the ledger:** income lands in *Ready to assign*. Pockets (bills, spending, savings, goals, emergency) are funded from it. Balances are never stored: they are computed from transactions and pocket moves.
- **Split rules and approval:** a family sets fixed or percentage rules for each pocket. A proposed split is approved by an admin, then ticked off as the money is moved in the bank.
- **Guardrails:** bills with monthly reserves, a *Safe to spend* figure, cover moves between pockets, and locked pockets (money out waits 24 hours for an admin to confirm).
- **Bank deposits, read only:**
  - **Live link:** Plaid (Transactions product only) proposes new settled deposits for US banks.
  - **Statement upload:** a PDF or CSV statement, for banks with no live link. PDFs are read on the phone, and only money-in rows are sent.
  - Either way, an admin approves a deposit before it becomes income.
- **Everyday tools:** transactions with search and a month filter, budgets per category, savings goals, members with admin and member roles, phone and in-app alerts, more than one household per person.
- **Accounts and sessions:** email verification, password reset, fingerprint or face unlock (passkeys), auto sign-out after 10 idle minutes, and sign out of all devices.
- **Mobile first:** an installable PWA with pull to refresh, light and dark that follow the phone, and a slide-in menu.

## How it is built

| Part | Tech |
| --- | --- |
| Frontend | React, Vite, react-router, plain CSS (Manrope and Inter), hosted on Vercel |
| Backend | Fastify 5 (Node, ESM), `pg` straight to Postgres, argon2, JWT in an httpOnly cookie, hosted on Railway |
| Database | Supabase Postgres. Row level security is on for every table with no policies, so only the backend reads or writes data |
| Bank data | Plaid over plain HTTPS, with the access token encrypted (AES-256-GCM) |
| Passkeys | WebAuthn through `@simplewebauthn/server` |
| Errors | Sentry, off unless a DSN is set |

Layout: `backend/` (API, tests), `frontend/` (the app), `supabase/migrations/` (the schema), `docs/` (plans and research).

Design choices worth knowing:

- Every data route lives under `/households/:householdId/...` and every query filters by that household. Non-members get 404, not 403.
- Anything that touches more than one money row runs in a database transaction with a per-household lock, and the response is sent only after it commits.
- Money is `numeric` in the database, capped at a trillion and limited to two decimals.

## Run it locally

You need Node 22 or newer and a Postgres database.

1. **Backend:** copy `backend/.env.example` to `backend/.env` and fill in `DATABASE_URL`, `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and `APP_URL`. Then run `npm install` and `npm run dev` in `backend/`. Apply the files in `supabase/migrations/` to your database in order.
2. **Frontend:** run `npm install` and `npm run dev` in `frontend/`. The dev server proxies `/api` to the backend on port 3000.
3. **Optional features** use environment variables that are empty by default: Plaid (`PLAID_*`, `BANK_TOKEN_KEY`), web push (`VAPID_*`), email (`RESEND_API_KEY`) and Sentry (`SENTRY_DSN`). See `backend/.env.example`.

## Tests

Backend tests need a local Postgres database whose name ends in `_test`, set as `DATABASE_URL` in `backend/.env.test` (see `backend/.env.test.example`). The tests wipe and rebuild that database's `public` schema and refuse to run against anything else. Run `npm test` in `backend/`. GitHub Actions runs the backend tests and the frontend build on every push.

## Security

The app has had two source-level security audits, and the findings were fixed. The measures include:

- Rate limits on sign-up, login, reset and bank routes.
- Sessions that can be revoked, with a server-side check on every request.
- Tokens stored hashed, and bank tokens stored encrypted.
- A strict content security policy.
- Read-only bank access, with every deposit approved by an admin.
- An audit trail of who proposed and who approved each change.

Please report security problems privately rather than opening a public issue.

## Docs

- `docs/envelope-budgeting-plan.md`: the plan behind pockets, split rules and guardrails.
- `docs/real-money-research.md`: research on moving real money. Nothing is built from it yet.

## Status and next steps

Built and in use by one household. Planned or open:

- Inviting people who do not have an account yet (an admin can add existing users by email today), and role limits (any member can currently edit and delete).
- A live bank link for Nigerian banks. No Plaid equivalent is open to an individual developer yet, so statement upload covers that for now.
- Clearing optional fields (description, deadline) once they are set.
