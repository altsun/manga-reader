import { PROGRESS_ACCOUNT_COOKIE, type Progress, type ProgressUpdate, type SyncedProgress } from "../reading-progress";
import { chapterLanguage, LANGUAGES } from "../languages";
import type { Chapter, ChapterLanguage } from "../types";

const LEGACY_KEY = "mr:progress";
const OLD_PREFIX = "mr:progress:v2:";
const PREFIX = "mr:progress:v3:";
const CHANGED = "mr:progress-changed";

type LocalProgress = Progress & { revision: string; base?: string | null };
type Session =
  | { status: "unknown" | "guest" }
  | { status: "ready" | "unavailable"; email: string | undefined; isAdmin: boolean };

const unknownSession: Session = { status: "unknown" };
let session: Session = unknownSession;
let activeAccount: string | null = null;
let syncQueue = Promise.resolve();
const freshUpdates = new Map<string, string>();

function newRevision() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function read<T>(key: string): T | undefined {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Reading still works when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function subscribeProgress(callback: () => void) {
  window.addEventListener(CHANGED, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(CHANGED, callback);
    window.removeEventListener("storage", callback);
  };
}

export function progressSession() {
  return session;
}

export function initialProgressSession() {
  return unknownSession;
}

function prefix(account: string | null) {
  return account === null ? PREFIX + "guest:" : PREFIX + "google:" + encodeURIComponent(account) + ":";
}

function currentAccount() {
  if (session.status !== "unknown") return activeAccount;
  // The hint selects a local cache on offline reloads. The signed session authorizes all server writes.
  const cookie = document.cookie.split(";").map((value) => value.trim())
    .find((value) => value.startsWith(PROGRESS_ACCOUNT_COOKIE + "="));
  try {
    return cookie ? decodeURIComponent(cookie.slice(PROGRESS_ACCOUNT_COOKIE.length + 1)) : null;
  } catch {
    return null;
  }
}

function legacyProgress() {
  return read<Record<string, Progress>>(LEGACY_KEY) ?? {};
}

export function getProgress(manga: string, language: ChapterLanguage = "und"): Progress | undefined {
  const key = `${manga}:${language}`;
  const account = currentAccount();
  const current = read<LocalProgress>(prefix(account) + key);
  if (current) return current;
  if (account !== null) return undefined;
  const legacy = legacyProgress();
  return legacy[key] ?? legacy[manga];
}

export function latestReadLanguage(manga: string, chapters: Chapter[]): ChapterLanguage | undefined {
  let latest: ChapterLanguage | undefined;
  let latestAt = -Infinity;
  for (const language of LANGUAGES) {
    const progress = getProgress(manga, language);
    if (!progress || !chapters.some((chapter) => chapter.slug === progress.chapter && chapterLanguage(chapter) === language)) continue;
    const at = progress.at ?? 0;
    if (at > latestAt) {
      latest = language;
      latestAt = at;
    }
  }
  return latest;
}

export function saveProgress(manga: string, chapter: string, number: number, language: ChapterLanguage = "und") {
  const key = `${manga}:${language}`;
  const storageKey = prefix(currentAccount()) + key;
  const previous = read<LocalProgress>(storageKey);
  const latestAt = Math.max(...LANGUAGES.map((item) => getProgress(manga, item)?.at ?? 0));
  const entry: LocalProgress = {
    chapter,
    number,
    at: Math.max(Date.now(), latestAt + 1),
    revision: newRevision(),
    base: previous?.base === undefined ? previous?.revision ?? null : previous.base,
  };
  write(storageKey, entry);
  void refreshProgress(navigator.onLine ? { storageKey, revision: entry.revision } : undefined);
}

async function sendProgress(account: string, key: string, entry: Pick<LocalProgress, "chapter" | "revision">, base: string | null) {
  const [manga, language] = key.split(":");
  const update: ProgressUpdate = { account, manga, language, chapter: entry.chapter, revision: entry.revision, base };
  const response = await fetch("/api/progress", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(update),
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 400 || response.status === 422) return null;
  if (!response.ok) throw new Error("Progress update failed");
  return (await response.json()) as { key: string; progress: SyncedProgress };
}

function pendingProgress(storagePrefix: string) {
  const pending = new Map<string, LocalProgress>();
  try {
    for (let index = 0; index < localStorage.length; index++) {
      const storageKey = localStorage.key(index);
      if (!storageKey?.startsWith(storagePrefix)) continue;
      const entry = read<LocalProgress>(storageKey);
      if (entry?.base !== undefined) pending.set(storageKey.slice(storagePrefix.length), entry);
    }
  } catch {
    // A blocked storage API has no persisted updates to send.
  }
  return pending;
}

type FreshProgress = { storageKey: string; revision: string };

async function syncProgress(fresh?: FreshProgress) {
  const response = await fetch("/api/progress", { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const { account, email, entries, isAdmin } = (await response.json()) as {
    account?: string | null;
    email?: string;
    entries?: Record<string, SyncedProgress>;
    isAdmin?: boolean;
  };
  if (account === undefined) return;
  activeAccount = account;
  session = account
    ? { status: entries ? "ready" : "unavailable", email, isAdmin: isAdmin === true }
    : { status: "guest" };
  window.dispatchEvent(new Event(CHANGED));
  if (!account || !entries) return;
  const accountPrefix = prefix(account);

  for (const [key, remote] of Object.entries(entries)) {
    const current = read<LocalProgress>(accountPrefix + key);
    if (!current || (current.base === undefined && current.revision !== remote.revision)) {
      write(accountPrefix + key, remote);
    }
  }

  const pending = [...pendingProgress(accountPrefix)].sort(([, a], [, b]) => a.at - b.at);
  for (const [key, entry] of pending) {
    const storageKey = accountPrefix + key;
    if (read<LocalProgress>(storageKey)?.revision !== entry.revision) continue;
    const isFresh = fresh?.storageKey === storageKey && fresh.revision === entry.revision;
    if (!isFresh && freshUpdates.get(storageKey) === entry.revision) continue;
    const base = isFresh ? entries[key]?.revision ?? null : entry.base ?? null;
    const saved = await sendProgress(account, key, entry, base);
    const current = read<LocalProgress>(storageKey);
    if (current?.revision === entry.revision) {
      write(storageKey, saved?.progress ?? entries[key]);
    } else if (current?.base !== undefined && current.base === entry.base && saved?.progress.revision === entry.revision) {
      write(storageKey, { ...current, base: entry.revision });
    }
  }

  if (isAdmin) {
    for (const [key, entry] of pendingProgress(OLD_PREFIX)) {
      const storageKey = OLD_PREFIX + key;
      const saved = await sendProgress(account, key, entry, entry.base ?? null);
      if (saved && read<LocalProgress>(accountPrefix + saved.key)?.base === undefined) {
        write(accountPrefix + saved.key, saved.progress);
      }
      if (read<LocalProgress>(storageKey)?.revision === entry.revision) write(storageKey, undefined);
    }
  }
}

export function importLocalProgress() {
  const account = activeAccount;
  const task = syncQueue.then(async () => {
    if (!account || account !== activeAccount || session.status !== "ready") throw new Error("Progress sync unavailable");

    const local = new Map(Object.entries(legacyProgress()));
    for (const [key, entry] of pendingProgress(prefix(null))) local.set(key, entry);
    const entries = [...local].sort(([a], [b]) => Number(b.includes(":")) - Number(a.includes(":")));
    let imported = 0;
    let skipped = 0;
    for (const [key, entry] of entries) {
      const revision = newRevision();
      const saved = typeof entry?.chapter === "string"
        ? await sendProgress(account, key, { chapter: entry.chapter, revision }, null)
        : null;
      const storageKey = saved && prefix(account) + saved.key;
      if (storageKey && saved && read<LocalProgress>(storageKey)?.base === undefined) {
        write(storageKey, saved.progress);
      }
      if (saved?.progress.revision === revision) imported++;
      else skipped++;
    }
    return { imported, skipped };
  });
  syncQueue = task.then(() => {}, () => {});
  return task;
}

export function refreshProgress(fresh?: FreshProgress) {
  if (fresh) freshUpdates.set(fresh.storageKey, fresh.revision);
  syncQueue = syncQueue.then(() => syncProgress(fresh)).catch(() => {
    // Pending writes stay on this device until a later refresh can send them.
  }).finally(() => {
    if (fresh && freshUpdates.get(fresh.storageKey) === fresh.revision) freshUpdates.delete(fresh.storageKey);
  });
  return syncQueue;
}
