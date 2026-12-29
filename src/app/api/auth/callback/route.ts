import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";
import { sql } from "@/lib/db";
import { exchangeCode, fetchProfile, HEALTH_SCOPES, storeTokens } from "@/lib/google";
import { getIdentity } from "@/lib/health";
import { createSession } from "@/lib/session";
import { syncUser } from "@/lib/sync";

export async function GET(request: NextRequest) {
  const app = process.env.APP_URL!;
  const params = request.nextUrl.searchParams;
  const jar = await cookies();
  const saved = jar.get("rested_oauth")?.value;
  jar.delete("rested_oauth");

  let next = "/";
  let askedHealth = false;
  try {
    const parsed = saved ? JSON.parse(saved) : null;
    if (!parsed || parsed.state !== params.get("state")) {
      return NextResponse.redirect(`${app}/?error=state`);
    }
    next = parsed.next;
    askedHealth = !!parsed.health;
  } catch {
    return NextResponse.redirect(`${app}/?error=state`);
  }

  const code = params.get("code");
  if (!code) return NextResponse.redirect(`${app}/?error=${params.get("error") ?? "denied"}`);

  const tokens = await exchangeCode(code);
  const granted = tokens.scope.split(" ");
  const profile = await fetchProfile(tokens.access_token);
  // Identifies the person and never touches tracker tokens.
  const [user] = await sql`
    INSERT INTO users (google_sub, email, name, avatar_url)
    VALUES (${profile.sub}, ${profile.email}, ${profile.name}, ${profile.picture ?? null})
    ON CONFLICT (google_sub) DO UPDATE SET
      email = EXCLUDED.email, name = EXCLUDED.name, avatar_url = EXCLUDED.avatar_url
    RETURNING id, provider, last_synced_at, refresh_token_enc IS NOT NULL AS connected`;

  await createSession(user.id);

  // Returning users go straight in. New or disconnected ones are sent to /connect by the pages.
  if (!askedHealth) {
    return NextResponse.redirect(`${app}${user.connected ? next : `/connect?next=${encodeURIComponent(next)}`}`);
  }

  // Someone already on WHOOP or Oura can't be moved to Google Health by signing in.
  if (user.provider !== "google" && (user.connected || user.last_synced_at)) {
    return NextResponse.redirect(`${app}${next}`);
  }

  if (!HEALTH_SCOPES.every((s) => granted.includes(s))) {
    return NextResponse.redirect(`${app}/connect?missing=1&next=${encodeURIComponent(next)}`);
  }

  let healthUserId: string | null = null;
  try {
    healthUserId = (await getIdentity(tokens.access_token)).healthUserId;
  } catch (e) {
    console.error("getIdentity failed", e);
  }

  const t = storeTokens(tokens);
  await sql`
    UPDATE users SET
      health_user_id = CASE WHEN provider = 'google'
        THEN COALESCE(${healthUserId}, health_user_id) ELSE ${healthUserId} END,
      provider = 'google',
      access_token_enc = ${t.accessEnc},
      access_token_expires_at = ${t.expiresAt},
      refresh_token_enc = COALESCE(${t.refreshEnc}, CASE WHEN provider = 'google' THEN refresh_token_enc END),
      granted_scopes = ${tokens.scope},
      sync_error = NULL
    WHERE id = ${user.id}`;

  if (!user.last_synced_at) after(() => syncUser(user.id));
  return NextResponse.redirect(`${app}${next}`);
}
