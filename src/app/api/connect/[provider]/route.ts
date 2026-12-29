import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { isWearable } from "@/lib/providers";
import { getSessionUserId } from "@/lib/session";
import { credentials, wearableAuthorizeUrl } from "@/lib/wearables";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/connect/[provider]">) {
  const { provider } = await ctx.params;
  if (!isWearable(provider) || !credentials(provider)) return new Response(null, { status: 404 });
  if (!(await getSessionUserId())) return NextResponse.redirect(`${process.env.APP_URL}/`);

  const next = request.nextUrl.searchParams.get("next");
  // WHOOP requires an eight character state.
  const state = randomBytes(4).toString("hex");
  (await cookies()).set(
    "rested_connect",
    JSON.stringify({ state, provider, next: next?.startsWith("/") ? next : "/" }),
    {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 600,
    },
  );
  return NextResponse.redirect(wearableAuthorizeUrl(provider, state));
}
