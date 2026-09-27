import { cookies } from "next/headers";
import { createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE, STATE_COOKIE } from "@/lib/auth";
import { env } from "@/lib/env";

type IdTokenClaims = { iss: string; aud: string; email?: string; email_verified?: boolean };

function fail(origin: string, reason: string) {
  return Response.redirect(`${origin}/admin?error=${encodeURIComponent(reason)}`, 302);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const store = await cookies();
  const expectedState = store.get(STATE_COOKIE)?.value;
  store.delete(STATE_COOKIE);

  const code = url.searchParams.get("code");
  if (!code || !expectedState || url.searchParams.get("state") !== expectedState) {
    return fail(origin, "Phiên đăng nhập không hợp lệ, hãy thử lại.");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.clientId,
      client_secret: env.clientSecret,
      redirect_uri: `${origin}/api/auth/callback/google`,
      grant_type: "authorization_code",
    }),
    cache: "no-store",
  });
  if (!res.ok) return fail(origin, "Google từ chối đổi mã đăng nhập.");

  // id_token nhận trực tiếp từ Google qua HTTPS nên có thể đọc claims mà không cần verify chữ ký.
  const { id_token } = (await res.json()) as { id_token: string };
  const claims = JSON.parse(Buffer.from(id_token.split(".")[1], "base64url").toString()) as IdTokenClaims;
  const email = claims.email?.toLowerCase();
  const validIssuer = claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com";

  if (!validIssuer || claims.aud !== env.clientId || !claims.email_verified || email !== env.adminEmail) {
    return fail(origin, `Tài khoản ${email ?? ""} không có quyền admin.`);
  }

  store.set(SESSION_COOKIE, createSessionToken(email), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
  return Response.redirect(`${origin}/admin`, 302);
}
