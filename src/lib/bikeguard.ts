export const ONLINE_MS = 120000;
export const LIVE_MS = 600000;
export const DEBOUNCE_MS = 60000;
export const severity = {
  MOTION_DETECTED: "high",
  TAMPER_TRIGGERED: "critical",
  FALL_DETECTED: "medium",
  GEOFENCE_BREACH: "high",
  LOW_BATTERY: "low",
} as const;
export type Fix = {
  recorded_at: string;
  latitude: number | null;
  longitude: number | null;
  is_valid: boolean;
};
export function valid(
  f?: Fix,
): f is Fix & { latitude: number; longitude: number } {
  return (
    !!f?.is_valid &&
    f.latitude != null &&
    f.longitude != null &&
    Math.abs(f.latitude) <= 90 &&
    Math.abs(f.longitude) <= 180 &&
    Number.isFinite(Date.parse(f.recorded_at))
  );
}
export function locationState(f?: Fix, now = Date.now()) {
  if (!valid(f)) return "No GPS fix";
  return now - Date.parse(f.recorded_at) > LIVE_MS
    ? "Last known location (stale)"
    : "Live location";
}
export function online(seen?: string | null, now = Date.now()) {
  return !!seen && now - Date.parse(seen) <= ONLINE_MS;
}
export const batteryPercent = (v: number) =>
  Math.round(Math.min(100, Math.max(0, ((v - 3.3) / (4.2 - 3.3)) * 100)));
export const lowBattery = (v: number) => v < 3.4;
export const armState = (reported: boolean, desired: boolean) =>
  reported === desired
    ? reported
      ? "armed"
      : "disarmed"
    : desired
      ? "arming_pending"
      : "disarming_pending";
export function relative(t?: string | null, now = Date.now()) {
  if (!t) return "never";
  const s = Math.max(0, Math.floor((now - Date.parse(t)) / 1000));
  return (
    (s < 60
      ? s + "s"
      : s < 3600
        ? Math.floor(s / 60) + "m"
        : s < 86400
          ? Math.floor(s / 3600) + "h"
          : Math.floor(s / 86400) + "d") + " ago"
  );
}
type E = {
  client_event_id: string;
  event_type: keyof typeof severity;
  recorded_at: string;
};
export function accept<T extends E>(incoming: T[], previous: E[]) {
  const ids = new Set(previous.map((x) => x.client_event_id)),
    seen = [...previous];
  return [...incoming]
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    .filter((e) => {
      if (ids.has(e.client_event_id)) return false;
      ids.add(e.client_event_id);
      if (
        seen.some(
          (x) =>
            x.event_type === e.event_type &&
            Math.abs(Date.parse(x.recorded_at) - Date.parse(e.recorded_at)) <
              DEBOUNCE_MS,
        )
      )
        return false;
      seen.push(e);
      return true;
    });
}
export function resolve(
  commands: { id: string; command_type: string; created_at: string }[],
) {
  const sorted = [...commands].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at),
  );
  const arms = sorted.filter((c) => ["ARM", "DISARM"].includes(c.command_type));
  return {
    command: sorted[0] ?? null,
    arm: arms[0],
    superseded: arms.slice(1).map((x) => x.id),
  };
}
