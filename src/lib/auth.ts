import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";

export const SESSION_COOKIE = "mr_session";
export const STATE_COOKIE = "mr_oauth_state";
export const RETURN_COOKIE = "mr_oauth_return";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export function loginReturnPath(value: string | null | undefined): string {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\s]/.test(value)) return "/admin";
  const base = "https://manga.invalid";
  const url = new URL(value, base);
  return url.origin === base && (url.pathname === "/" || url.pathname.startsWith("/manga/"))
    ? url.pathname + url.search
    : "/admin";
}

function sign(payload: string): string {
  return createHmac("sha256", env.authSecret).update(payload).digest("base64url");
}

type Account = { email: string; sub: string };

export function createSessionToken(account: Account): string {
  const payload = Buffer.from(
    JSON.stringify({ ...account, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function verifySessionToken(token: string | undefined): Account | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const { email, sub, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as Account & { exp: number };
  if (typeof sub !== "string" || !sub || typeof email !== "string" || !email ||
      !Number.isFinite(exp) || exp <= Date.now() / 1000) return null;
  return { email, sub };
}

export async function getAccount(): Promise<Account | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

export function isAdminEmail(email: string) {
  return email === env.adminEmail;
}

export async function getAdminEmail(): Promise<string | null> {
  const account = await getAccount();
  return account && isAdminEmail(account.email) ? account.email : null;
}

export function isSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  return !origin || origin === new URL(req.url).origin;
}

/**
 * Kiểm tra cho API admin: phải có session hợp lệ và request phải đến từ chính site
 * (chặn CSRF). Trả về Response lỗi nếu không hợp lệ, null nếu ổn.
 */
export async function guardAdminApi(req: Request): Promise<Response | null> {
  if (!isSameOrigin(req)) {
    return Response.json({ error: "Origin không hợp lệ" }, { status: 403 });
  }
  if (!(await getAdminEmail())) {
    return Response.json({ error: "Chưa đăng nhập admin" }, { status: 401 });
  }
  return null;
}
