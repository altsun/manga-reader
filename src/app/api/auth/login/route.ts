import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { STATE_COOKIE } from "@/lib/auth";
import { env } from "@/lib/env";

export async function GET(req: Request) {
  const state = randomBytes(16).toString("base64url");
  const store = await cookies();
  store.set(STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  const origin = new URL(req.url).origin;
  const params = new URLSearchParams({
    client_id: env.clientId,
    redirect_uri: `${origin}/api/auth/callback/google`,
    response_type: "code",
    scope: "openid email",
    state,
    prompt: "select_account",
    login_hint: env.adminEmail,
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}
