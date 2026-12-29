import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { storeTokens } from "@/lib/google";
import { isWearable } from "@/lib/providers";
import { getSessionUserId } from "@/lib/session";
import { syncUser } from "@/lib/sync";
import { credentials, redirectUriFor, wearableTokenRequest, wearableUserId } from "@/lib/wearables";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/connect/[provider]/callback">) {
  const app = process.env.APP_URL!;
  const { provider } = await ctx.params;
  if (!isWearable(provider) || !credentials(provider)) return new Response(null, { status: 404 });
  const uid = await getSessionUserId();
  if (!uid) return NextResponse.redirect(`${app}/`);

  const params = request.nextUrl.searchParams;
  const jar = await cookies();
  const saved = jar.get("rested_connect")?.value;
  jar.delete("rested_connect");
  let next = "/";
  const back = (error: string) =>
    NextResponse.redirect(`${app}/connect?error=${error}&next=${encodeURIComponent(next)}`);
  try {
    const parsed = saved ? JSON.parse(saved) : null;
    if (!parsed || parsed.state !== params.get("state") || parsed.provider !== provider) return back("failed");
    next = parsed.next;
  } catch {
    return back("failed");
  }
  const code = params.get("code");
  if (!code) return back("failed");

  try {
    const tokens = await wearableTokenRequest(provider, {
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUriFor(provider),
    });
    if (!tokens.refresh_token) return back("failed");
    const externalId = await wearableUserId(provider, tokens.access_token);

    const [taken] = await sql`
      SELECT 1 FROM users WHERE provider = ${provider} AND health_user_id = ${externalId} AND id <> ${uid}`;
    if (taken) return back("taken");

    const t = storeTokens(tokens);
    // The tracker is picked once. Later visits can only reconnect the same one.
    const [user] = await sql`
      UPDATE users SET provider = ${provider}, health_user_id = ${externalId},
        access_token_enc = ${t.accessEnc}, access_token_expires_at = ${t.expiresAt},
        refresh_token_enc = ${t.refreshEnc}, granted_scopes = ${tokens.scope ?? null}, sync_error = NULL
      WHERE id = ${uid}
        AND (provider = ${provider} OR (refresh_token_enc IS NULL AND last_synced_at IS NULL))
      RETURNING last_synced_at`;
    if (!user) return back("failed");
    if (!user.last_synced_at) after(() => syncUser(uid));
  } catch (e) {
    console.error(`${provider} connect failed`, e);
    return back("failed");
  }
  return NextResponse.redirect(`${app}${next}`);
}
