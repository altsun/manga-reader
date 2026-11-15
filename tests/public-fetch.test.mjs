import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import * as net from "node:net";
import { loadTs } from "./load-ts.mjs";

function fixture(addresses = ["93.184.216.34"], responses = []) {
  const calls = [];
  const request = (url, options, done) => {
    calls.push({ url, options });
    const req = new EventEmitter();
    req.end = (body) => {
      calls.at(-1).body = body;
      const next = responses.shift() ?? { status: 200 };
      const res = Readable.from([Buffer.from("image")]);
      res.statusCode = next.status;
      res.headers = next.headers ?? { "content-type": "image/jpeg" };
      queueMicrotask(() => done(res));
    };
    return req;
  };
  return { calls, ...loadTs("src/lib/crawlers/public-fetch.ts", {
    "node:dns/promises": { lookup: async () => addresses.map((address) => ({ address, family: net.isIP(address) })) },
    "node:http": { request }, "node:https": { request }, "node:net": net, "node:stream": { Readable },
    "./error": loadTs("src/lib/crawlers/error.ts"),
  }, { Headers }) };
}

test("public address filter rejects private, mapped, reserved and local IPs", () => {
  const f = fixture();
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.100.100.200", "0.0.0.0", "224.0.0.1", "::1", "::ffff:127.0.0.1", "fc00::1", "fe80::1", "2001:db8::1", "2002:7f00:1::", "invalid"]) {
    assert.equal(f.isPublicAddress(ip), false, ip);
  }
  for (const ip of ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"]) assert.equal(f.isPublicAddress(ip), true, ip);
});

test("POST sends form bodies, preserves separate cookies and blocks session redirects to other origins", async () => {
  const f = fixture(undefined, [{ status: 200, headers: { "set-cookie": ["session=abc; Path=/", "csrf=def; Path=/"] } }]);
  const body = new URLSearchParams({ _token: "a&b" });
  const response = await f.publicFetch(new URL("https://source.example/api"), { Cookie: "session=abc" }, AbortSignal.timeout(1000), body);
  assert.equal(f.calls[0].options.method, "POST");
  assert.equal(f.calls[0].body, "_token=a%26b");
  assert.deepEqual(response.headers.getSetCookie(), ["session=abc; Path=/", "csrf=def; Path=/"]);
  for (const status of [302, 307]) {
    const redirect = fixture(undefined, [{ status, headers: { location: "https://other.example/api" } }]);
    await assert.rejects(redirect.publicFetch(new URL("https://source.example/api"), { Cookie: "session=abc" }, AbortSignal.timeout(1000), body), /phiên crawl/);
    assert.equal(redirect.calls.length, 1);
    const sameOrigin = fixture(undefined, [{ status, headers: { location: "/next" } }]);
    await sameOrigin.publicFetch(new URL("https://source.example/api"), {}, AbortSignal.timeout(1000), body);
    assert.equal(sameOrigin.calls[1].options.method, status === 307 ? "POST" : "GET");
    assert.equal(sameOrigin.calls[1].body, status === 307 ? "_token=a%26b" : undefined);
  }
});

test("blocks private literal and DNS destinations before connecting", async () => {
  for (const url of ["http://127.1/", "http://2130706433/", "http://[::1]/", "file:///etc/passwd", "http://user:password@example.com", "http://example.com:8080/"]) {
    const f = fixture();
    await assert.rejects(f.publicFetch(new URL(url), {}, AbortSignal.timeout(1000)));
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(["93.184.216.34", "10.0.0.1"]);
  await assert.rejects(f.publicFetch(new URL("https://cdn.example/image"), {}, AbortSignal.timeout(1000)));
  assert.equal(f.calls.length, 0);
});

test("pins DNS while preserving hostname, headers and image streaming", async () => {
  const f = fixture();
  const res = await f.publicFetch(new URL("https://cdn.example/image"), { Referer: "https://mangadex.org/" }, AbortSignal.timeout(1000));
  assert.equal(await res.text(), "image");
  assert.equal(f.calls[0].url.hostname, "cdn.example");
  assert.equal(f.calls[0].options.headers.Referer, "https://mangadex.org/");
  f.calls[0].options.lookup("cdn.example", {}, (err, ip, family) => {
    assert.equal(err, null); assert.equal(ip, "93.184.216.34"); assert.equal(family, 4);
  });
});

test("redirects cannot reach private hosts and redirect loops stop", async () => {
  const f = fixture(undefined, [{ status: 302, headers: { location: "http://169.254.169.254/" } }]);
  await assert.rejects(f.publicFetch(new URL("https://cdn.example/"), {}, AbortSignal.timeout(1000)));
  assert.equal(f.calls.length, 1);
  const loop = fixture(undefined, Array.from({ length: 6 }, () => ({ status: 302, headers: { location: "/again" } })));
  await assert.rejects(loop.publicFetch(new URL("https://cdn.example/"), {}, AbortSignal.timeout(1000)), /chuyển hướng/);
  assert.equal(loop.calls.length, 6);
});
