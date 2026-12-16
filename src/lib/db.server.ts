import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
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
async function open() {
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    if (
      !(await pool.query("select to_regclass('public.bicycles') as t")).rows[0]
        .t
    )
      await pool.query(sql);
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
  return db;
}
export async function tx<T>(fn: (q: Query) => Promise<T>) {
  const db = await (globalDb.bikeDB ??= open());
  if (db instanceof pg.Pool) {
    const c = await db.connect();
    try {
      await c.query("begin");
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
  await q("set local role authenticated");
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
