import "server-only";
import { isWearable, type Provider } from "./providers";

// OAuth settings for WHOOP and Oura. A provider is offered only when its client id and secret
// are set.

export type Wearable = Exclude<Provider, "google">;

// Oura rejects requests without one.
export const USER_AGENT = "Rested/1.0";

const CONFIG = {
  whoop: {
    authorize: "https://api.prod.whoop.com/oauth/oauth2/auth",
    token: "https://api.prod.whoop.com/oauth/oauth2/token",
    // "offline" is what gets a refresh token.
    scopes: "offline read:profile read:sleep read:workout read:cycles",
  },
  oura: {
    authorize: "https://cloud.ouraring.com/oauth/authorize",
    token: "https://api.ouraring.com/oauth/token",
    scopes: "personal daily workout",
  },
};

export function credentials(p: Wearable) {
  const id = process.env[`${p.toUpperCase()}_CLIENT_ID`];
  const secret = process.env[`${p.toUpperCase()}_CLIENT_SECRET`];
  return id && secret ? { id, secret } : null;
}

export const availableWearables = () => (["whoop", "oura"] as const).filter((p) => credentials(p));

export const redirectUriFor = (p: Wearable) => `${process.env.APP_URL}/api/connect/${p}/callback`;

export function wearableAuthorizeUrl(p: Wearable, state: string) {
  const params = new URLSearchParams({
    client_id: credentials(p)!.id,
    redirect_uri: redirectUriFor(p),
    response_type: "code",
    scope: CONFIG[p].scopes,
    state,
  });
  return `${CONFIG[p].authorize}?${params}`;
}

export type WearableTokens = { access_token: string; expires_in: number; refresh_token?: string; scope?: string };

export async function wearableTokenRequest(p: Wearable, body: Record<string, string>): Promise<WearableTokens> {
  const { id, secret } = credentials(p)!;
  const res = await fetch(CONFIG[p].token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT },
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      ...(p === "whoop" && body.grant_type === "refresh_token" ? { scope: "offline" } : {}),
      ...body,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`${p} token error: ${json.error ?? res.status}`);
    // Only a rejected grant means the user has to reconnect; other failures are retried later.
    (err as Error & { code?: string }).code =
      json.error === "invalid_grant" || (body.grant_type === "refresh_token" && json.error === "invalid_request")
        ? "invalid_grant"
        : json.error;
    throw err;
  }
  return json;
}

/** The provider's id for the signed-in member, used to match webhooks to users. */
export async function wearableUserId(p: Wearable, accessToken: string): Promise<string> {
  const url =
    p === "whoop"
      ? "https://api.prod.whoop.com/developer/v2/user/profile/basic"
      : "https://api.ouraring.com/v2/usercollection/personal_info";
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${p} profile failed: ${res.status}`);
  const json = await res.json();
  const id = p === "whoop" ? json.user_id : json.id;
  if (id == null) throw new Error(`${p} profile had no id`);
  return String(id);
}

export async function revokeWearable(p: string, accessToken: string) {
  if (!isWearable(p)) return;
  await fetch(
    p === "whoop"
      ? "https://api.prod.whoop.com/developer/v2/user/access"
      : `https://api.ouraring.com/oauth/revoke?access_token=${encodeURIComponent(accessToken)}`,
    {
      method: p === "whoop" ? "DELETE" : "GET",
      headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": USER_AGENT },
    },
  );
}
