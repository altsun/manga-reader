import "server-only";
import type { SyncedProgress } from "./reading-progress";

export function isProgressStoreConfigured() {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

async function redis<T>(command: string[]): Promise<T> {
  const response = await fetch(process.env.UPSTASH_REDIS_REST_URL!, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("Progress store request failed");
  const data = (await response.json()) as { result?: T };
  if (data.result === undefined) throw new Error("Progress store response is missing a result");
  return data.result;
}

function accountKey(account: string) {
  return `mr:reading-progress:v2:${account}`;
}

async function readHash(key: string): Promise<Record<string, SyncedProgress>> {
  const entries = await redis<string[]>(["HGETALL", key]);
  const result: Record<string, SyncedProgress> = {};
  for (let index = 0; index < entries.length; index += 2) {
    result[entries[index]] = JSON.parse(entries[index + 1]);
  }
  return result;
}

export async function readProgress(account: string, legacyAdminEmail?: string) {
  if (!legacyAdminEmail) return readHash(accountKey(account));

  const oldKey = `mr:reading-progress:v1:${legacyAdminEmail}`;
  const legacy = Object.entries(await readHash(oldKey));
  const entries = await readHash(accountKey(account));
  if (legacy.length === 0) return entries;

  for (const [key, progress] of legacy) {
    if (!entries[key]) entries[key] = await writeProgress(account, key, null, progress);
  }
  await redis<number>(["DEL", oldKey]);
  return entries;
}

// A retried request with the same revision returns the already committed value.
const compareAndSet = `
local current = redis.call("HGET", KEYS[1], ARGV[1])
local revision = current and cjson.decode(current).revision or ""
if revision == ARGV[4] then
  return current
end
if not current or revision == ARGV[2] then
  redis.call("HSET", KEYS[1], ARGV[1], ARGV[3])
  return ARGV[3]
end
return current
`;

export async function writeProgress(account: string, key: string, base: string | null, progress: SyncedProgress) {
  const value = await redis<string>([
    "EVAL", compareAndSet, "1", accountKey(account), key, base ?? "", JSON.stringify(progress), progress.revision,
  ]);
  return JSON.parse(value) as SyncedProgress;
}
