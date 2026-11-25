# Catalog consistency experiment (not deployable)

Base: `56010fe5380cdb12280dd00bf2106bedd48fd7da`.
No runtime routes or production environment variables are changed. No real data import,
production migration, scheduled job, or real Drive cleanup is implemented. No new
package dependencies. `schema.sql` is intentionally outside the migrations directory.

## Run locally without credentials

With existing repository dev dependencies installed:

```sh
pnpm test
```

The seven legacy tests characterize current behavior (including defects); they are
not assertions of desired behavior. The fourteen CAS/outbox tests load two isolated
TypeScript modules, using an atomic in-memory query double and mock trash operation.
They do not execute SQL in PostgreSQL. The original three catalog tests also run.

## Disposable PostgreSQL integration

The GitHub Actions workflow starts its own PostgreSQL 17 service with synthetic
credentials. It runs the full offline suite, the PostgreSQL integration suite,
lint, and the Next.js build. To reproduce just the SQL tests locally, use
a disposable Docker container and a PostgreSQL 16+ psql client:

~~~sh
docker run --rm --name manga-catalog-test \
  -p 127.0.0.1:55432:5432 \
  -e POSTGRES_DB=manga_catalog_test \
  -e POSTGRES_USER=manga_catalog_test \
  -e POSTGRES_PASSWORD=manga_catalog_test_only postgres:17
~~~

Once PostgreSQL accepts connections, run in another terminal:

~~~sh
pnpm test:catalog:postgres
~~~

Stop the container when done. This suite does not use DATABASE_URL or inherited
PostgreSQL credentials and has no hosted database mode. It binds parameters over
the PostgreSQL wire protocol and uses a fresh throwaway schema per case. It checks
two independent writers racing from the same bigint revision, atomic persistence
of the winning catalog and retirement journal, rollback, a simulated lost response
after a real commit, and fail-closed reads for uninitialized state. The same suite
exercises reservation, finalization and cleanup with an in-memory Drive double. The psql adapter
is for tests only, not a Neon HTTP conformance test.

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

## Chapter upload reservations

The experiment accepts one operation ID and a manifest of preallocated Drive IDs
for the chapter folder, pages.json and each page. It persists the reservation
before staging. Reusing the operation ID with a different manifest fails. The
same manifest can be looked up after an uncertain reservation response. Stage
writes are idempotent by operation ID. Finalization checks the staged manifest,
then commits the chapter, retirements and operation receipt with one revision CAS.
A replay of a committed operation returns its original chapter receipt, even if
the caller supplies the old revision. Existing rows without uploads remain valid.

Pass the revision from the catalog snapshot used to decide which chapter to
replace to both `reserve` and `finalize`. Reservation checks and records that
revision before advancing it. Finalization accepts the original revision when
only that reservation has advanced it. On conflict, review the new snapshot
before supplying its revision, or explicitly abort an existing reservation.
A finalization conflict leaves the reservation and staged assets intact. After
an uncertain finalization, retry the same operation ID to recover its receipt.
Abort and finalize compete for the same CAS; a committed operation cannot be
aborted. Abandoned uploads require an explicit abort in this experiment.

Cleanup only considers aborted reservations. The Drive double fences late writes
and checks the manifest against current catalog references, pages.json contents,
ownership and folder children before deleting. An unreadable page list or a
foreign child defers cleanup. The catalog blocks reserved asset IDs from being
introduced by other prototype writes, including after cleanup. The Drive adapter
contract relies on immutable page manifests and exclusive ownership, including
between the safety check and deletion. Cleanup is retryable after a lost response
or a conflicting database acknowledgement. The operation record is retained as
both a receipt and an asset-ID tombstone. No scheduled expiration or Drive
implementation is supplied.

## Required before any production use

1. Verify the adapter shape and failure behavior with the installed Neon HTTP
   driver in a separately authorized, isolated test environment. The disposable
   PostgreSQL suite verifies SQL semantics without contacting Neon.
2. Harden all upload/metadata entrypoints: verify cover, chapter folder, pages.json and
   every page ID belong exclusively to the expected managed parent; reject reuse or
   moves of retired assets. A stale upload can otherwise target a trashed parent. Extend
   the chapter reservation protocol to the remaining entrypoints and define a
   production expiry policy for abandoned operations.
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

Passing the client tests and disposable PostgreSQL checks verifies only the
prototype. Actual Drive/Neon calls, HTTP route integration, and production rollout
remain out of scope. No real data was inspected or migrated by this suite.
