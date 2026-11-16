# Real money: research for Phase 4

**Status:** research only, written 2026-11-16. No provider SDKs, keys or transfer code are in the repo, and none are added until the owner signs off on this document.
**Question:** can the app move money for the family, instead of only recording where it should go?

This is a technical and product research note, not legal advice. Anything marked **Unverified** came from a secondary source or a snippet, and must be checked against the provider's current page or a Nigerian lawyer before it is relied on.

---

## 1. Summary and recommendation

- What the app needs: take money that has arrived in a bank account and put it where its job says (rent, savings, emergency). Today the owner does this by hand in a bank or savings app.
- **The hard part is not sending money. It is getting it out of a personal bank account.** The payment providers below can pay money out of a *provider balance*. None of them can reach into a personal account and move money, unless the account holder signs a direct-debit mandate, and that route needs a registered business as the merchant.
- Every API option needs the app's operator to be a **registered business** with the provider. A personal developer account is not enough (Paystack states this for Transfers; see §3).
- Moving real money also puts the app near regulated activity (§5) and raises the security bar a lot (§6).

**Recommendation: do not build automated transfers now.** Instead:

1. **Phase 4a (recommended, small): a "Move it in your bank" checklist.** After a split is approved, show the exact amount per destination, a copy button, and a "Mark as done" tick. The app stays a record, and the owner keeps control of the real money. This fits the person the app is for: it adds friction before money moves, which is the design goal.
2. **Use the bank's own tools for the automatic part.** Many Nigerian banks and savings apps offer scheduled or standing transfers between a person's own accounts. That gives automation without the app holding keys or licences. Check what the family's banks offer.
3. **Revisit real-money integration only if** the family registers a business, wants payouts to people other than themselves (for example salaries or school fees), and accepts the compliance work in §5 and §6.

Rough effort estimates are in §7.

---

## 2. What "move money" could mean

| Flow | Example | Possible with an API? |
|---|---|---|
| A. Pay out from a provider balance to a bank account | Pay school fees from the app | Yes, with a registered business (Paystack Transfers) |
| B. Pull from the family's bank account into the app | Move the salary out of the bank | Only through a customer-signed direct-debit mandate (Mono Direct Debit, Paystack Direct Debit) |
| C. Move between the owner's own accounts at different banks | Current account to a savings app | No simple third-party API found. Bank-native standing orders are the realistic route |
| D. Read balances to check that the money arrived | Confirm the salary landed | Open banking or account-linking providers (Mono Connect). Read-only |

For this app, flow C is the real need, and it is the one with no clean API route.

---

## 3. Providers

### 3.1 Paystack Transfers (payout from a Paystack balance)

The project already uses the Paystack name in the owner's stack, but nothing in this repo calls Paystack today.

What the sources say:

- **Eligibility:** only a **Registered Business** can use Transfers. A Starter business has to upgrade, which needs a business registration document and a corporate account. (Paystack support pages via search; official docs page itself was not fetchable.)
- **How it works:** create a transfer *recipient* (a `nuban` recipient for a Nigerian bank account), generate a unique `reference`, then call Initiate Transfer with the recipient and the reference. The final result arrives by **webhook** (`transfer.success`, `transfer.failed`, `transfer.reversed`). Live transfers usually take seconds to a few minutes.
- **Idempotency:** the `reference` prevents double crediting. Paystack recommends a v4 UUID of at most 100 characters. If a request fails, **retry with the same reference**; a new reference is a new request.
- **OTP:** by default each transfer needs an OTP confirmation. It can be switched off in the dashboard preferences, and **bulk transfers require it to be off**. Switching it off removes a safety step (see §6).
- **Where the money comes from:** the example request pays `source: balance`, meaning the Paystack balance. The money must first be in that balance, which is a top-up from a corporate bank account. **This is why Paystack Transfers does not solve flow C.** It pays out of Paystack, not out of a personal bank account.
- **Fees (Unverified):** a support snippet lists NGN 10 for transfers of NGN 5,000 and below and NGN 25 for NGN 5,001 to NGN 50,000. Higher bands and any stamp duty were not confirmed. Check the live pricing page.

### 3.2 Mono (open banking and direct debit)

