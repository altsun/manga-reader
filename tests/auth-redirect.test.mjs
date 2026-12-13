import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";

const authFile = "src/lib/auth.ts";
const callbackFile = "src/app/api/auth/callback/google/route.ts";
const logoutFile = "src/app/api/auth/logout/route.ts";
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

// Offline fixture: execute only the three known modules with imports provided
// below. Fetch and cookie state are synthetic, never connected to services.
function load(file, deps, globals = {}, source = read(file)) {
  const body = stripTypeScriptTypes(source).replace(
    /^import\s*(?:\{([^}]+)\}\s*from\s*)?"([^"]+)";\s*$/gm,
    (_, members, name) => {
      assert.ok(Object.hasOwn(deps, name), `Unexpected import: ${name}`);
      return members ? `const {${members}} = deps[${JSON.stringify(name)}];` : "";
    },
  );
  const names = [...body.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map((m) => m[1]);
  return runInNewContext(body.replace(/^export /gm, "") + `\n({${names.join(",")}})`,
    { deps, URL, URLSearchParams, Request, Response, Buffer, process: { env: { NODE_ENV: "production" } }, ...globals });
}

const clientId = "fixture-client";
const auth = load(authFile, { "server-only": {}, "node:crypto": {}, "next/headers": {}, "./env": {} });
const browserOrigin = "https://reader.example.test";
const origins = ["http://localhost:3000", "http://127.0.0.1:3100", "https://preview.example.test", browserOrigin];
const returns = [null, "", "/", "/?lang=vi", "/manga/demo/2", "/manga/demo/2?lang=vi", "/admin", "chapter", "/account", "https://example.test/"];
const outcomes = ["bad-state", "provider-error", "no-token", "invalid-claims", "reader", "admin"];

function assertLocal(response, status, expected) {
  const location = response.headers.get("Location");
  assert.equal(response.status, status);
  assert.ok(location?.startsWith("/") && !location.startsWith("//"), "expected an origin-relative Location");
  const target = new URL(location, browserOrigin);
  assert.equal(target.origin, browserOrigin);
  assert.equal(target.pathname, expected);
  return target;
}

function model(outcome, returnTo, source) {
  const values = new Map([[auth.STATE_COOKIE, "saved-state"]]);
  if (returnTo !== null) values.set(auth.RETURN_COOKIE, returnTo);
  const writes = [], deleted = [];
  const cookies = () => ({
    get: (name) => values.has(name) ? { value: values.get(name) } : undefined,
    set: (name, _value, options) => writes.push([name, options.httpOnly ?? false]),
    delete: (name) => { deleted.push(name); values.delete(name); },
  });
  const deps = {
    "next/headers": { cookies },
    "@/lib/auth": { ...auth, createSessionToken: () => "fixture-session", isAdminEmail: () => outcome === "admin" },
    "@/lib/env": { env: { loginClientId: clientId, loginClientSecret: "fixture" } },
    "@/lib/reading-progress": { PROGRESS_ACCOUNT_COOKIE: "fixture-progress" },
  };
  const calls = [];
  const callback = load(callbackFile, deps, { fetch: async (endpoint, options) => {
    assert.equal(endpoint, "https://oauth2.googleapis.com/token");
    calls.push(options.body.get("redirect_uri"));
    if (outcome === "provider-error") return new Response(null, { status: 400 });
    if (outcome === "no-token") return Response.json({});
    const claims = { iss: "https://accounts.google.com", aud: clientId, sub: "fixture-user",
      exp: Math.floor(Date.now() / 1000) + 3600, email: "reader@example.test", email_verified: outcome !== "invalid-claims" };
    return Response.json({ id_token: `fixture.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.fixture` });
  } }, source);
  return { callback, logout: load(logoutFile, deps), calls, writes, deleted };
}

test("callback uses origin-relative redirects across 240 bounded cases", async () => {
  let count = 0;
  for (const origin of origins) for (const returnTo of returns) for (const outcome of outcomes) {
    const { callback, calls, writes, deleted } = model(outcome, returnTo);
    const path = "/api/auth/callback/google";
    const state = outcome === "bad-state" ? "different" : "saved-state";
    const response = await callback.GET(new Request(`${origin}${path}?code=fixture&state=${state}`));
    const admitted = outcome === "reader" || outcome === "admin";
    const expected = new URL(auth.loginReturnPath(returnTo), browserOrigin);
    const error = !admitted || (outcome === "reader" && expected.pathname === "/admin");
    const target = assertLocal(response, 302, error ? "/admin" : expected.pathname);
    if (error) assert.ok(target.searchParams.get("error"));
    else assert.equal(target.search, expected.search);
    assert.deepEqual(calls, outcome === "bad-state" ? [] : [origin + path]);
    assert.deepEqual(deleted, [auth.STATE_COOKIE, auth.RETURN_COOKIE]);
    assert.deepEqual(writes, admitted ? [[auth.SESSION_COOKIE, true], ["fixture-progress", false]] : []);
    count++;
  }
  assert.equal(count, 240);
});

test("logout keeps the origin guard and redirects to the relative home path", async () => {
  for (const origin of origins) for (const allowed of [false, true]) {
    const { logout, deleted } = model("reader", null);
    const req = new Request(`${origin}/api/auth/logout`, {
      method: "POST", headers: { Origin: allowed ? origin : "https://unrelated.example.test" },
    });
    const result = await logout.POST(req);
    if (allowed) {
      assertLocal(result, 303, "/");
      assert.deepEqual(deleted, [auth.SESSION_COOKIE, "fixture-progress"]);
    } else {
      assert.equal(result.status, 403);
      assert.equal(result.headers.get("Location"), null);
      assert.deepEqual(deleted, []);
    }
  }
});

test("negative control rejects absolute response locations", async () => {
  const source = read(callbackFile).replace(
    'new Response(null, { status: 302, headers: { Location: returnTo } })',
    'Response.redirect(new URL(returnTo, origin), 302)',
  );
  const { callback } = model("admin", "/", source);
  const answer = await callback.GET(new Request(`${origins[0]}/api/auth/callback/google?code=fixture&state=saved-state`));
  assert.throws(() => assertLocal(answer, 302, "/"), /origin-relative/);
});
