/* eslint-disable @next/next/no-img-element */
import { MARK_DATA_URI } from "@/lib/brand";
import { ChartIcon, GoogleG, MoonIcon, WalkIcon } from "./icons";
import { availableWearables } from "@/lib/wearables";
import { PROVIDER_NAMES } from "@/lib/providers";

export function Welcome({ next, error, invite }: { next?: string; error?: string; invite?: string }) {
  const href = `/api/auth/login${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const trackers = ["Fitbit", ...availableWearables().map((p) => PROVIDER_NAMES[p])];
  const list = new Intl.ListFormat("en-US", { type: "disjunction" }).format(trackers);
  return (
    <main className="welcome">
      <img src={MARK_DATA_URI} alt="" className="welcome-mark" />
      <h1>{invite ? <>{invite} wants to compare stats on Rested</> : <>Who slept best last&nbsp;night?</>}</h1>
      <p className="lede">
        Rested turns your {list} data into friendly leaderboards, so you and your friends can
        compete on more than steps.
      </p>
      <ul className="features">
        <li>
          <MoonIcon className="ficon" />
          <div>
            <strong>Sleep, head to head</strong>
            <span>Hours asleep, plus deep, REM and light sleep, ranked every night.</span>
          </div>
        </li>
        <li>
          <WalkIcon className="ficon" />
          <div>
            <strong>Every activity stat</strong>
            <span>Steps, Zone Minutes, workouts, calories, distance and floors.</span>
          </div>
        </li>
        <li>
          <ChartIcon className="ficon" />
          <div>
            <strong>Friends and trends</strong>
            <span>Share your friend link, then watch the lead change over weeks.</span>
          </div>
        </li>
      </ul>
      <div className="welcome-actions">
        {error && (
          <p className="notice" role="alert">
            Sign-in didn&apos;t finish. Please try again.
          </p>
        )}
        <a href={href} className="btn btn-google">
          <GoogleG /> Continue with Google
        </a>
        <p className="fine-print">
          On a Fitbit, use the Google account it syncs to. Rested asks to read your sleep and activity data, and only
          your friends on Rested can see it. <a href="/privacy">Privacy</a> ·{" "}
          <a href="/terms">Terms</a>
        </p>
      </div>
    </main>
  );
}
