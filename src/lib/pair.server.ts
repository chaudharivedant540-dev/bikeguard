import { z } from "zod";
import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { tx, owner, hash, secret, type Query } from "./db.server";

const device = z.string().regex(/^BG2-[0-9a-f]{16}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const label = z
  .object({ deviceId: device, codeHash: digest, tokenHash: digest })
  .strict();
const claim = z.object({
  deviceId: device,
  code: z.string().regex(/^[a-f0-9]{32}$/),
  name: z.string().trim().min(1).max(100),
});
const login = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{2,31}$/),
  password: z.string().min(10).max(128),
});
const derive = async (p: string, s: string) =>
  (await promisify(scrypt)(p, s, 64)) as Buffer;
const attempts = new Map<string, number[]>();
const denied = () =>
  Response.json(
    { error: "This code is invalid or has already been used." },
    { status: 409 },
  );
export async function isFactory(q: Query, uid: string) {
  return (
    !!process.env.BG_OWNER_KEY &&
    !!(
      await q("select id from accounts where id=$1 and email='render-owner'", [
        uid,
      ])
    ).length
  );
}
export async function provision(session: string, input: unknown) {
  const { deviceId, tokenHash, codeHash } = label.parse(input);
  return tx(async (q) => {
    const uid = await owner(q, session);
    if (!uid || !(await isFactory(q, uid)))
      return Response.json({ error: "Owner access required" }, { status: 403 });
    const rows = await q(
      "insert into pairing_labels(device_id,claim_hash,token_hash) values($1,$2,$3) on conflict do nothing returning device_id",
      [deviceId, codeHash, tokenHash],
    );
    if (
      !rows.length &&
      !(
        await q(
          "select device_id from pairing_labels where device_id=$1 and claim_hash=$2 and token_hash=$3 and used_at is null",
          [deviceId, codeHash, tokenHash],
        )
      ).length
    )
      return denied();
    return Response.json({ ok: true });
  });
}
export async function rider(
  route: string,
  session: string,
  p: unknown,
  setCookie: (v: string) => string,
) {
  const credentials = route === "claim" ? null : login.parse(p);
  const identity = credentials ? "rider:" + credentials.username : "";
  if (credentials) {
    const now = Date.now();
    if (attempts.size > 2000)
      for (const [id, t] of attempts)
        if (t.at(-1)! < now - 60000) attempts.delete(id);
    const hits = (attempts.get(identity) || []).filter((n) => now - n < 60000);
    if (hits.length >= 8 || attempts.size > 5000)
      return Response.json(
        { error: "Try again in a minute." },
        { status: 429 },
      );
    attempts.set(identity, [...hits, now]);
  }
  if (route === "rider-login" && credentials) {
    const [account] = await tx((q) =>
      q("select id,password from accounts where email=$1", [identity]),
    );
    const [salt, key] = (account?.password || "unknown:").split(":");
    const test = await derive(credentials.password, salt);
    if (!key || !timingSafeEqual(Buffer.from(key, "hex"), test))
      return Response.json(
        { error: "Incorrect username or password." },
        { status: 403 },
      );
    const sessionKey = secret();
    await tx((q) =>
      q("insert into sessions(hash,owner_id) values($1,$2)", [
        hash(sessionKey),
        account.id,
      ]),
    );
    return Response.json(
      { ok: true },
      { headers: { "Set-Cookie": setCookie(sessionKey) } },
    );
  }
  const { code, deviceId, name } = claim.parse(p);
  const codeHash = hash(code);
  const find =
    "select token_hash from pairing_labels where device_id=$1 and claim_hash=$2 and used_at is null";
  if (!(await tx((q) => q(find, [deviceId, codeHash]))).length) return denied();
  const salt = secret();
  const encoded = credentials
    ? salt + ":" + (await derive(credentials.password, salt)).toString("hex")
    : null;
  return tx(async (q) => {
    const [pending] = await q(find + " for update", [deviceId, codeHash]);
    if (!pending) return denied();
    let uid = await owner(q, session);
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (credentials) {
      if (uid)
        return Response.json(
          { error: "Already signed in. Reload to pair." },
          { status: 409 },
        );
      const [created] = await q(
        "insert into accounts(email,password,verified) values($1,$2,true) on conflict do nothing returning id",
        [identity, encoded],
      );
      if (!created)
        return Response.json(
          { error: "Username taken. Sign in or choose another." },
          { status: 409 },
        );
      uid = created.id;
      const s = secret();
      await q("insert into sessions(hash,owner_id) values($1,$2)", [
        hash(s),
        uid,
      ]);
      headers.set("Set-Cookie", setCookie(s));
    }
    if (!uid)
      return Response.json(
        { error: "Sign in again before pairing." },
        { status: 403 },
      );
    const [bike] = await q(
      "insert into bicycles(owner_id,name) values($1,$2) returning id",
      [uid, name],
    );
    await q(
      "insert into devices(id,bicycle_id,device_token_hash) values($1,$2,$3)",
      [deviceId, bike.id, pending.token_hash],
    );
    await q(
      "update pairing_labels set used_at=now(),claim_hash=null,token_hash=null where device_id=$1",
      [deviceId],
    );
    return Response.json({ id: bike.id }, { headers });
  });
}
