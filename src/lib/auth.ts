import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";

export const SESSION_COOKIE = "mr_session";
export const STATE_COOKIE = "mr_oauth_state";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7;

function sign(payload: string): string {
  return createHmac("sha256", env.authSecret).update(payload).digest("base64url");
}

export function createSessionToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE }),
  ).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

function verifySessionToken(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  const { email, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
    email: string;
    exp: number;
  };
  if (exp < Date.now() / 1000 || email !== env.adminEmail) return null;
  return email;
}

export async function getAdminEmail(): Promise<string | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

/**
 * Kiểm tra cho API admin: phải có session hợp lệ và request phải đến từ chính site
 * (chặn CSRF). Trả về Response lỗi nếu không hợp lệ, null nếu ổn.
 */
export async function guardAdminApi(req: Request): Promise<Response | null> {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) {
    return Response.json({ error: "Origin không hợp lệ" }, { status: 403 });
  }
  if (!(await getAdminEmail())) {
    return Response.json({ error: "Chưa đăng nhập admin" }, { status: 401 });
  }
  return null;
}