- **Direct Debit:** a business creates a *mandate* on the customer's account through one API, and the **customer must authorise each mandate** (by e-mandate or a signed document) before any debit. It runs on NIBSS infrastructure, is open to Nigerian businesses, and settlement can be instant or next day. This is flow B.
- **Connect / DirectPay:** account linking and account-to-account payments. Connect is mainly for reading account data (flow D).
- **Requirements and pricing (not found):** no official rate card or KYB checklist was found. Treat pricing as sales-led until Mono confirms otherwise.
- **Own-account moves:** Mono's products are built around a business collecting from, or reading, customer accounts. A person moving money between their own two accounts is not a described use case.

### 3.3 Other options worth a look later

Paystack Direct Debit, Flutterwave, and Monnify direct debits appeared in results. They share the same shape: a registered merchant, customer mandates for pulls, and payouts from a balance. No reason found to prefer one over another for this app. Compare them only if the owner decides to proceed.

---

## 4. Which option fits which need

| Need | Best fit | Notes |
|---|---|---|
| Tell the owner exactly what to move, and track that it was done | Phase 4a checklist | No provider, no licence, no keys |
| Automatic monthly move to savings between the owner's own accounts | Bank standing order | Outside the app |
| Pay a bill or fee to someone else from the app | Paystack Transfers | Registered business; funded balance |
| Pull salary out of the bank into the app | Direct debit mandate | Registered business; customer signs a mandate |
| Check that income actually arrived | Mono Connect | Read only; still a provider relationship |

---

## 5. Regulatory considerations (CBN and data protection)

Not legal advice. Findings and gaps:

- **CBN open banking framework (Feb 2021).** It covers banks, payment service banks, mobile money operators, licensed payment service providers and third-party providers. Access is **tiered**: unlicensed participants get the lowest tier of data, participants in the CBN sandbox get a wider tier, and the highest tier needs a CBN licence. The exact tier-to-data table was not visible in what I could read.
- **Licensing for initiating payments.** I did **not** find a clear statement of which licence an app needs to *initiate* transfers itself. The usual route for small teams is to **sit behind a licensed provider** (Paystack, Mono, a bank) and never hold customer funds or initiate transfers under their own authority. Whether even that is enough for a family-only app should be confirmed with a Nigerian fintech lawyer before launch.
- **Holding funds.** An app that **holds** other people's money (a wallet) is in a much heavier category than one that only instructs a licensed provider. The design here (a ledger of intentions, with providers doing the moving) stays on the lighter side. Do not add a wallet.
- **Data protection (NDPA 2023, in force June 2023).** The NDPC's 2025 directive requires registration for data controllers and processors "of major importance". The threshold for a small family app is **not clear** from what I found. Registration fees were reported inconsistently (NGN 10,000 to NGN 250,000 across sources, **Unverified**). Check the NDPC directive text. Financial data was not singled out as a special category in the results, but bank account details are sensitive in practice.
- **Direct debit rules.** The CBN has published guidelines for the direct debit scheme and bill payments in Nigeria. Any direct-debit design should be checked against them.

---

## 6. Security requirements if this is ever built

These are conditions for starting, not nice-to-haves.

1. **Secrets.** Provider keys live only in Railway variables (and test keys in `.env.test`-style local files that are gitignored). Never in the repo, in logs, or in error messages. Use separate **test and live** keys. Rotate on any suspicion of leakage. The existing 500-error handler already hides internals, and must stay that way.
2. **Webhook verification.** Paystack signs events with an `x-paystack-signature` header: an **HMAC-SHA512 of the raw request body**, keyed with the secret key. Verify against the **raw bytes** (not re-serialised JSON), compare in constant time, and reject anything that fails before touching the database. Optionally also allow-list Paystack's source IPs, taking care with proxy headers. Do not trust a webhook to mean "money moved" without also fetching the transfer's status from the provider.
3. **Idempotency.** Create the transfer reference **inside the same database transaction** that records the approved move, and store it with a unique constraint. Retry a failed call with the **same** reference. Never generate a new one on retry. Handle the `transfer.reversed` event by reversing the matching ledger move.
4. **Two-person approval.** The person who proposes a transfer must not be the person who approves it. This builds on the existing `proposed`, `approved`, `discarded` allocation flow and the admin-only approve step. Add a rule that an admin cannot approve their own proposal, and require a second admin above a set amount.
5. **Cooling-off.** Reuse the locked-pocket 24-hour wait for any real-money withdrawal from a locked pocket. Real money should never move faster than the in-app money does today.
6. **Recipient allow-list.** Transfer only to **pre-approved recipients**, added by an admin, with a delay before first use. Never accept an account number inside a transfer request.
7. **Keep the OTP on.** Do not disable Paystack's transfer OTP to make automation easier. If bulk transfers force it off, do not use bulk.
8. **Limits and a kill switch.** Daily and per-transfer caps, enforced in the backend, plus a single setting that stops all outgoing transfers immediately.
9. **Audit trail.** Every real-money action records who, what, when, the provider reference, and the provider's reported result. The ledger is already append-only for moves, which helps.
10. **Reconciliation.** A scheduled job that compares the ledger against provider records and flags any mismatch to an admin.
11. **Test mode first.** Provider test mode always returns success for Paystack transfers, so it cannot prove failure handling. Failure and reversal paths need explicit tests with simulated webhooks.
12. **Data minimisation.** Store the provider's recipient code, not full account numbers, where possible.

