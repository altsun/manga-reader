import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";

test("production manga pages render query-selected languages without static-render errors", { timeout: 30_000 }, async () => {
  const portServer = createServer();
  portServer.listen(0, "127.0.0.1");
  await once(portServer, "listening");
  const { port } = portServer.address();
  await new Promise((resolve) => portServer.close(resolve));

  const chapters = ["vi", "en"].map((language) => ({
    slug: `chapter-1-${language}`, number: 1, language, title: `Only ${language}`,
    folderId: `folder-${language}`, pagesFileId: `pages-${language}`,
    pageCount: 1, createdAt: "2026-01-01",
  }));
  const index = {
    version: 1, updatedAt: "2026-01-01", mangas: [{
      slug: "language-test", title: "Language test", description: "", genres: [],
      coverFileId: null, folderId: "manga-folder", createdAt: "2026-01-01",
      updatedAt: "2026-01-01", chapters,
    }],
  };
  // Mock only the child server's Drive requests; never use real credentials or data.
  const bootstrap = `
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === "https://oauth2.googleapis.com/token") {
        return Response.json({ access_token: "test-token", expires_in: 3600 });
      }
      if (url.startsWith("https://www.googleapis.com/drive/v3/files?")) {
        return Response.json({ files: [{ id: "test-index" }] });
      }
      if (url === "https://www.googleapis.com/drive/v3/files/test-index?alt=media") {
        return Response.json(${JSON.stringify(index)});
      }
      if (new URL(url).hostname.endsWith("googleapis.com")) {
        throw new Error("Unexpected Google request in production test");
      }
      return originalFetch(input, init);
    };
    process.argv = [process.execPath, "next", "start", "--hostname", "127.0.0.1", "--port", "${port}"];
    const { createRequire } = await import("node:module");
    const require = createRequire(import.meta.url);
    // Isolate cached fixture data from the developer's on-disk build cache.
    const FileSystemCache = require("next/dist/server/lib/incremental-cache/file-system-cache").default;
    const cache = new Map();
    FileSystemCache.prototype.get = async (key) => cache.get(key) ?? null;
    FileSystemCache.prototype.set = async (key, value) => {
      cache.set(key, { value, lastModified: Date.now() });
    };
    require("next/dist/bin/next");
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", bootstrap], {
    env: {
      ...process.env, GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret",
      GOOGLE_REFRESH_TOKEN: "test-refresh", DRIVE_ROOT_FOLDER_ID: "test-root",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (data) => { output += data; });
  child.stderr.on("data", (data) => { output += data; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Server did not start: ${output}`)), 15_000);
      child.once("error", (error) => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(new Error(output)); });
      child.stdout.on("data", () => {
        if (output.includes("Ready")) { clearTimeout(timer); resolve(); }
      });
    });
    // Alternating requests also verify that one language's HTML isn't reused for another.
    for (const language of [undefined, "en", "vi", "en"]) {
      const response = await fetch(`http://127.0.0.1:${port}/manga/language-test${language ? `?lang=${language}` : ""}`);
      const html = await response.text();
      assert.equal(response.status, 200, output);
      assert.doesNotMatch(html, /DYNAMIC_SERVER_USAGE|__next_error__/);
      const selected = language ?? "vi";
      assert.ok(html.includes(`href="/manga/language-test/chapter-1-${selected}"`));
      assert.ok(!html.includes(`href="/manga/language-test/chapter-1-${selected === "vi" ? "en" : "vi"}"`));
    }
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }
});
