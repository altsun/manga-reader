import assert from "node:assert/strict";
import { test } from "node:test";
import { neonConfig, NeonDbError } from "@neondatabase/serverless";
import { createNeonCatalogQuery } from "../experiments/catalog/neon-http.mjs";
import { loadTs } from "./load-ts.mjs";

const { createPostgresCatalogStore } = loadTs("src/lib/catalog-postgres.ts");
const transaction = loadTs("src/lib/catalog-transaction.ts", {}, { structuredClone });
const { createCatalogUploads } = loadTs("src/lib/catalog-upload.ts",
  { "./catalog-transaction": transaction }, { structuredClone });

const url = "postgresql://fixture:fixture@catalog.invalid/catalog";
const revision = "9007199254740993";
const nextRevision = "9007199254740994";
const timestamp = "2026-01-01T00:00:00Z";
const title = "Chương 'mới' \\ 第二\nDòng mới";
const fixture = {
  index: { version: 1, updatedAt: timestamp, mangas: [] },
  retirements: [],
};

function response(command, fields, rows) {
  return Response.json({
    command,
    rowCount: rows.length,
    fields: fields.map(([name, dataTypeID]) => ({ name, dataTypeID })),
    rows,
  });
}

function selectResult(revision, state) {
  return response("SELECT", [["revision", 25], ["state", 3802]],
    [[revision, JSON.stringify(state)]]);
}

function updateResult(rows) {
  return response("UPDATE", [["revision", 25]], rows);
}

function mockTransport(t, handle) {
  const original = neonConfig.fetchFunction;
  t.after(() => { neonConfig.fetchFunction = original; });
  const requests = [];
  neonConfig.fetchFunction = async (endpoint, init) => {
    assert.equal(new URL(endpoint).hostname.endsWith(".invalid"), true);
    assert.equal(init.method, "POST");
    const connection = new URL(new Headers(init.headers).get("Neon-Connection-String"));
    connection.searchParams.delete("application_name");
    assert.equal(connection.href, url);
    assert.equal(new Headers(init.headers).get("Neon-Raw-Text-Output"), "true");
    assert.equal(new Headers(init.headers).get("Neon-Array-Mode"), "true");
    const request = JSON.parse(init.body);
    requests.push(request);
    return handle(request, init.signal);
  };
  return requests;
}

test("Neon HTTP binds ordered parameters and decodes JSONB and precise revision text", async (t) => {
  const state = { ...fixture, index: { ...fixture.index, mangas: [{ title }] } };
  const requests = mockTransport(t, ({ query }) => query.startsWith("SELECT")
    ? selectResult(nextRevision, state)
    : updateResult([[nextRevision]]));
  const store = createPostgresCatalogStore(createNeonCatalogQuery(url));

  assert.equal(await store.compareAndSwap(revision, state), true);
  assert.deepEqual({ ...await store.read() }, { ...state, revision: nextRevision });
  assert.equal(requests.length, 2);
  assert.match(requests[0].query, /state = \$2::jsonb WHERE singleton = true AND revision = \$1::bigint/);
  assert.match(requests[0].query, /RETURNING revision::text AS revision$/);
  assert.ok(!requests[0].query.includes(title));
  assert.deepEqual(requests[0].params, [revision, JSON.stringify(state)]);
  assert.match(requests[1].query, /^SELECT revision::text AS revision, state FROM manga_catalog_experiment/);
  assert.deepEqual(requests[1].params, []);
});

test("Neon HTTP reports zero UPDATE rows as a CAS conflict", async (t) => {
  const requests = mockTransport(t, () => updateResult([]));
  const store = createPostgresCatalogStore(createNeonCatalogQuery(url));

  assert.equal(await store.compareAndSwap(revision, fixture), false);
  assert.equal(requests.length, 1);
});

test("Neon HTTP timeout rejects the write without retrying it", { timeout: 1000 }, async (t) => {
  const requests = mockTransport(t, (_, signal) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    if (signal.aborted) reject(signal.reason);
  }));
  const store = createPostgresCatalogStore(createNeonCatalogQuery(url, { timeoutMs: 10 }));
  // AbortSignal.timeout uses an unref'd timer. Keep the test alive with a bounded watchdog.
  const watchdog = setTimeout(() => {}, 500);
  try {
    await assert.rejects(store.compareAndSwap(revision, fixture),
      (error) => error instanceof NeonDbError && error.sourceError?.name === "TimeoutError");
  } finally {
    clearTimeout(watchdog);
  }
  assert.equal(requests.length, 1);
});

test("Neon HTTP recovers the persisted upload receipt after losing the finalization response", async (t) => {
  const chapter = {
    slug: "1", number: 1, language: "en", title, pageCount: 1,
    folderId: "new-folder", pagesFileId: "new-pages", createdAt: timestamp,
  };
  const upload = { operationId: "synthetic-upload", mangaSlug: "synthetic", chapter, pageIds: ["image"] };
  let storedRevision = revision;
  let state = {
    ...fixture,
    index: { ...fixture.index, mangas: [{
      slug: "synthetic", folderId: "parent", updatedAt: timestamp,
      chapters: [{ ...chapter, folderId: "old-folder", pagesFileId: "old-pages" }],
    }] },
  };
  const lost = new TypeError("synthetic connection closed after commit");
  let writes = 0;
  mockTransport(t, ({ query, params }) => {
    if (query.startsWith("SELECT")) return selectResult(storedRevision, state);
    assert.match(query, /^UPDATE /);
    writes++;
    if (params[0] !== storedRevision) return updateResult([]);
    state = JSON.parse(params[1]);
    storedRevision = (BigInt(storedRevision) + 1n).toString();
    if (state.uploads[0].status === "committed") throw lost;
    return updateResult([[storedRevision]]);
  });
  const newStore = () => createPostgresCatalogStore(createNeonCatalogQuery(url));
  const staged = new Set();
  const drive = {
    async stage(reservation) { staged.add(reservation.operationId); },
    async isComplete(reservation) { return staged.has(reservation.operationId); },
  };
  const client = createCatalogUploads(newStore(), drive);
  await client.reserve(upload, revision);
  await client.stage(upload.operationId);
  await assert.rejects(client.finalize(upload.operationId, revision),
    (error) => error instanceof NeonDbError && error.sourceError === lost);
  assert.equal(writes, 2);

  const reader = newStore();
  const committed = await reader.read();
  assert.equal(committed.revision, "9007199254740995");
  assert.equal(committed.uploads[0].status, "committed");
  assert.deepEqual(committed.retirements.map(({ id }) => id).sort(), ["old-folder", "old-pages"]);
  const replay = createCatalogUploads(reader, drive);
  assert.deepEqual(await replay.finalize(upload.operationId, revision), chapter);
  assert.equal(writes, 2);
  assert.deepEqual(await reader.read(), committed);
});
