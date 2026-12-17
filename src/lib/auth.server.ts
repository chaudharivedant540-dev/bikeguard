import { secret, tx, hash, owner, listen } from "./db.server";
import { provision, rider } from "./pair.server";
import { consoleAPI } from "./console.server";
import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import nodemailer from "nodemailer";
const env = process.env;
const error = (message: string, status = 400) =>
  Response.json({ error: message }, { status });
const derive = async (password: string, salt: string) =>
  (await promisify(scrypt)(password, salt, 64)) as Buffer;
const attempts = new Map<string, number[]>();
export async function handler(r: Request) {
  const url = new URL(r.url),
    route = url.pathname.split("/").pop() || "",
    origin = env.APP_ORIGIN || env.RENDER_EXTERNAL_URL || url.origin;
  const ownerOnly = !!env.BG_OWNER_KEY;
  const cookie = (key: string) =>
    r.headers
      .get("cookie")
      ?.split("; ")
      .find((x) => x.startsWith(key + "="))
      ?.split("=")[1] || "";
  const session = cookie("bg");
  const set = (key: string, value: string, age: number) =>
    key +
    "=" +
    value +
    "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" +
    age +
    (origin.startsWith("https:") ? "; Secure" : "");
  const redirect = (target: string, c?: string) =>
    new Response(null, {
      status: 302,
      headers: { Location: target, ...(c ? { "Set-Cookie": c } : {}) },
    });
  async function login(id: string, google = false) {
    const key = secret();
    await tx((q) =>
      q("insert into sessions(hash,owner_id) values($1,$2)", [hash(key), id]),
    );
    const c = set("bg", key, 1209600);
    return google
      ? redirect("/auth", c)
      : Response.json({ ok: true }, { headers: { "Set-Cookie": c } });
  }
  try {
    if (r.method === "GET") {
      if (route === "health") {
        await tx((q) => q("select 1 from accounts limit 1"));
        return Response.json(
          { ok: true },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
      if (route === "session")
        return Response.json(
          {
            active: !!session && !!(await tx((q) => owner(q, session))),
            ownerOnly,
            google: !ownerOnly && !!(env.GOOGLE_ID && env.GOOGLE_SECRET),
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      if (route === "stream") {
        const uid = await tx((q) => owner(q, session));
        if (!uid) return error("Unauthorized", 401);
        let stop: () => void;
        return new Response(
          new ReadableStream({
            async start(c) {
              let ended = false;
              const write = (s: string) => {
                if (!ended) c.enqueue(new TextEncoder().encode(s + "\n\n"));
              };
              const unsubscribe = await listen(uid, () =>
                write("data: changed"),
              );
              const timer = setInterval(async () => {
                if (!(await tx((q) => owner(q, session))) && !ended) {
                  write("data: expired");
                  stop();
                  c.close();
                } else write(": ping");
              }, 20000);
              stop = () => {
                if (!ended) {
                  ended = true;
                  clearInterval(timer);
                  unsubscribe();
                }
              };
              if (r.signal.aborted) {
                stop();
                return;
              }
              r.signal.addEventListener("abort", stop);
              write("data: ready");
            },
            cancel() {
              stop?.();
            },
          }),
          {
            headers: {
              "Content-Type": "text/event-stream",
              "Cache-Control": "no-store",
              "X-Accel-Buffering": "no",
            },
          },
        );
      }
      if (route === "verify") {
        const [u] = await tx((q) =>
          q(
            "update accounts set verified=true,verification=null where verification=$1 and expires>now() returning id",
            [hash(url.searchParams.get("code") || "")],
          ),
        );
        return redirect("/auth?verified=" + (u ? "yes" : "no"));
      }
      if (route === "google" && !ownerOnly && env.GOOGLE_ID) {
        const state = secret();
        return redirect(
          "https://accounts.google.com/o/oauth2/v2/auth?" +
            new URLSearchParams({
              client_id: env.GOOGLE_ID,
              redirect_uri: origin + "/auth",
              response_type: "code",
              scope: "openid email",
              state,
            }),
          set("oauth", state, 600),
        );
      }
      return error("Unavailable", 404);
    }
    if (
      r.headers.get("content-type") !== "application/json" ||
      (r.headers.get("origin") &&
        r.headers.get("origin") !== origin &&
        r.headers.get("sec-fetch-site") !== "same-origin")
    )
      return error("Invalid origin", 403);
    if (route === "console") return await consoleAPI(r, session);
    if (route === "logout") {
      await tx((q) => q("delete from sessions where hash=$1", [hash(session)]));
      return Response.json(
        { ok: true },
        { headers: { "Set-Cookie": set("bg", "", 0) } },
      );
    }
    const p = await r.json();
    if (route === "provision") return await provision(session, p);
    if (["claim", "rider-claim", "rider-login"].includes(route))
      return await rider(route, session, p, (key) => set("bg", key, 1209600));
    if (ownerOnly) {
      if (
        route !== "login" ||
        env.BG_OWNER_KEY!.length < 24 ||
        typeof p.password !== "string" ||
        p.password.length > 256 ||
        !timingSafeEqual(
          Buffer.from(hash(p.password)),
          Buffer.from(hash(env.BG_OWNER_KEY!)),
        )
      )
        return error("Invalid owner key", 403);
      const [account] = await tx((q) =>
        q(
          "insert into accounts(email,verified) values('render-owner',true) on conflict(email) do update set verified=true returning id",
        ),
      );
      return login(account.id);
    }
    if (
      route === "oauth" &&
      env.GOOGLE_ID &&
      env.GOOGLE_SECRET &&
      p.state &&
      cookie("oauth") === p.state
    ) {
      const token = await (
        await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          body: new URLSearchParams({
            client_id: env.GOOGLE_ID,
            client_secret: env.GOOGLE_SECRET,
            redirect_uri: origin + "/auth",
            grant_type: "authorization_code",
            code: p.code,
          }),
        })
      ).json();
      const profile = await (
        await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
          headers: { Authorization: "Bearer " + token.access_token },
        })
      ).json();
      if (!profile.email_verified) return error("Google authentication failed");
      const [u] = await tx((q) =>
        q(
          "insert into accounts(email,verified) values($1,true) on conflict(email) do update set password=case when accounts.verified then accounts.password end,verified=true,verification=null returning id",
          [profile.email.toLowerCase()],
        ),
      );
      return login(u.id);
    }
    const email = z.email().max(254).parse(p.email).toLowerCase(),
      password = z.string().min(6).max(256).parse(p.password);
    const times = (attempts.get(email) || []).filter(
      (t) => Date.now() - t < 60000,
    );
    if (times.length >= 8)
      return error("Please wait a minute before trying again.", 429);
    attempts.set(email, [...times, Date.now()]);
    if (route === "signup") {
      const local =
        env.BG_DEV_MAIL === "1" &&
        ["localhost", "127.0.0.1"].includes(url.hostname);
      if (!local && (!env.SMTP_URL || !env.APP_ORIGIN || !env.MAIL_FROM))
        return error("Email delivery is not configured on this server.");
      const code = secret(),
        salt = secret(),
        encoded = salt + ":" + (await derive(password, salt)).toString("hex");
      const rows = await tx((q) =>
        q(
          "insert into accounts(email,password,verification,expires) values($1,$2,$3,now()+interval '1 day') on conflict(email) do update set password=$2,verification=$3,expires=now()+interval '1 day' where not accounts.verified returning id",
          [email, encoded, hash(code)],
        ),
      );
      const link = origin + "/api/verify?code=" + code;
      if (rows.length) {
        if (local) console.info("Local confirmation", link);
        else
          await nodemailer.createTransport(env.SMTP_URL!).sendMail({
            from: env.MAIL_FROM,
            to: email,
            subject: "Confirm your BikeGuard account",
            text: "Confirm your email within 24 hours at " + link,
          });
      }
      return Response.json({ ok: true });
    }
    if (route === "login") {
      const [u] = await tx((q) =>
        q("select * from accounts where email=$1", [email]),
      );
      const [salt, key] = (u?.password || "missing:").split(":");
      const test = await derive(password, salt);
      if (!key || !timingSafeEqual(test, Buffer.from(key, "hex")))
        return error("Invalid email or password");
      if (!u.verified) return error("Confirm your email first");
      return login(u.id);
    }
    return error("Invalid request");
  } catch (e: any) {
    return error(
      e.code === "23505"
        ? "Hardware ID or bicycle already registered."
        : "Could not complete request. Check your input and server configuration.",
    );
  }
}
