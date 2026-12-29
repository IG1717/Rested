import "server-only";
import { addDays } from "./dates";
import type { SyncInput } from "./sync-map";
import { mapOura, mapWhoop, type OuraActivity, type OuraSleep, type OuraWorkout, type WhoopCycle, type WhoopSleep, type WhoopWorkout } from "./wearable-map";
import { USER_AGENT, type Wearable } from "./wearables";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get<T>(token: string, url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, "User-Agent": USER_AGENT },
      cache: "no-store",
    });
    if (res.ok) return res.json() as Promise<T>;
    if (attempt < 3 && [429, 500, 502, 503, 504].includes(res.status)) {
      const wait = Number(res.headers.get("retry-after") ?? res.headers.get("x-ratelimit-reset"));
      await sleep(wait > 0 ? Math.min(wait, 60) * 1000 : 2 ** attempt * 500 + Math.random() * 400);
      continue;
    }
    throw new Error(`${new URL(url).host} ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

async function whoopAll<T>(token: string, path: string, from: string, to: string) {
  const out: T[] = [];
  const params = new URLSearchParams({ limit: "25", start: `${from}T00:00:00Z`, end: `${to}T00:00:00Z` });
  for (;;) {
    const res = await get<{ records?: T[]; next_token?: string }>(token, `https://api.prod.whoop.com/developer/v2${path}?${params}`);
    out.push(...(res.records ?? []));
    if (!res.next_token) return out;
    params.set("nextToken", res.next_token);
  }
}

async function ouraAll<T>(token: string, type: string, from: string, to: string) {
  const out: T[] = [];
  const params = new URLSearchParams({ start_date: from, end_date: to });
  for (;;) {
    const res = await get<{ data?: T[]; next_token?: string }>(token, `https://api.ouraring.com/v2/usercollection/${type}?${params}`);
    out.push(...(res.data ?? []));
    if (!res.next_token) return out;
    params.set("next_token", res.next_token);
  }
}

/** Everything for local dates [from, to]. Asks for a day either side to cover time zones. */
export async function fetchWearable(provider: Wearable, token: string, from: string, to: string): Promise<SyncInput> {
  const start = addDays(from, -1);
  const end = addDays(to, 2);
  if (provider === "whoop") {
    const [sleeps, workouts, cycles] = await Promise.all([
      whoopAll<WhoopSleep>(token, "/activity/sleep", start, end),
      whoopAll<WhoopWorkout>(token, "/activity/workout", start, end),
      whoopAll<WhoopCycle>(token, "/cycle", start, end),
    ]);
    return mapWhoop({ sleep: sleeps, workouts, cycles });
  }
  const [sleeps, activity, workouts] = await Promise.all([
    ouraAll<OuraSleep>(token, "sleep", start, end),
    ouraAll<OuraActivity>(token, "daily_activity", start, end),
    ouraAll<OuraWorkout>(token, "workout", start, end),
  ]);
  return mapOura({ sleep: sleeps, activity, workouts });
}
