import { it, expect } from "vitest";
import { tx, hash, secret } from "./db.server";
import { sync } from "./sync.server";
import { consoleAPI, tokenAction } from "./console.server";
delete process.env.DATABASE_URL;
process.env.BG_DATA = "memory://";
it("enforces ownership, processes sync atomically, and cascades deletion", async () => {
  const user = async () => {
    const key = secret();
    await tx(async (q) => {
      const [u] = await q(
        "insert into accounts(email,verified) values($1,true) returning id",
        [secret() + "@example.org"],
      );
      await q("insert into sessions(hash,owner_id) values($1,$2)", [
        hash(key),
        u.id,
      ]);
    });
    return key;
  };
  const a = await user(),
    b = await user();
  const call = async (action: string, body: object = {}, s = a) =>
    (
      await consoleAPI(
        new Request("http://localhost", {
          method: "POST",
          body: JSON.stringify({ action, ...body }),
        }),
        s,
      )
    ).json();
  const { id } = await call("add", { name: "Test" });
  await call("rename", { id, name: "Renamed" });
  expect((await call("state")).bike.name).toBe("Renamed");
  const deviceId = "bike-123";
  const { token } = await call("register", { id, deviceId });
  expect(token).toMatch(/^bgd_[\w-]{43}$/);
  expect((await call("state", {}, b)).bikes).toEqual([]);
  await expect(tokenAction(b, deviceId, false)).rejects.toThrow();
  await call("delete", { id }, b);
  const body = { device_id: deviceId, armed: false };
  function post(data: object | string = body, key = token) {
    return sync(
      new Request("https://localhost/api/public/device/sync", {
        method: "POST",
        headers: { Authorization: key ? "Bearer " + key : "" },
        body: typeof data === "string" ? data : JSON.stringify(data),
      }),
    );
  }
  for (const key of ["", "bgd_bad", "x", "bgd_" + "a".repeat(125)])
    expect((await post(body, key)).status).toBe(401);
  expect((await post("{")).status).toBe(400);
  expect((await post({ ...body, battery_voltage: 7 })).status).toBe(400);
  const event = {
    recorded_at: new Date().toISOString(),
    event_type: "TAMPER_TRIGGERED",
    client_event_id: "evt",
  };
  const payload = {
    ...body,
    firmware_version: "1.0.0",
    battery_voltage: 3.35,
    events: [
      event,
      { ...event, client_event_id: "evt2" },
      { ...event, event_type: "FALL_DETECTED", client_event_id: "evt3" },
    ],
    gps: [{ latitude: 0, longitude: 0, is_valid: true }, { is_valid: false }],
    readings: [{ accel_x: 1 }],
  };
  expect((await (await post(payload)).json()).events_accepted).toBe(3);
  expect((await (await post(payload)).json()).events_accepted).toBe(0);
  const state = await call("state");
  expect(state.device).toMatchObject({
    firmware_version: "1.0.0",
    battery_percent: 6,
  });
  expect(state.device.last_seen).toBeTruthy();
  expect(state.device.device_token_hash).toBeUndefined();
  expect(state.fix.latitude).toBe(0);
  await call("ack", { id: state.events[0].id });
  expect(
    (await call("state")).events.some(
      (x: { acknowledged: boolean }) => x.acknowledged,
    ),
  ).toBe(true);
  await call("ARM", { id: deviceId });
  await call("DISARM", { id: deviceId });
  const { command } = await (await post()).json();
  expect(command.type).toBe("DISARM");
  expect(
    (await (await post({ ...body, executed_command_ids: [command.id] })).json())
      .command,
  ).toBeNull();
  expect(
    (
      await tx((q) =>
        q("select status from device_commands order by created_at"),
      )
    ).map((c) => c.status),
  ).toEqual(["superseded", "executed"]);
  await post({ ...body, armed: true });
  expect((await call("state")).device.desired_armed).toBe(true);
  const next = await tokenAction(a, deviceId, false);
  expect((await post()).status).toBe(401);
  expect((await post(body, next.token)).status).toBe(200);
  await tokenAction(a, deviceId, true);
  expect((await post(body, next.token)).status).toBe(401);
  await call("delete", { id });
  for (const t of [
    "bicycles",
    "devices",
    "sensor_readings",
    "gps_locations",
    "security_events",
    "device_commands",
  ])
    expect(await tx((q) => q("select * from " + t))).toEqual([]);
});
