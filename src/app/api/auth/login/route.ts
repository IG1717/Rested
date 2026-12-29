import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { authorizeUrl } from "@/lib/google";
import { availableWearables } from "@/lib/wearables";

export async function GET(request: NextRequest) {
  const next = request.nextUrl.searchParams.get("next");
  // Plain sign-in only identifies the person, so new users can then pick a tracker. ?health=1
  // asks for Google Health access. With no other trackers set up there's nothing to pick.
  const health = request.nextUrl.searchParams.get("health") === "1" || !availableWearables().length;
  const state = randomBytes(16).toString("hex");
  (await cookies()).set(
    "rested_oauth",
    JSON.stringify({ state, health, next: next?.startsWith("/") ? next : "/" }),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    },
  );
  return NextResponse.redirect(authorizeUrl(state, health));
}
