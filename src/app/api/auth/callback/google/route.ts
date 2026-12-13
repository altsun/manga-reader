import { cookies } from "next/headers";
import { createSessionToken, isAdminEmail, loginReturnPath, RETURN_COOKIE, SESSION_COOKIE, SESSION_MAX_AGE, STATE_COOKIE } from "@/lib/auth";
import { env } from "@/lib/env";
import { PROGRESS_ACCOUNT_COOKIE } from "@/lib/reading-progress";

type IdTokenClaims = { iss: string; aud: string; sub: string; exp: number; email?: string; email_verified?: boolean };

function fail(reason: string) {
  return new Response(null, { status: 302, headers: { Location: `/admin?error=${encodeURIComponent(reason)}` } });
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const store = await cookies();
  const expectedState = store.get(STATE_COOKIE)?.value;
  const returnTo = loginReturnPath(store.get(RETURN_COOKIE)?.value);
  store.delete(STATE_COOKIE);
  store.delete(RETURN_COOKIE);

  const code = url.searchParams.get("code");
  if (!code || !expectedState || url.searchParams.get("state") !== expectedState) {
    return fail("Phiên đăng nhập không hợp lệ, hãy thử lại.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.loginClientId,
      client_secret: env.loginClientSecret,
      redirect_uri: `${origin}/api/auth/callback/google`,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) return fail("Google từ chối đổi mã đăng nhập.");

  // id_token nhận trực tiếp từ Google qua HTTPS nên có thể đọc claims mà không cần verify chữ ký.
  const { id_token } = (await res.json()) as { id_token?: string };
  const payload = id_token?.split(".")[1];
  if (!payload) return fail("Google không trả về thông tin đăng nhập.");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as IdTokenClaims;
  const email = typeof claims.email === "string" ? claims.email.toLowerCase() : null;
  const validIssuer = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";

  if (!validIssuer || claims.aud !== env.loginClientId || claims.email_verified !== true || !email ||
      typeof claims.sub !== "string" || !claims.sub || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) {
    return fail("Không xác minh được tài khoản Google.");
  }

  const sessionOptions = {
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: SESSION_MAX_AGE,
    path: "/",
  };
  store.set(SESSION_COOKIE, createSessionToken({ email, sub: claims.sub }), { ...sessionOptions, httpOnly: true });
  store.set(PROGRESS_ACCOUNT_COOKIE, claims.sub, sessionOptions);
  if (returnTo === "/admin" && !isAdminEmail(email)) {
    return fail("Tài khoản đã đăng nhập để đồng bộ tiến độ đọc. Trang quản trị chỉ dành cho quản trị viên.");
  }
  // Resolve against the browser-facing request, not the server request host.
  return new Response(null, { status: 302, headers: { Location: returnTo } });
}
