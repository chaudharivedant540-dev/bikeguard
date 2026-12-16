import { it, expect } from "vitest";
import {
  online,
  locationState,
  valid,
  lowBattery,
  batteryPercent,
  armState,
  accept,
  resolve,
  relative,
  severity,
} from "./bikeguard";
const now = Date.now(),
  ago = (seconds: number) => new Date(now - seconds * 1000).toISOString();
it("evaluates timestamps including exact boundaries", () => {
  expect(online()).toBe(false);
  expect([119, 120, 121].map((s) => online(ago(s), now))).toEqual([
    true,
    true,
    false,
  ]);
  expect(relative()).toBe("never");
  expect([59, 60, 3600, 86400].map((s) => relative(ago(s), now))).toEqual([
    "59s ago",
    "1m ago",
    "1h ago",
    "1d ago",
  ]);
});
it("distinguishes stale, absent and invalid coordinates", () => {
  const f = {
    is_valid: true,
    longitude: 0,
    latitude: 0,
    recorded_at: ago(540),
  };
  expect(
    [9, 10, 11].map((m) =>
      locationState({ ...f, recorded_at: ago(m * 60) }, now),
    ),
  ).toEqual(["Live location", "Live location", "Last known location (stale)"]);
  expect(locationState()).toBe("No GPS fix");
  for (const props of [
    { is_valid: false },
    { latitude: null },
    { longitude: 181 },
    { latitude: -91 },
    { longitude: NaN },
  ])
    expect(valid({ ...f, ...props })).toBe(false);
});
it("clamps voltage and applies strict threshold", () => {
  expect([0, 3.3, 3.35, 3.75, 4.2, 5].map(batteryPercent)).toEqual([
    0, 0, 6, 50, 100, 100,
  ]);
  expect([3.39, 3.4].map(lowBattery)).toEqual([true, false]);
});
it("distinguishes reported and desired states", () => {
  expect([
    armState(true, true),
    armState(false, false),
    armState(true, false),
    armState(false, true),
  ]).toEqual(["armed", "disarmed", "disarming_pending", "arming_pending"]);
});
it("sorts and suppresses duplicate ids and same-type events within 60 seconds", () => {
  const e = (id: string, t: number) => ({
    client_event_id: id,
    recorded_at: ago(t),
    event_type: "MOTION_DETECTED" as const,
  });
  expect(
    accept(
      [
        e("b", 0),
        e("b", 0),
        e("x", 1),
        e("a", 60),
        e("old", 180),
        { ...e("c", 59), event_type: "FALL_DETECTED" },
      ],
      [e("old", 120)],
    ).map((x) => x.client_event_id),
  ).toEqual(["a", "c", "b"]);
  expect(severity).toEqual({
    MOTION_DETECTED: "high",
    FALL_DETECTED: "medium",
    TAMPER_TRIGGERED: "critical",
    GEOFENCE_BREACH: "high",
    LOW_BATTERY: "low",
  });
});
it("chooses one newest command and supersedes stale arm requests", () => {
  const c = (id: string, command_type: string) => ({
    id,
    command_type,
    created_at: ago(+id),
  });
  const result = resolve([c("2", "ARM"), c("0", "DISARM"), c("1", "PING")]);
  expect(result.command?.command_type).toBe("DISARM");
  expect(result.superseded).toEqual(["2"]);
  expect(resolve([]).command).toBeNull();
});
