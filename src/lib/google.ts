import "server-only";
import { transaction } from "./db";
import { decrypt, encrypt } from "./crypto";
import { PROVIDER_NAMES, type Provider } from "./providers";
import { wearableTokenRequest } from "./wearables";

export const HEALTH_SCOPES = [
  "https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
  "https://www.googleapis.com/auth/googlehealth.sleep.readonly",
];
const IDENTITY_SCOPES = ["openid", "email", "profile"];
const SCOPES = [...IDENTITY_SCOPES, ...HEALTH_SCOPES];

export function redirectUri() {
  return `${process.env.APP_URL}/api/auth/callback`;
}

/** With `health` off, this only identifies the person and leaves their tracker alone. */
export function authorizeUrl(state: string, health: boolean) {
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: (health ? SCOPES : IDENTITY_SCOPES).join(" "),
    ...(health
      ? // Always re-prompt so Google returns a refresh token, even for returning users.
        { access_type: "offline", prompt: "consent", include_granted_scopes: "true" }
      : { prompt: "select_account" }),
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

type TokenResponse = {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope: string;
  id_token?: string;
};

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      ...body,
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    const err = new Error(`Google token error: ${json.error ?? res.status}`);
    (err as Error & { code?: string }).code = json.error;
    throw err;
  }
  return json;
}

export function exchangeCode(code: string) {
  return tokenRequest({ code, grant_type: "authorization_code", redirect_uri: redirectUri() });
}

export type GoogleProfile = { sub: string; email: string; name: string; picture?: string };

export async function fetchProfile(accessToken: string): Promise<GoogleProfile> {
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`userinfo failed: ${res.status}`);
  return res.json();
}

export function storeTokens(tokens: Pick<TokenResponse, "access_token" | "expires_in" | "refresh_token">) {
  return {
    accessEnc: encrypt(tokens.access_token),
    refreshEnc: tokens.refresh_token ? encrypt(tokens.refresh_token) : null,
    expiresAt: new Date(Date.now() + (tokens.expires_in - 60) * 1000).toISOString(),
  };
}

export class NotConnectedError extends Error {}

/**
 * Returns a valid access token for the user's tracker, refreshing it if needed. The row is
 * locked meanwhile because WHOOP and Oura refresh tokens are single-use: two syncs refreshing
 * at once would disconnect the user.
 */
export async function getAccessToken(userId: string): Promise<string> {
  const result = await transaction(async (tx) => {
    const [u] = await tx`
      SELECT provider, access_token_enc, access_token_expires_at, refresh_token_enc
      FROM users WHERE id = ${userId} FOR UPDATE`;
    if (!u?.refresh_token_enc) return { error: "Tracker not connected" };
    if (u.access_token_enc && new Date(u.access_token_expires_at) > new Date()) {
      return { token: decrypt(u.access_token_enc) };
    }
    const provider = u.provider as Provider;
    const grant = { grant_type: "refresh_token", refresh_token: decrypt(u.refresh_token_enc) };
    try {
      const tokens = await (provider === "google" ? tokenRequest(grant) : wearableTokenRequest(provider, grant));
      const t = storeTokens(tokens);
      await tx`
        UPDATE users SET access_token_enc = ${t.accessEnc}, access_token_expires_at = ${t.expiresAt},
          refresh_token_enc = COALESCE(${t.refreshEnc}, refresh_token_enc)
        WHERE id = ${userId}`;
      return { token: tokens.access_token };
    } catch (e) {
      if ((e as { code?: string }).code !== "invalid_grant") throw e;
      // Access was revoked or expired; the user has to reconnect.
      const message = `${PROVIDER_NAMES[provider]} access expired. Reconnect to keep syncing.`;
      await tx`
        UPDATE users SET refresh_token_enc = NULL, access_token_enc = NULL, sync_error = ${message}
        WHERE id = ${userId}`;
      return { error: "Tracker access revoked" };
    }
  });
  // Thrown outside the transaction so clearing the dead tokens isn't rolled back.
  if (!result.token) throw new NotConnectedError(result.error);
  return result.token;
}
