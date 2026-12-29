// Pure mapping from WHOOP and Oura responses into the shapes sync-map already understands.
// Recovery, readiness and sleep scores are deliberately not read. Metrics a tracker doesn't
// report in a comparable way (floors, Zone Minutes, and for WHOOP daily calories) stay empty.
import { localDate, type DailyRollup, type SleepSession, type SleepStage } from "./health";
import { mapWorkouts, type SyncInput, type WorkoutRow } from "./sync-map";

const civil = (date: string): DailyRollup["civilStartTime"] => {
  const [year, month, day] = date.split("-").map(Number);
  return { date: { year, month, day } };
};

/** "-05:00", "+05:30" or a full ISO timestamp → google-duration offset such as "-18000s". */
export function utcOffset(value: string | undefined) {
  const m = value?.match(/([+-])(\d{2}):?(\d{2})$/);
  if (!m) return "0s";
  return `${(m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60)}s`;
}

const titleCase = (s: string) =>
  s.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/^./, (c) => c.toUpperCase());

const exercise = (start: string, end: string, offset: string, name: string, m: Record<string, number | undefined>) => ({
  interval: { startTime: new Date(start).toISOString(), endTime: new Date(end).toISOString(), startUtcOffset: offset },
  exerciseType: name.toUpperCase().replace(/[^A-Z0-9]+/g, "_"),
  displayName: titleCase(name),
  metricsSummary: m,
});

const empty = (): SyncInput => ({ steps: [], distance: [], floors: [], energy: [], azm: [], sleep: [], workouts: [] });

// --- WHOOP ---

export type WhoopSleep = {
  start: string;
  end: string;
  timezone_offset?: string;
  nap?: boolean;
  score_state?: string;
  score?: {
    stage_summary?: {
      total_in_bed_time_milli?: number;
      total_awake_time_milli?: number;
      total_light_sleep_time_milli?: number;
      total_slow_wave_sleep_time_milli?: number;
      total_rem_sleep_time_milli?: number;
    };
  };
};

export type WhoopWorkout = {
  start: string;
  end: string;
  timezone_offset?: string;
  sport_name?: string;
  score?: { average_heart_rate?: number; kilojoule?: number; distance_meter?: number };
};

export type WhoopCycle = { start: string; timezone_offset?: string; step_count?: number | null };

const KJ_PER_KCAL = 4.184;

export function whoopSleep(s: WhoopSleep): SleepSession | null {
  const st = s.score?.stage_summary;
  if (s.score_state !== "SCORED" || !st) return null;
  const min = (ms = 0) => String(Math.round(ms / 60_000));
  const light = st.total_light_sleep_time_milli ?? 0;
  const deep = st.total_slow_wave_sleep_time_milli ?? 0;
  const rem = st.total_rem_sleep_time_milli ?? 0;
  const offset = utcOffset(s.timezone_offset);
  return {
    interval: { startTime: s.start, endTime: s.end, startUtcOffset: offset, endUtcOffset: offset },
    metadata: { nap: !!s.nap },
    summary: {
      minutesAsleep: min(light + deep + rem),
      minutesInSleepPeriod: min(st.total_in_bed_time_milli),
      minutesAwake: min(st.total_awake_time_milli),
      stagesSummary: [
        { type: "DEEP", minutes: min(deep) },
        { type: "REM", minutes: min(rem) },
        { type: "LIGHT", minutes: min(light) },
      ],
    },
  };
}

export function mapWhoop(data: { sleep: WhoopSleep[]; workouts: WhoopWorkout[]; cycles: WhoopCycle[] }): SyncInput {
  const out = empty();
  out.sleep = data.sleep.flatMap((s) => whoopSleep(s) ?? []);
  out.workouts = mapWorkouts(
    data.workouts.map((w) => {
      const kj = w.score?.kilojoule;
      const meters = w.score?.distance_meter;
      return exercise(w.start, w.end, utcOffset(w.timezone_offset), w.sport_name ?? "Workout", {
        caloriesKcal: kj == null ? undefined : kj / KJ_PER_KCAL,
        distanceMillimeters: meters == null ? undefined : meters * 1000,
        averageHeartRateBeatsPerMinute: w.score?.average_heart_rate,
      });
    }),
  );
  // A cycle runs from one sleep onset to the next, so it belongs to the day 12 hours in.
  out.worn = new Set<string>();
  for (const c of data.cycles) {
    const date = localDate(new Date(Date.parse(c.start) + 12 * 3600_000).toISOString(), utcOffset(c.timezone_offset));
    out.worn.add(date);
    if (c.step_count != null) out.steps.push({ civilStartTime: civil(date), steps: { countSum: String(c.step_count) } });
  }
  return out;
}

