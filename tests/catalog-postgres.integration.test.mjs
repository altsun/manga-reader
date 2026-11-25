import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { loadTs } from "./load-ts.mjs";

const { createPostgresCatalogStore } = loadTs("src/lib/catalog-postgres.ts");
const { CatalogConflict, createTransactionalCatalog } = loadTs(
  "src/lib/catalog-transaction.ts", {}, { structuredClone },
);
const schemaSql = readFileSync(new URL("../experiments/catalog/schema.sql", import.meta.url), "utf8");
const timestamp = "2026-01-01T00:00:00Z";
// Deliberately above JavaScript's exact integer range.
const initialRevision = "9007199254740993";

function fixture() {
  return {
    index: { version: 1, updatedAt: timestamp, mangas: [{
      slug: "synthetic", title: "Initial", description: "", genres: [],
      folderId: "manga-folder", coverFileId: "", createdAt: timestamp, updatedAt: timestamp,
      chapters: [{
        slug: "1", number: 1, language: "en", title: "", pageCount: 1,
        folderId: "initial-folder", pagesFileId: "initial-pages", createdAt: timestamp,
      }],
    }] },
    retirements: [],
  };
}

function psql(script, parameters = []) {
  // Do not consume DATABASE_URL, inherited PG credentials, or a psql startup file.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG/i.test(key)));
  return new Promise((resolve, reject) => {
    const child = spawn("psql", [
      "-X", "-w", "-q", "-A", "-t", "-h", "127.0.0.1", "-p", "55432",
      "-U", "manga_catalog_test", "-d", "manga_catalog_test", "-v", "ON_ERROR_STOP=1",
      ...parameters.flatMap((value, index) => ["-v", "arg" + index + "=" + String(value)]),
    ], {
      env: { ...env, PGPASSWORD: "manga_catalog_test_only", PGCONNECT_TIMEOUT: "5",
        PGOPTIONS: "-c statement_timeout=10000 -c lock_timeout=5000" },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 15_000,
    });
    let stdout = "", stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error("Disposable PostgreSQL command failed (" + code + "): " + stderr.trim()));
    });
    child.stdin.end(script);
  });
}

function connectedAdapter(schema, mode = "commit") {
  const writeBackends = [];
  const query = async (sql, params) => {
    const bind = params.length
      ? "\\bind " + params.map((_, index) => ":arg" + index).join(" ") + "\n" : "";
    // psql uses the real extended-query protocol with \bind (PostgreSQL client 16+).
    // The outer SELECT packages the query's RETURNING/SELECT rows as JSON.
    const isWrite = sql.startsWith("UPDATE");
    const output = await psql(
      "SET search_path TO " + schema + ";\n"
      + (mode === "rollback" ? "BEGIN;\n" : "")
      + "SELECT pg_backend_pid();\n"
      + "WITH query_result AS (" + sql + ")\n"
      + "SELECT COALESCE(json_agg(query_result), '[]'::json) FROM query_result\n"
      + bind + "\\g\n"
      + (mode === "rollback" ? "ROLLBACK;\n" : ""),
      params,
    );
    const [backend, rows] = output.split(/\r?\n/);
    assert.match(backend, /^\d+$/);
    if (isWrite) writeBackends.push(backend);
    if (isWrite && mode === "lost-response") throw new Error("synthetic lost acknowledgement");
    return JSON.parse(rows);
  };
  return { store: createPostgresCatalogStore(query), writeBackends };
}

async function setup(t, { seed = true } = {}) {
  const schema = "catalog_test_" + randomBytes(10).toString("hex");
  await psql("CREATE SCHEMA " + schema + ";\n");
  t.after(() => psql("DROP SCHEMA " + schema + " CASCADE;\n"));
  await psql("SET search_path TO " + schema + ";\n" + schemaSql + "\n");
  if (seed) {
    await psql("SET search_path TO " + schema + ";\n"
      + "INSERT INTO manga_catalog_experiment (revision, state) VALUES ($1::bigint, $2::jsonb)\n"
      + "\\bind :arg0 :arg1\n\\g\n",
    [initialRevision, JSON.stringify(fixture())]);
  }
  return schema;
}

