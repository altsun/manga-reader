# Formal verification: one-time transfer authorization

`check-transfer.mjs` is an executable, exhaustive finite-state model of the authorization
protocol used to hand a manga project from `manga-reader` to the static translator.

## Reproduce

```powershell
node --version
pnpm verify:formal
```

The script prints JSON with the constant set, explored states/transitions, and `"verdict": "PASS"`.
Any failed invariant throws together with a counterexample action trace.

## State and transitions

State contains:

- `clock`, plus a finite set of issued tickets, each with immutable scope, expiry and optional
  redemption time;
- a bounded set of sessions created only by redemption, each with immutable scope, creation time,
  last-use time, idle expiry, fixed hard expiry, revocation flag, and manifest/image counters;
- a record of ticket issue times for the sliding-window issuance limit.

The transition relation enumerates:

1. `issue(scope)` — rate-limited ticket creation with fixed ticket TTL.
2. `redeem(ticket, originOk)` — allowed-origin, unexpired, unredeemed ticket becomes a session once;
   rejected redemption is a no-op.
3. `request(session, kind, requestedScope, originOk, pageBelongs)` — origin guard first, atomic
   session lifetime/quota consumption, then scope and image-membership data checks.
4. `revoke(session)` and clock tick.
5. Invalid token request (always rejected).

For tractability the model uses tiny constants (TTL 1, idle 2, hard lifetime 3, window 1, one
ticket/window, quota 1 each, clock through 4, two tickets maximum). These preserve every boundary
and branch used by the production constants in `src/lib/transfer-protocol.ts`.

## Checked invariants

1. A ticket is redeemed at most once; rejected redemption does not burn it or create a session.
2. A session is created only from an unexpired, unredeemed ticket under the exact allowed origin,
   and its scope equals the ticket scope forever.
3. A request from a disallowed origin is side-effect free; no rejected request is marked served.
4. Consumption requires an unrevoked session before both idle and hard expiry and available quota.
5. Every consumed request increments exactly one matching counter by one; counters never exceed
   their quota; hard lifetime is fixed at creation; `lastUsedAt` never precedes creation.
6. Served manifest/image data is inside the immutable session scope; served images also satisfy
   page membership. Scope is checked before marking a response served.
7. Ticket issuance respects the sliding-window limit and assigns the fixed TTL.

## Code correspondence

- `transferCorsHeaders`/`requireTransferOrigin` in `src/lib/transfer-protocol.ts` implement the
  exact-origin guard and no-credentials CORS.
- `issueTransferTicket` checks the sliding window and stores a hashed random code with TTL.
- `redeemTransferTicket` uses one atomic CTE update+insert; its WHERE conditions correspond to the
  model's unredeemed/unexpired predicate.
- `consumeTransferSession` uses atomic conditional UPDATEs and increments the appropriate quota
  counter before routes apply chapter/page membership and scope checks.
- `src/app/api/transfer/chapter/route.ts` and `image/route.ts` restrict data returned to session
  manga/language/focus chapter and page IDs listed in that chapter's stored `pages.json`.

## Tool, assumptions and unverified behavior

- Tool: plain Node.js executable exhaustive model checker `verification/formal/check-transfer.mjs`.
- Result: `"verdict": "PASS"`; see command output for exact explored state/transition counts.
- Assumed: TLS and browser CORS enforce the Origin header; the configured translator origin is
  trusted; opaque 256-bit tokens are unguessable and SHA-256 is collision/preimage resistant;
  PostgreSQL/Neon executes each shown statement atomically with its WHERE/UPDATE semantics; DB
  and network outages fail closed; Google admin authentication and same-origin CSRF guard on ticket
  issuance are as implemented and tested separately.
- Not formally verified: platform DDoS controls, Vercel/Neon availability, Drive behavior, browser
  CORS implementation, TypeScript-to-JS compilation, UI button placement/rendering, or SQL query
  equivalence beyond the documented statement correspondence. Those are covered only by unit,
  integration, lint/type checks, or remain operational assumptions.

