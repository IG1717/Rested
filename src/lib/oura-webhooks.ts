import "server-only";
import { credentials, USER_AGENT } from "./wearables";
import { hmac } from "./webhooks";

const API = "https://api.ouraring.com/v2/webhook/subscription";
const DATA_TYPES = ["sleep", "daily_activity", "workout"];
const EVENTS = ["create", "update", "delete"];
const RENEW_WITHIN_MS = 7 * 86_400_000;

/** Echoed by Oura when it verifies the endpoint. Derived so no extra secret is needed. */
export const ouraVerificationToken = () => hmac(process.env.WEBHOOK_SECRET!, "oura-verification", "hex");

type Subscription = { id: string; callback_url: string; data_type: string; event_type: string; expiration_time: string };

/**
 * Oura subscriptions expire, so the daily cron creates missing ones and renews old ones.
 * Returns how many calls failed.
 */
export async function ensureOuraSubscriptions() {
  const app = process.env.APP_URL;
  const creds = credentials("oura");
  if (!creds || !process.env.WEBHOOK_SECRET || !app?.startsWith("https://")) return 0;

  const headers = {
    "x-client-id": creds.id,
    "x-client-secret": creds.secret,
    "Content-Type": "application/json",
    "User-Agent": USER_AGENT,
  };
  const res = await fetch(API, { headers, cache: "no-store" });
  if (!res.ok) throw new Error(`Oura subscription list failed: ${res.status}`);
  const existing: Subscription[] = await res.json();
  const callback = `${app}/api/webhooks/oura`;

  let failed = 0;
  for (const data_type of DATA_TYPES) {
    for (const event_type of EVENTS) {
      const sub = existing.find(
        (s) => s.callback_url === callback && s.data_type === data_type && s.event_type === event_type,
      );
      let call: Response | null = null;
      if (!sub) {
        call = await fetch(API, {
          method: "POST",
          headers,
          body: JSON.stringify({ callback_url: callback, verification_token: ouraVerificationToken(), data_type, event_type }),
        });
      } else if (Date.parse(sub.expiration_time) - Date.now() < RENEW_WITHIN_MS) {
        call = await fetch(`${API}/renew/${sub.id}`, { method: "PUT", headers });
      }
      if (call && !call.ok) {
        failed++;
        console.error("Oura subscription failed", data_type, event_type, call.status, await call.text());
      }
    }
  }
  return failed;
}