function replaceChapter(index, label) {
  const chapter = index.mangas[0].chapters[0];
  chapter.folderId = label + "-folder";
  chapter.pagesFileId = label + "-pages";
  // Exercise quoting and Unicode through real parameter binding.
  chapter.title = "Chương '" + label + "'\n第二";
}

test("PostgreSQL: two independent writes from the same revision admit exactly one winner", async (t) => {
  const schema = await setup(t);
  const left = connectedAdapter(schema);
  const right = connectedAdapter(schema);
  let arrivals = 0, release;
  const bothRead = new Promise((resolve) => { release = resolve; });
  const write = (adapter, label) => createTransactionalCatalog(adapter.store).updateIndex(async (index) => {
    if (++arrivals === 2) release();
    await bothRead;
    replaceChapter(index, label);
    return label;
  });
  const pending = [write(left, "left"), write(right, "right")];
  // Bound the rendezvous even if one adapter fails before running its mutation.
  void Promise.all(pending).catch(() => release());
  const results = await Promise.allSettled(pending);
  const winners = results.filter(({ status }) => status === "fulfilled");
  const losers = results.filter(({ status }) => status === "rejected");
  assert.equal(winners.length, 1);
  assert.equal(losers.length, 1);
  assert.ok(losers[0].reason instanceof CatalogConflict);
  assert.equal(left.writeBackends.length, 1);
  assert.equal(right.writeBackends.length, 1);
  assert.notEqual(left.writeBackends[0], right.writeBackends[0]);
  const snapshot = await left.store.read();
  assert.deepEqual(snapshot, await right.store.read());
  assert.equal(snapshot.revision, "9007199254740994");
  assert.equal(snapshot.index.mangas[0].chapters[0].folderId, winners[0].value + "-folder");
  assert.equal(snapshot.index.mangas[0].chapters[0].title, "Chương '" + winners[0].value + "'\n第二");
  assert.deepEqual(snapshot.retirements.map(({ id, cleanedAt }) => [id, cleanedAt]).sort(), [
    ["initial-folder", null], ["initial-pages", null],
  ]);
});

test("PostgreSQL: a rollback leaves both catalog and retirement journal untouched", async (t) => {
  const schema = await setup(t);
  const writer = connectedAdapter(schema, "rollback");
  const reader = connectedAdapter(schema);
  const before = await reader.store.read();
  await createTransactionalCatalog(writer.store).updateIndex((index) => replaceChapter(index, "rollback"));
  assert.equal(writer.writeBackends.length, 1);
  assert.deepEqual(await reader.store.read(), before);
});

test("PostgreSQL: a committed update and journal survive a lost acknowledgement", async (t) => {
  const schema = await setup(t);
  const writer = connectedAdapter(schema, "lost-response");
  const reader = connectedAdapter(schema);
  await assert.rejects(
    createTransactionalCatalog(writer.store).updateIndex((index) => replaceChapter(index, "committed")),
    /synthetic lost acknowledgement/,
  );
  const snapshot = await reader.store.read();
  assert.equal(snapshot.revision, "9007199254740994");
  assert.equal(snapshot.index.mangas[0].chapters[0].folderId, "committed-folder");
  assert.deepEqual(snapshot.retirements.map(({ id }) => id).sort(), ["initial-folder", "initial-pages"]);
});

test("PostgreSQL: a missing row fails closed and is not created by CAS", async (t) => {
  const schema = await setup(t, { seed: false });
  const { store } = connectedAdapter(schema);
  await assert.rejects(store.read(), /not initialized/);
  assert.equal(await store.compareAndSwap(initialRevision, fixture()), false);
  await assert.rejects(store.read(), /not initialized/);
});
