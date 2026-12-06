# Catalog consistency experiment (not deployable)

**English** · [Tiếng Việt](README.vi.md)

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

## Neon HTTP contract tests (offline)

```sh
pnpm test:catalog:neon-http
```

The experiment's adapter calls the installed `neon().query()` with a fresh
client deadline per request. Tests intercept the driver's HTTP fetch using
a synthetic `.invalid` URL. They check the SQL and ordered bind parameters,
JSONB decoding, exact bigint revision strings, the zero-row CAS result, and
timeout propagation without an automatic retry. In the lost-response case,
the mock records the committed state before throwing. Replaying finalization
with the same operation ID returns the persisted receipt without another write.
Treat either transport failure as an unknown outcome until a read reconciles it.

| Check | What it verifies |
| --- | --- |
| Offline Neon HTTP | Request serialization, parameter order, response decoding and client behavior with simulated HTTP results. Executes no SQL. |
| Disposable PostgreSQL via psql | Real casts, binding, atomicity, isolation and competing CAS writes. The lost acknowledgement is injected after a real commit. |
| Authorized isolated Neon branch | Real HTTPS endpoint and authentication, Neon proxy response shapes, hosted PostgreSQL execution, and behavior under observed network or compute delays. A synthetic dropped response does not establish how Neon handles a genuine dropped connection or cancellation. |

### Smoke test on an isolated Neon branch

Run only after authorization. Create a disposable branch from a non-production
project with synthetic data, and create an empty database and branch-specific
test role with permission to create the experimental table. Verify the branch,
endpoint and database in the Neon console before connecting. Use the direct
connection string from that branch. Set `CATALOG_NEON_TEST_URL` for this process
from your approved secret source. Do not copy production settings or use
`DATABASE_URL`. From the repository root, with dependencies installed:

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createNeonCatalogQuery } from "./experiments/catalog/neon-http.mjs";
import { loadTs } from "./tests/load-ts.mjs";

const url = process.env.CATALOG_NEON_TEST_URL;
assert.ok(url, "Set CATALOG_NEON_TEST_URL to the disposable branch database");
const query = createNeonCatalogQuery(url);
const { createPostgresCatalogStore } = loadTs("src/lib/catalog-postgres.ts");
const store = createPostgresCatalogStore(query);
const revision = "9007199254740993";
const state = {
  index: { version: 1, updatedAt: "2026-01-01T00:00:00Z", mangas: [{
    slug: "synthetic", title: "Chương 'mới' 第二", chapters: [],
  }] },
  retirements: [],
};
await query(readFileSync("experiments/catalog/schema.sql", "utf8"), []);
await query(
  "INSERT INTO manga_catalog_experiment (revision, state) VALUES ($1::bigint, $2::jsonb)",
  [revision, JSON.stringify(state)],
);
assert.deepEqual({ ...await store.read() }, { ...state, revision });
const left = structuredClone(state);
const right = structuredClone(state);
left.index.mangas[0].title += " A";
right.index.mangas[0].title += " B";
const results = await Promise.all([
  store.compareAndSwap(revision, left),
  createPostgresCatalogStore(createNeonCatalogQuery(url)).compareAndSwap(revision, right),
]);
assert.equal(results.filter(Boolean).length, 1);
assert.deepEqual({ ...await store.read() }, {
  ...(results[0] ? left : right), revision: "9007199254740994",
});
console.log("Neon HTTP smoke test passed");
JS
```

To test the client deadline against the live endpoint, issue a read-only
`SELECT pg_sleep(3)` through an adapter configured with a 1000 ms timeout and
inspect the error and elapsed time. A client timeout does not confirm server
cancellation. To test recovery after a known commit, use a local fetch wrapper
that awaits the real successful UPDATE response, consumes its body, then throws
before returning it to the driver. Read back through an unwrapped client and
verify the expected revision and state. This deliberately injects the response
loss locally. Delete the disposable branch and clear the test URL after testing.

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

## Manga creation reservations

`createCatalogMangaCreations` shares the operation journal, revision CAS,
and cleanup lifecycle with chapter uploads. Reserve the slug and a preallocated
folder ID under the configured catalog root before staging. The creation client
receives the root ID from trusted configuration and checks the parent at
reservation, staging, and finalization. A reservation under an old root can still
be aborted and cleaned up. The caller must reuse the same operation ID and
manifest on retry. Active reservations block competing
requests for the same slug, and finalization checks the slug again against the
current catalog. Catalog insertion and the receipt commit together. After a lost
response, replay finalization to recover the receipt even with the old revision.

A revision conflict leaves the staged folder reserved. Reconcile against a
fresh snapshot before retrying, or abort and run cleanup. The injected Drive
adapter must verify ownership and ancestry and fence late writes before trashing
a folder. The tests use a fake Drive, including a foreign-child case that defers
cleanup. The folder ID remains tombstoned after cleanup. The production route
does not use this prototype.

Run the focused suite with `node --test tests/catalog-manga-create.test.mjs`.
It also runs in the default test suite.

## Required before any production use

1. Verify the adapter shape and failure behavior with the installed Neon HTTP
   driver in a separately authorized, isolated test environment. The disposable
   PostgreSQL suite verifies SQL semantics without contacting Neon.
2. Harden all upload/metadata entrypoints: verify cover, chapter folder, pages.json and
   every page ID belong exclusively to the expected managed parent; reject reuse or
   moves of retired assets. A stale upload can otherwise target a trashed parent. Extend
   the reservation protocol to the remaining entrypoints and define a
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
