import { z } from "zod";
import { severity } from "./bikeguard";
const n = z.number(),
  time = z.iso.datetime({ offset: true }),
  coords = {
    latitude: n.min(-90).max(90).nullish(),
    longitude: n.min(-180).max(180).nullish(),
  };
export const hardware = z.string().regex(/^[a-zA-Z0-9_-]{3,64}$/);
export const payload = z.object({
  device_id: hardware,
  armed: z.boolean(),
  battery_voltage: n.min(0).max(6).optional(),
  firmware_version: z.string().max(32).optional(),
  executed_command_ids: z.array(z.uuid()).max(20).default([]),
  readings: z
    .array(
      z
        .object({
          recorded_at: time,
          accel_x: n,
          accel_y: n,
          accel_z: n,
          gyro_x: n,
          gyro_y: n,
          gyro_z: n,
          vibration_detected: z.boolean(),
          battery_voltage: n,
        })
        .partial(),
    )
    .max(200)
    .default([]),
  gps: z
    .array(
      z.object({
        ...coords,
        recorded_at: time.optional(),
        altitude: n.nullish(),
        speed_kmh: n.nullish(),
        hdop: n.nullish(),
        satellites: z.int().min(0).max(99).nullish(),
        is_valid: z.boolean(),
      }),
    )
    .max(200)
    .default([]),
  events: z
    .array(
      z.object({
        ...coords,
        recorded_at: time,
        client_event_id: z.string().min(1).max(64),
        event_type: z.enum(Object.keys(severity) as [keyof typeof severity]),
        description: z.string().max(280).optional(),
      }),
    )
    .max(100)
    .default([]),
});
