import { it, expect } from "vitest";
import { tx, hash, secret } from "./db.server";
import { provision, rider } from "./pair.server";

delete process.env.DATABASE_URL;
delete process.env.BG_MANAGED_PG;
process.env.BG_DATA = "memory://";
process.env.BG_OWNER_KEY = secret();

it("allows only one rider to redeem a factory label", async () => {
  const session = secret();
  await tx(async (q) => {
    const [u] = await q(
      "insert into accounts(email,verified) values('render-owner',true) returning id",
    );
    await q("insert into sessions(hash,owner_id) values($1,$2)", [
      hash(session),
      u.id,
    ]);
  });
  const deviceId = "BG2-0123456789abcdef",
    code = "a".repeat(32);
  const label = {
    deviceId,
    codeHash: hash(code),
    tokenHash: hash("bgd_" + secret()),
  };
  expect((await provision(session, label)).status).toBe(200);
  let key = "";
  const claim = (username: string, value = code) =>
    rider(
      "rider-claim",
      "",
      { deviceId, code: value, name: "City", username, password: secret() },
      (v) => {
        key = v;
        return "bg=" + v;
      },
    );
  expect((await claim("wrong", "b".repeat(32))).status).toBe(409);
  const results = await Promise.all([claim("first"), claim("second")]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(key).toBeTruthy();
  expect((await provision(key, label)).status).toBe(403);
  expect((await claim("third")).status).toBe(409);
}, 20000);
