import { after, type NextRequest } from "next/server";
import { ouraVerificationToken } from "@/lib/oura-webhooks";
import { credentials } from "@/lib/wearables";
import { hmac, resyncRecent, sameString } from "@/lib/webhooks";

// Oura webhook receiver. GET answers the subscription check; POST is signed with the client secret.
export const maxDuration = 60;

export function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const challenge = params.get("challenge");
  if (!process.env.WEBHOOK_SECRET || !sameString(params.get("verification_token") ?? "", ouraVerificationToken())) {
    return new Response(null, { status: 401 });
  }
  return Response.json({ challenge });
}

export async function POST(request: Request) {
  const secret = credentials("oura")?.secret;
  const raw = await request.text();
  let body: { user_id?: string; data_type?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response(null, { status: 400 });
  }
  const timestamp = request.headers.get("x-oura-timestamp") ?? "";
  const signature = (request.headers.get("x-oura-signature") ?? "").toUpperCase();
  // Oura's example signs the re-serialized JSON, so accept that as well as the raw bytes.
  const valid =
    !!secret &&
    [raw, JSON.stringify(body)].some((b) => sameString(signature, hmac(secret, timestamp + b, "hex").toUpperCase()));
  if (!valid) return new Response(null, { status: 401 });

  const { user_id, data_type } = body;
  // Activity updates arrive all day, so those are debounced; sleep and workouts sync at once.
  if (user_id) after(() => resyncRecent("oura", user_id, data_type === "daily_activity"));
  return new Response(null, { status: 204 });
}