---

## 7. Estimated work

| Option | Rough effort | Lead time before work starts |
|---|---|---|
| **4a. "Move it in your bank" checklist** (copy buttons, mark done, history) | 1 to 2 days | None |
| **4b. Paystack payouts to pre-approved recipients** (recipients, initiate, webhook, reconcile, two-person approval, caps, tests) | About 2 to 3 weeks | Business registration and a corporate account, Paystack upgrade, legal check |
| **4c. Direct-debit pull plus payouts** (mandate flow, authorisation UX, failure handling, reversals) | About 4 to 6 weeks | Everything in 4b, plus provider onboarding and CBN direct-debit guideline review |

Estimates assume one developer and the security list in §6. They exclude registration time, which is outside the code.

---

## 8. Decisions for the owner

1. Do you want Phase 4a (the checklist) built? It needs no sign-off beyond a yes.
2. Is there any wish to move money to people other than the family? If not, 4b and 4c are not worth their cost.
3. Will the family register a business? Without that, no API option is available.
4. Should the lawyer and data-protection questions in §5 be answered before any real-money work?

## 9. What was verified and what was not

- **Confirmed from provider pages or search excerpts of them:** Paystack Registered Business requirement; transfer flow (recipient, reference, initiate, webhook); reference retry rule; OTP toggle and the bulk-transfer OTP rule; webhook signature scheme (HMAC-SHA512 of the payload, header `x-paystack-signature`); Mono Direct Debit mandate model and NIBSS basis; CBN open banking tier model.
- **Not confirmed (check before relying):** Paystack fee bands beyond NGN 50,000 and stamp duty; Paystack source IP list; Mono pricing and KYB; which CBN licence a third party needs to initiate transfers; NDPC registration thresholds and fees.
- Paystack's own docs and pricing pages returned HTTP 403 to my fetch tool, so some points rest on search excerpts and a docs mirror.

## 10. Sources

- Paystack, [Single Transfers](https://paystack.com/docs/transfers/single-transfers/) and [Bulk Transfers](https://paystack.com/docs/transfers/bulk-transfers/)
- Paystack Support, [Can I receive an OTP to authorise my transfers](https://support.paystack.com/hc/en-us/articles/360009973339-Can-I-receive-an-OTP-to-authorise-my-transfers)
- Paystack, [Webhooks](https://paystack.com/docs/payments/webhooks/)
- Paystack Support, [Direct Debit Overview](https://support.paystack.com/en/articles/2124930)
- Mono, [Mono Direct Debit is live](https://withmono.vercel.app/blog/mono-direct-debit-is-live) and [Comparing Mono DirectPay and Direct Debit](https://withmono.vercel.app/blog/comparing-mono-directpay-and-mono-direct-debit)
- CBN, [Regulatory Framework on Open Banking in Nigeria (2021)](https://www.cbn.gov.ng/Out/2021/PSMD/Circular%20on%20the%20Regulatory%20Framework%20on%20Open%20Banking%20in%20Nigeria.pdf)
- CBN, [Guidelines for the Direct Debit Scheme and Bill Payments in Nigeria](https://www.cbn.gov.ng/Out/2017/BPSD/GUIDELINES%20FOR%20THE%20DIRECT%20DEBIT%20SCHEME%20AND%20BILL%20PAYMENTS%20IN%20NIGERIA.pdf)
- NDPC, [General Application and Implementation Directive 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf)
- KPMG Nigeria, [NDPC Guidance Notice on Registration of Data Controllers and Processors of Major Importance](https://assets.kpmg.com/content/dam/kpmg/ng/pdf/2024/03/Nigeria%20Data%20Protection%20Commission%E2%80%99s%20Guidance%20Notice%20on%20Registration%20of%20Data%20ProcessorsControllers%20of%20Major%20Importance.pdf)
