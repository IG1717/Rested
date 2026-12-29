import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/session";
import { MoonIcon, WalkIcon } from "@/components/icons";
import { PROVIDER_NAMES } from "@/lib/providers";
import { availableWearables } from "@/lib/wearables";

// New users pick their tracker here. Also shown when someone's access lapsed, or they unticked
// the Google Health permissions.
export default async function ConnectPage({ searchParams }: PageProps<"/connect">) {
  const user = await getCurrentUser();
  if (!user) redirect("/");
  const sp = await searchParams;
  const next = typeof sp.next === "string" && sp.next.startsWith("/") ? sp.next : "/";
  if (user.connected) redirect(next);

  const query = `next=${encodeURIComponent(next)}`;
  const hrefs = {
    google: `/api/auth/login?health=1&${query}`,
    whoop: `/api/connect/whoop?${query}`,
    oura: `/api/connect/oura?${query}`,
  };
  const wearables = availableWearables();
  // Only someone who has never synced gets a choice.
  const choosing = !user.lastSyncedAt && user.provider === "google" && !user.syncError && wearables.length > 0;
  const name = PROVIDER_NAMES[user.provider];

  const error =
    sp.error === "taken"
      ? "That account is already connected to someone else on Rested."
      : sp.error
        ? "Connecting didn't finish. Please try again."
        : sp.missing
          ? "Rested needs both permissions on Google's screen to build your leaderboards. Nothing else is shared."
          : null;

  return (
    <main className="welcome">
      <h1>{choosing ? "What do you track with?" : `Connect ${name}`}</h1>
      <p className="lede">
        {choosing
          ? "Pick one. Rested reads your sleep and activity from it, and can't switch later."
          : (user.syncError ?? `Rested needs access to your ${name} data to keep you competing.`)}
      </p>
      <ul className="features">
        <li>
          <MoonIcon className="ficon" />
          <div>
            <strong>Sleep</strong>
            <span>Sleep sessions and stages, to rank sleep.</span>
          </div>
        </li>
        <li>
          <WalkIcon className="ficon" />
          <div>
            <strong>Activity &amp; fitness</strong>
            <span>Workouts and daily activity totals. Which stats you get depends on your tracker.</span>
          </div>
        </li>
      </ul>
      <div className="welcome-actions">
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        {choosing ? (
          <>
            <a href={hrefs.google} className="btn btn-primary">
              Fitbit (Google Health)
            </a>
            {wearables.map((p) => (
              <a key={p} href={hrefs[p]} className="btn btn-primary">
                {PROVIDER_NAMES[p]}
              </a>
            ))}
          </>
        ) : (
          <a href={hrefs[user.provider]} className="btn btn-primary">
            Connect
          </a>
        )}
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="btn btn-plain">
            Sign Out
          </button>
        </form>
      </div>
    </main>
  );
}
