import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import pairing from "./pair.sql?raw";
import sql from "./init.sql?raw";
import { createHash, randomBytes } from "node:crypto";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export type Query = (
  s: string,
  p?: unknown[],
) => Promise<Record<string, any>[]>;
const globalDb = globalThis as typeof globalThis & {
  bikeDB?: ReturnType<typeof open>;
};
// Managed PostgreSQL providers may prohibit CREATE ROLE. In this mode the
// private database owner is subject to FORCE RLS, with transaction-local
// authority for trusted server jobs. The browser never receives SQL access.
const managed = process.env.BG_MANAGED_PG === "1";
function managedSchema() {
  const tables = [
    "bicycles",
    "devices",
    "sensor_readings",
    "gps_locations",
    "security_events",
    "device_commands",
  ];
  return (
    sql
      .split("\n")
      .filter((line) => !/^create role |^grant /i.test(line))
      .join("\n")
      .replaceAll(" to authenticated using(", " to current_user using(") +
    tables
      .map(
        (t) =>
          "alter table " +
          t +
          " force row level security; create policy service on " +
          t +
          " to current_user using(current_setting('app.service',true)='on') with check(current_setting('app.service',true)='on');",
      )
      .join("\n")
  );
}
async function open() {
  if (managed && !process.env.DATABASE_URL)
    throw Error("Managed mode requires DATABASE_URL");
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select pg_advisory_xact_lock(hashtext('bikeguard.init'))");
      if (managed) {
        const role = (
          await c.query(
            "select rolsuper,rolbypassrls from pg_roles where rolname=current_user",
          )
        ).rows[0];
        if (role.rolsuper || role.rolbypassrls)
          throw Error("Managed database user must enforce RLS");
      }
      if (
        !(await c.query("select to_regclass('public.bicycles') as t")).rows[0].t
      ) {
        await c.query(
          managed
            ? managedSchema()
            : sql + "\ngrant authenticated to current_user;",
        );
      }
      if (managed) {
        const result = await c.query(
          "select count(*) as n from pg_class where relnamespace='public'::regnamespace and relname in ('devices','bicycles','sensor_readings','gps_locations','security_events','device_commands') and relforcerowsecurity and relrowsecurity",
        );
        if (Number(result.rows[0].n) !== 6)
          throw Error("Use a fresh managed database with forced RLS");
      }
      await c.query(pairing);
      await c.query("commit");
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
    return pool;
  }
  const db = new PGlite(process.env.BG_DATA || "./.bikeguard");
  if (
    !(
      await db.query<{ t: string }>(
        "select to_regclass('public.bicycles') as t",
      )
    ).rows[0].t
  )
    await db.exec("begin;" + sql + "commit;");
  await db.exec(pairing);
  return db;
}
export async function tx<T>(fn: (q: Query) => Promise<T>) {
  const db = await (globalDb.bikeDB ??= open());
  if (db instanceof pg.Pool) {
    const c = await db.connect();
    try {
      await c.query("begin");
      if (managed) await c.query("set local app.service = 'on'");
      const result = await fn(async (s, p) => (await c.query(s, p)).rows);
      await c.query("commit");
      return result;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  }
  return db.transaction((t) =>
    fn(async (s, p) => (await t.query<Record<string, any>>(s, p)).rows),
  );
}
export async function scope(q: Query, id: string) {
  await q("select set_config('app.owner',$1,true)", [id]);
  await q(
    managed ? "set local app.service = 'off'" : "set local role authenticated",
  );
}
export const owner = async (q: Query, token: string) =>
  (
    await q("select owner_id from sessions where hash=$1 and expires>now()", [
      hash(token),
    ])
  )[0]?.owner_id as string | undefined;
export async function listen(uid: string, cb: () => void) {
  const db = await (globalDb.bikeDB ??= open());
  if (db instanceof pg.Pool) {
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
    });
    client.on("notification", (msg) => {
      if (msg.payload === uid) cb();
    });
    client.on("error", () => client.end().catch(() => {}));
    await client.connect();
    await client.query("LISTEN bikeguard");
    return () => client.end();
  }
  return db.listen("bikeguard", (payload) => {
    if (payload === uid) cb();
  });
}
