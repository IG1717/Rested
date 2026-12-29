import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "./db";
import { addDays, todayIn } from "./dates";
import { syncUser } from "./sync";
import type { Wearable } from "./wearables";

export const hmac = (secret: string, message: string, encoding: "base64" | "hex") =>
  createHmac("sha256", secret).update(message).digest(encoding);

export function sameString(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * WHOOP and Oura notifications carry an object id, not dates, so re-sync the last few days.
 * With `debounce`, skip users whose data was synced in the past ten minutes.
 */
export async function resyncRecent(provider: Wearable, externalId: string, debounce = false) {
  const [u] = await sql`
    SELECT id, timezone, last_activity_sync_at IS NULL
      OR last_activity_sync_at < now() - interval '10 minutes' AS due
    FROM users WHERE provider = ${provider} AND health_user_id = ${externalId}`;
  if (!u || (debounce && !u.due)) return;
  const today = todayIn(u.timezone);
  await syncUser(u.id, { from: addDays(today, -3), to: today });
}