// --- Oura ---

export type OuraSleep = {
  type?: string | null;
  bedtime_start: string;
  bedtime_end: string;
  total_sleep_duration?: number | null;
  time_in_bed?: number;
  awake_time?: number | null;
  deep_sleep_duration?: number | null;
  rem_sleep_duration?: number | null;
  light_sleep_duration?: number | null;
  latency?: number | null;
  sleep_phase_30_sec?: string | null;
  sleep_phase_5_min?: string | null;
};

export type OuraActivity = { day: string; steps?: number; active_calories?: number };

export type OuraWorkout = {
  activity?: string;
  start_datetime: string;
  end_datetime: string;
  calories?: number | null;
  distance?: number | null;
};

const OURA_STAGES: Record<string, string> = { "1": "DEEP", "2": "LIGHT", "3": "REM", "4": "AWAKE" };

/** Oura encodes the night as one digit per interval; merge runs into stages. */
export function ouraStages(start: string, phases: string, seconds: number): SleepStage[] {
  const t0 = Date.parse(start);
  const at = (i: number) => new Date(t0 + i * seconds * 1000).toISOString();
  return [...phases.matchAll(/(\d)\1*/g)].flatMap((m) =>
    OURA_STAGES[m[1]] ? [{ startTime: at(m.index), endTime: at(m.index + m[0].length), type: OURA_STAGES[m[1]] }] : [],
  );
}

export function ouraSleep(s: OuraSleep): SleepSession | null {
  // "rest" is time lying still that Oura doesn't count as sleep.
  if (s.type === "deleted" || s.type === "rest" || s.total_sleep_duration == null) return null;
  const min = (sec?: number | null) => (sec == null ? undefined : String(Math.round(sec / 60)));
  const start = new Date(s.bedtime_start).toISOString();
  const phases = s.sleep_phase_30_sec ?? s.sleep_phase_5_min;
  return {
    interval: {
      startTime: start,
      endTime: new Date(s.bedtime_end).toISOString(),
      startUtcOffset: utcOffset(s.bedtime_start),
      endUtcOffset: utcOffset(s.bedtime_end),
    },
    metadata: { mainSleep: s.type === "long_sleep", nap: s.type === "late_nap" },
    stages: phases ? ouraStages(start, phases, s.sleep_phase_30_sec ? 30 : 300) : undefined,
    summary: {
      minutesAsleep: min(s.total_sleep_duration),
      minutesInSleepPeriod: min(s.time_in_bed),
      minutesAwake: min(s.awake_time),
      minutesToFallAsleep: min(s.latency),
      stagesSummary: (
        [
          ["DEEP", s.deep_sleep_duration],
          ["REM", s.rem_sleep_duration],
          ["LIGHT", s.light_sleep_duration],
        ] as const
      ).flatMap(([type, sec]) => (sec == null ? [] : [{ type, minutes: min(sec) }])),
    },
  };
}

export function mapOura(data: { sleep: OuraSleep[]; activity: OuraActivity[]; workouts: OuraWorkout[] }): SyncInput {
  const out = empty();
  out.sleep = data.sleep.flatMap((s) => ouraSleep(s) ?? []);
  for (const a of data.activity) {
    const civilStartTime = civil(a.day);
    if (a.steps != null) out.steps.push({ civilStartTime, steps: { countSum: String(a.steps) } });
    if (a.active_calories != null) out.energy.push({ civilStartTime, activeEnergyBurned: { kcalSum: a.active_calories } });
  }
  out.workouts = mapWorkouts(
    data.workouts.map((w) =>
      exercise(w.start_datetime, w.end_datetime, utcOffset(w.start_datetime), w.activity ?? "Workout", {
        caloriesKcal: w.calories ?? undefined,
        distanceMillimeters: w.distance == null ? undefined : w.distance * 1000,
      }),
    ),
  );
  return out;
}

/** Workouts outside the synced range are dropped so they aren't counted or left behind. */
export const workoutsWithin = (workouts: WorkoutRow[], from: string, to: string) =>
  workouts.filter((w) => w.local_date >= from && w.local_date <= to);
