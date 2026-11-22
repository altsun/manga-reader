import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { loginReturnPath, RETURN_COOKIE, STATE_COOKIE } from "@/lib/auth";
import { env } from "@/lib/env";

export async function GET(req: Request) {
  const state = randomBytes(16).toString("base64url");
  const store = await cookies();
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: 600,
    path: "/",
  };
  store.set(STATE_COOKIE, state, options);
  store.set(RETURN_COOKIE, loginReturnPath(new URL(req.url).searchParams.get("returnTo")), options);

  const origin = new URL(req.url).origin;
  const params = new URLSearchParams({
    client_id: env.loginClientId,
    redirect_uri: `${origin}/api/auth/callback/google`,
    response_type: "code",
    scope: "openid email",
    state,
    prompt: "select_account",
  });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}
