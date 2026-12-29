import { after } from "next/server";
import { credentials } from "@/lib/wearables";
import { hmac, resyncRecent, sameString } from "@/lib/webhooks";

// WHOOP webhook receiver (model version v2). Signed with the app's client secret.
export const maxDuration = 60;

export async function POST(request: Request) {
  const secret = credentials("whoop")?.secret;
  const raw = await request.text();
  const timestamp = request.headers.get("x-whoop-signature-timestamp") ?? "";
  const signature = request.headers.get("x-whoop-signature") ?? "";
  if (!secret || !sameString(signature, hmac(secret, timestamp + raw, "base64"))) {
    return new Response(null, { status: 401 });
  }

  const userId = /"user_id"\s*:\s*"?(\d+)/.exec(raw)?.[1];
  if (userId) after(() => resyncRecent("whoop", userId));
  return new Response(null, { status: 204 });
}
