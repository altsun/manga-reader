# Catalog consistency experiment (not deployable)

Base: `56010fe5380cdb12280dd00bf2106bedd48fd7da`.
No runtime routes are changed. No environment variables, network access, data import,
production migration, scheduled job, or real Drive cleanup is implemented. No new
package dependencies. `schema.sql` is intentionally outside the migrations directory.

## Run locally without credentials

With existing repository dev dependencies installed:

```sh
node --test tests/manga-index.test.mjs tests/manga-index-race.test.mjs
pnpm exec tsc --noEmit
```

The seven legacy tests characterize current behavior (including defects); they are
not assertions of desired behavior. The fourteen CAS/outbox tests load two isolated
TypeScript modules, using an atomic in-memory query double and mock trash operation.
They do not execute SQL in PostgreSQL. The original three tests also run.

## Chosen model

Keep Drive image bytes and immutable `pages.json` unchanged. Use a single PostgreSQL
row with a bigint revision and JSONB envelope (`index`, `retirements`) as the sole
source of truth for metadata after an eventual explicit cutover. `CatalogStore.read`
returns the revision as a string to preserve bigint precision. The adapter commits
via one parameterized `UPDATE ... WHERE revision = ... RETURNING`; the catalog and
its retirement journal are atomic. Missing state fails closed, never reads Drive as
an alternate authority. This avoids an interactive transaction/lock across Drive IO
and needs only the existing Neon HTTP driver. The prototype injects a query function
rather than importing credentials or creating connections. No automatic retries of
mutation callbacks: createFolder and saveJson inside existing callbacks have side
effects. A stale CAS reports `CatalogConflict`; the eventual API must map it to 409
and ask the client to reload/reconcile. An uncertain commit must be reconciled by
reading the committed state, not assumed to be a rollback. A lost request response
is not exactly-once; use idempotency keys and staged upload identifiers before cutover.

Each removed referenced ID (including pages.json) is recorded before any cleanup.
Tombstones cannot be reintroduced or reassigned through the prototype, even after
cleanup. An interrupted cleanup leaves a durable pending record. The fake recovery
primitive verifies its candidate is not directly live, delegates ownership and
ancestry checks to an injected function, then CAS-acknowledges. A failed or conflicting
acknowledgement leaves it pending. It assumes an idempotent trash operation. The
current real Drive implementation is deliberately not connected to it.

Tradeoffs: full JSONB row rewrites, global write contention, journal growth and
extra conflict risk from cleanup acknowledgements. Reasonable for small catalogs
and infrequent admin writes; measure size/latency/storage before switching to
normalized manga/chapter tables and a separate outbox with atomic transactions.
No cron is required for this prototype. A future explicit bounded admin cleanup
can avoid idle compute; automatic scheduling is optional, after safety review.

## Required before any production use

1. Run the SQL on a disposable local PostgreSQL or isolated test branch with synthetic
   data; exercise simultaneous UPDATEs, rollback, response loss, and adapter shape
   with the installed Neon driver. Run full repository tests, typecheck, lint and build.
2. Harden all upload/metadata entrypoints: verify cover, chapter folder, pages.json and
   every page ID belong exclusively to the expected managed parent; reject reuse or
   moves of retired assets. A stale upload can otherwise target a trashed parent. Add
   persisted upload reservations, idempotent finalization, and operation IDs. Track
   staged/orphan assets from failed CAS or aborted upload separately; the journal only
   covers assets that were previously referenced by a committed catalog.
3. Implement a safe worker (not included). Verify actual Drive ancestry/ownership,
   page references, active upload reservations and reader/cache grace periods; ensure
   these invariants cannot change between verification and trash. Verify parent trash
   cannot cascade into any live descendant; respect child/parent ordering. Never
   guess that 403/404 means successfully trashed. Treat ambiguous Drive outcomes as
   pending unless verified, and retry idempotently with backoff. Keep tombstones.
4. Wire every read/write route, including upload session and image proxy, to the same
   authoritative catalog. Map conflict to 409 and distinguish post-commit cache or
   network errors from a failed write. Use a new cache key/tag and invalidate after
   confirmed commit; allow for cache grace before cleanup. Never dual-write Drive
   index.json, nor silently fall back to Drive. Disable the old migrate-pages script
   and old writer deployments before cutover, including preview instances with access.
5. Plan an explicit, separately approved cutover: pause all writers, back up the old
   index, validate IDs, count/compare canonical metadata, initialize the DB exactly once,
   verify read-only behavior, then enable writers. Keep old index immutable as backup,
   not fallback; rollback after new writes requires explicit reconciliation. No real
   import, environment configuration or deployment is included here.

## Limitations of the evidence

The original `manga-index.ts` and existing test were obtained at the pinned commit;
local blob hashes matched the remote. This environment could not clone the complete
repository or install its dependencies, and had no PostgreSQL executable. The SQL
adapter was tested against an in-memory query double; it is not a database integration
test. The source modules were separately typechecked with global TypeScript. Actual
Drive/Neon calls, full Next build, full repository test suite, lint, and HTTP route
integration remain unverified. Passing the offline experiment does not establish
production data loss or production readiness.
