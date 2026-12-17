import { tx, hash, owner, scope, secret, type Query } from "./db.server";
import { isFactory } from "./pair.server";
import { hardware } from "./schema";
import { z } from "zod";
async function rotate(q: Query, id: string, revoke: boolean) {
  if (id.startsWith("BG2-"))
    throw Error("Factory credentials are device-managed");
  if (!(await q("select id from devices where id=$1", [id])).length)
    throw Error("Device unavailable");
  await q("reset role");
  const token = "bgd_" + secret();
  await q(
    "update devices set device_token_hash=$2,revoked_at=$3 where id=$1 and owns_device(id)",
    [id, revoke ? null : hash(token), revoke ? new Date() : null],
  );
  return { ok: true, token: revoke ? null : token };
}
export function tokenAction(session: string, id: string, revoke: boolean) {
  return tx(async (q) => {
    const user = await owner(q, session);
    if (!user) throw Error("Sign in required");
    await scope(q, user);
    return rotate(q, id, revoke);
  });
}
const text = z.string().trim().min(1).max(100);
export async function consoleAPI(r: Request, session: string) {
  const p = await r.json(),
    id = p.id;
  return tx(async (q) => {
    const user = await owner(q, session);
    if (!user)
      return Response.json({ error: "Sign in required" }, { status: 401 });
    const factory = await isFactory(q, user);
    const customer = !!(
      await q("select 1 from accounts where id=$1 and email like 'rider:%'", [
        user,
      ])
    ).length;
    if (customer && ["add", "register"].includes(p.action))
      return Response.json(
        { error: "Use Add device to pair a tracker." },
        { status: 403 },
      );
    await scope(q, user);
    switch (p.action) {
      case "state": {
        const bikes = await q("select * from bicycles order by created_at");
        const devices = await q(
          "select id,bicycle_id,armed,desired_armed,battery_voltage,battery_percent,firmware_version,last_seen,created_at,revoked_at from devices",
        );
        const bike = bikes.find((x) => x.id === id) || bikes[0];
        const d = devices.find((x) => x.bicycle_id === bike?.id);
        const args = [d?.id ?? null];
        const gps = await q(
          "select * from gps_locations where device_id=$1 order by recorded_at desc,id desc limit 200",
          args,
        );
        const [fix] = await q(
          "select * from gps_locations where device_id=$1 and is_valid and latitude is not null and longitude is not null order by recorded_at desc,id desc limit 1",
          args,
        );
        const readings = await q(
          "select * from sensor_readings where device_id=$1 order by recorded_at desc,id desc limit 60",
          args,
        );
        const events = await q(
          "select * from security_events where device_id=$1 order by created_at desc",
          args,
        );
        const [pending] = await q(
          "select command_type from device_commands where device_id=$1 and command_type in ('ARM','DISARM') and status in ('pending','acknowledged') order by created_at desc limit 1",
          args,
        );
        return Response.json({
          bikes,
          factory,
          customer,
          bike,
          device: d,
          gps,
          fix,
          readings,
          events,
          pending: !!pending,
        });
      }
      case "add":
        return Response.json(
          (
            await q(
              "insert into bicycles(name,description,frame_number) values($1,$2,$3) returning id",
              [
                text.parse(p.name),
                z
                  .string()
                  .max(500)
                  .parse(p.description || ""),
                z
                  .string()
                  .max(100)
                  .parse(p.frame || ""),
              ],
            )
          )[0],
        );
      case "rename":
        await q("update bicycles set name=$2 where id=$1", [
          z.uuid().parse(id),
          text.parse(p.name),
        ]);
        break;
      case "delete":
        await q("delete from bicycles where id=$1", [z.uuid().parse(id)]);
        break;
      case "register":
        if (String(p.deviceId).startsWith("BG2-"))
          throw Error("Use the pairing code");
        await q("insert into devices(id,bicycle_id) values($1,$2)", [
          hardware.parse(p.deviceId),
          z.uuid().parse(id),
        ]);
        return Response.json(await rotate(q, p.deviceId, false));
      case "ack":
        await q(
          "update security_events set acknowledged=true,acknowledged_at=now() where id=$1",
          [z.uuid().parse(id)],
        );
        break;
      case "ARM":
      case "DISARM":
      case "LOCATE_NOW":
        hardware.parse(id);
        if (p.action !== "LOCATE_NOW")
          await q("update devices set desired_armed=$2 where id=$1", [
            id,
            p.action === "ARM",
          ]);
        await q(
          "insert into device_commands(device_id,command_type) values ($1,$2)",
          [id, p.action],
        );
        break;
      default:
        throw Error("Invalid action");
    }
    return Response.json({ ok: true });
  });
}
