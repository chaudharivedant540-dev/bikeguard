import { hash, tx } from "./db.server";
import { payload } from "./schema";
import {
  accept,
  lowBattery,
  batteryPercent,
  resolve,
  severity,
  DEBOUNCE_MS,
} from "./bikeguard";
import { timingSafeEqual } from "node:crypto";
export async function sync(r: Request) {
  const unauthorized = () =>
    Response.json({ error: "unauthorized" }, { status: 401 });
  const token = r.headers
    .get("authorization")
    ?.match(/^Bearer (bgd_[\w-]{1,124})$/)?.[1];
  if (!token) return unauthorized();
  const result = payload.safeParse(await r.json().catch(() => null));
  if (!result.success)
    return Response.json({ error: "invalid payload" }, { status: 400 });
  const p = result.data,
    id = p.device_id,
    v = p.battery_voltage;
  return tx(async (q) => {
    const [d] = await q(
      "select device_token_hash,revoked_at from devices where id=$1 for update",
      [id],
    );
    if (
      !d?.device_token_hash ||
      d.revoked_at ||
      !timingSafeEqual(
        Buffer.from(hash(token)),
        Buffer.from(d.device_token_hash),
      )
    )
      return unauthorized();
    const now = new Date().toISOString();
    await q(
      "update devices set armed=$2,battery_voltage=coalesce($3,battery_voltage),battery_percent=coalesce($4,battery_percent),firmware_version=coalesce($5,firmware_version),last_seen=$6 where id=$1",
      [
        id,
        p.armed,
        v ?? null,
        v == null ? null : batteryPercent(v),
        p.firmware_version ?? null,
        now,
      ],
    );
    for (const [table, rows] of [
      ["gps_locations", p.gps],
      ["sensor_readings", p.readings],
    ] as const) {
      for (const x of rows) {
        const row = { ...x, device_id: id, recorded_at: x.recorded_at || now };
        await q(
          "insert into " +
            table +
            " (" +
            Object.keys(row).join(",") +
            ") values (" +
            Object.keys(row)
              .map((_, i) => "$" + (i + 1))
              .join(",") +
            ")",
          Object.values(row),
        );
      }
    }
    if (v != null && lowBattery(v))
      p.events.push({
        client_event_id: "auto-lowbat-" + now.slice(0, 16),
        recorded_at: now,
        event_type: "LOW_BATTERY",
        description: "Battery at " + v.toFixed(2) + "V",
      });
    const times = p.events.map((x) => Date.parse(x.recorded_at));
    const existing = times.length
      ? await q(
          "select event_type,client_event_id,created_at as recorded_at from security_events where device_id=$1 and (client_event_id=any($2::text[]) or created_at between $3 and $4)",
          [
            id,
            p.events.map((x) => x.client_event_id),
            new Date(Math.min(...times) - DEBOUNCE_MS),
            new Date(Math.max(...times) + DEBOUNCE_MS),
          ],
        )
      : [];
    const accepted = accept(
      p.events,
      existing.map((x) => ({
        event_type: x.event_type,
        client_event_id: x.client_event_id,
        recorded_at: new Date(x.recorded_at).toISOString(),
      })),
    );
    for (const e of accepted)
      await q(
        "insert into security_events(device_id,client_event_id,event_type,severity,description,latitude,longitude,created_at) values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing",
        [
          id,
          e.client_event_id,
          e.event_type,
          severity[e.event_type],
          e.description ?? null,
          e.latitude ?? null,
          e.longitude ?? null,
          e.recorded_at,
        ],
      );
    for (const cid of p.executed_command_ids)
      await q(
        "update device_commands set status='executed',executed_at=now() where device_id=$1 and id=$2 and status='acknowledged'",
        [id, cid],
      );
    const cmds = await q(
      "select id,command_type,created_at from device_commands where device_id=$1 and status in ('pending','acknowledged') order by created_at desc limit 50",
      [id],
    );
    const { command, arm } = resolve(
      cmds.map((c) => ({
        id: c.id,
        command_type: c.command_type,
        created_at: new Date(c.created_at).toISOString(),
      })),
    );
    if (arm)
      await q(
        "update device_commands set status='superseded' where device_id=$1 and command_type in ('ARM','DISARM') and status in ('pending','acknowledged') and id<>$2",
        [id, arm.id],
      );
    else
      await q(
        "update devices set desired_armed=armed where id=$1 and not exists(select from device_commands where device_id=$1 and command_type in ('ARM','DISARM') and status in ('pending','acknowledged'))",
        [id],
      );
    if (command)
      await q(
        "update device_commands set status='acknowledged' where device_id=$1 and id=$2",
        [id, command.id],
      );
    return Response.json({
      ok: true,
      server_time: now,
      events_accepted: accepted.length,
      command: command ? { id: command.id, type: command.command_type } : null,
    });
  });
}
