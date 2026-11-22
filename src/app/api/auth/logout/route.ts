import { cookies } from "next/headers";
import { isSameOrigin, SESSION_COOKIE } from "@/lib/auth";
import { PROGRESS_ACCOUNT_COOKIE } from "@/lib/reading-progress";

export async function POST(req: Request) {
  if (!isSameOrigin(req)) return new Response(null, { status: 403 });
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(PROGRESS_ACCOUNT_COOKIE);
  return Response.redirect(new URL("/", req.url), 303);
}
