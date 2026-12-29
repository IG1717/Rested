import { describe, expect, it } from "vitest";
import { mapDays } from "@/lib/sync-map";
import { mapOura, mapWhoop, ouraStages, utcOffset } from "@/lib/wearable-map";

describe("utcOffset", () => {
  it("reads offsets and ISO timestamps", () => {
    expect(utcOffset("-05:00")).toBe("-18000s");
    expect(utcOffset("2026-11-25T06:00:00+05:30")).toBe("19800s");
    expect(utcOffset("2026-11-25T06:00:00Z")).toBe("0s");
  });
});

describe("mapWhoop", () => {
  const h = 3_600_000;
  const input = mapWhoop({
    sleep: [
      {
        start: "2026-11-25T04:00:00Z",
        end: "2026-11-25T12:00:00Z",
        timezone_offset: "-05:00",
        score_state: "SCORED",
        score: {
          stage_summary: {
            total_in_bed_time_milli: 8 * h,
            total_awake_time_milli: h,
            total_light_sleep_time_milli: 4 * h,
            total_slow_wave_sleep_time_milli: 1.5 * h,
            total_rem_sleep_time_milli: 1.5 * h,
          },
        },
      },
      { start: "2026-11-24T04:00:00Z", end: "2026-11-24T12:00:00Z", score_state: "PENDING_SCORE" },
    ],
    workouts: [
      {
        start: "2026-11-25T22:00:00Z",
        end: "2026-11-25T22:30:00Z",
        timezone_offset: "-05:00",
        sport_name: "running",
        score: { kilojoule: 1255.2, distance_meter: 5000, average_heart_rate: 150 },
      },
    ],
    // Starts at 11 PM local on the 24th, so it's the 25th's cycle.
    cycles: [{ start: "2026-11-25T04:00:00Z", timezone_offset: "-05:00" }],
  });
  const { rows } = mapDays("2026-11-24", "2026-11-25", input);

  it("maps a scored night and skips unscored ones", () => {
    expect(rows[1]).toMatchObject({
      sleep_minutes: 420,
      in_bed_minutes: 480,
      deep_minutes: 90,
      rem_minutes: 90,
      light_minutes: 240,
      bed_clock_min: 660,
      wake_clock_min: 7 * 60,
    });
    expect(rows[0].sleep_minutes).toBeNull();
  });

  it("maps workouts and leaves unreported stats empty", () => {
    expect(input.workouts[0]).toMatchObject({ display_name: "Running", duration_min: 30, kcal: 300, distance_m: 5000 });
    expect(rows[1]).toMatchObject({ workouts: 1, workout_minutes: 30, steps: null, active_kcal: null, azm: null });
    expect(rows[0].workouts).toBeNull();
  });
});

describe("mapOura", () => {
  const input = mapOura({
    sleep: [
      {
        type: "long_sleep",
        bedtime_start: "2026-11-24T23:00:00-05:00",
        bedtime_end: "2026-11-25T07:00:00-05:00",
        total_sleep_duration: 25_200,
        time_in_bed: 28_800,
        awake_time: 3600,
        deep_sleep_duration: 5400,
        rem_sleep_duration: 5400,
        light_sleep_duration: 14_400,
        latency: 600,
        sleep_phase_5_min: "4221133",
      },
      { type: "rest", bedtime_start: "2026-11-25T13:00:00-05:00", bedtime_end: "2026-11-25T14:00:00-05:00", total_sleep_duration: 1800 },
    ],
    activity: [{ day: "2026-11-25", steps: 9000, active_calories: 450 }],
    workouts: [],
  });
  const { rows } = mapDays("2026-11-25", "2026-11-25", input);

  it("maps the night and daily totals, ignoring rest periods", () => {
    expect(rows[0]).toMatchObject({
      sleep_minutes: 420,
      fall_asleep_minutes: 10,
      nap_minutes: null,
      bed_clock_min: 660,
      wake_clock_min: 7 * 60,
      steps: 9000,
      active_kcal: 450,
      workouts: 0,
    });
    expect(JSON.parse(rows[0].sleep_stages!)).toEqual([
      [0, 5, "AWAKE"],
      [5, 10, "LIGHT"],
      [15, 10, "DEEP"],
      [25, 10, "REM"],
    ]);
  });

  it("merges runs of the same stage", () => {
    expect(ouraStages("2026-11-25T00:00:00Z", "1111", 30)).toHaveLength(1);
  });
});
