import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { QrCode, Wifi, CheckCircle, Camera } from "lucide-react";
import { Brand, head, request } from "../common";
export const Route = createFileRoute("/pair")({
  ssr: false,
  component: Pair,
  head: head("Add device", "Pair a BikeGuard tracker and connect it to Wi-Fi."),
});
function Scan({ onCode }: { onCode: (s: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    let closed = false,
      stream: MediaStream | undefined,
      timer: number;
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const jsQR = (await import("jsqr")).default;
        const canvas = document.createElement("canvas"),
          ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        function frame() {
          if (closed) return;
          const w = (canvas.width = Math.min(v.videoWidth, 800)),
            h = (canvas.height = Math.round(
              (w * v.videoHeight) / v.videoWidth,
            ));
          if (w && h) {
            ctx.drawImage(v, 0, 0, w, h);
            const qr = jsQR(ctx.getImageData(0, 0, w, h).data, w, h);
            if (qr) {
              onCode(qr.data);
              return;
            }
          }
          timer = window.setTimeout(frame, 220);
        }
        frame();
      } catch {
        stream?.getTracks().forEach((t) => t.stop());
        fail(
          "Camera unavailable. Open the first QR with your phone camera or paste its link.",
        );
      }
    }
    void start();
    return () => {
      closed = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <>{error ? <p>{error}</p> : <video muted playsInline ref={video} />}</>
  );
}
function Pair() {
  const [ready, setReady] = useState(false),
    [active, setActive] = useState(false),
    [scan, scanning] = useState(false),
    [label, setLabel] = useState(""),
    [err, fail] = useState(""),
    [busy, wait] = useState(false),
    [existing, signin] = useState(false),
    [done, paired] = useState(false),
    [online, connected] = useState(false);
  const [deviceId, code] = label.split(".");
  function read(text: string) {
    scanning(false);
    const raw = text.trim().split("#").at(-1) || "";
    if (!/^BG2-[a-f0-9]{16}\.[a-f0-9]{32}$/.test(raw)) {
      fail("Scan the first BikeGuard QR marked “Pair this bike”.");
      return;
    }
    fail("");
    setLabel(raw);
  }
  useEffect(() => {
    if (location.hash) {
      read(location.hash);
      history.replaceState(null, "", "/pair");
    }
    request("session")
      .then((s) => {
        setActive(s.active);
        setReady(true);
      })
      .catch(() => fail("Connect to the internet and reload this page."));
  }, []);
  useEffect(() => {
    if (!done) return;
    const timer = setInterval(async () => {
      try {
        const data = await request("console", {
          action: "state",
          id: localStorage.getItem("bg.bike"),
        });
        if (data.device?.id === deviceId && data.device.last_seen) {
          connected(true);
          clearInterval(timer);
        }
      } catch {}
    }, 6000);
    return () => clearInterval(timer);
  }, [done]);
  return (
    <main className="patrol center">
      <article className="auth pairing">
        <Brand />
        {done ? (
          <>
            <CheckCircle />
            <h1>{online ? "Tracker online" : "Bike paired"}</h1>
            {online ? (
              <p>
                Your tracker has reported to BikeGuard. Take it outdoors for the
                first GPS fix.
              </p>
            ) : (
              <>
                <h2>
                  <Wifi size={21} /> Connect Wi-Fi
                </h2>
                <ol>
                  <li>
                    Scan QR 2 with your phone camera to join{" "}
                    <b>BikeGuard-{deviceId.slice(-6)}</b>. Stay connected even
                    if your phone says “No internet”.
                  </li>
                  <li>
                    Open{" "}
                    <a
                      href="http://192.168.4.1/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      http://192.168.4.1
                    </a>{" "}
                    while connected. Enter your 2.4 GHz Wi-Fi name and password
                    there.
                  </li>
                  <li>
                    After three flashes, reconnect your phone to the internet.
                    This page checks for the first sync.
                  </li>
                </ol>
              </>
            )}
            <a className="btn primary" href="/app">
              Open dashboard
            </a>
          </>
        ) : (
          <>
            <div className="eyebrow">
              <i />
              {label ? "Step 2 · Your bike" : "Step 1 · Pairing card"}
            </div>
            <h1>{label ? "Finish pairing" : "Add device"}</h1>
            {!ready ? (
              <p>Connecting…</p>
            ) : !label ? (
              <>
                <p>
                  Power on your BikeGuard tracker. Scan the first QR on its
                  private card while your phone has internet.
                </p>
                {scan ? (
                  <>
                    <Scan onCode={read} />
                    <button onClick={() => scanning(false)}>
                      Cancel camera
                    </button>
                  </>
                ) : (
                  <button
                    className="primary"
                    onClick={() => {
                      scanning(true);
                      fail("");
                    }}
                  >
                    <Camera size={18} />
                    Scan pairing QR
                  </button>
                )}
                <details>
                  <summary>Paste pairing link</summary>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      read(String(new FormData(e.currentTarget).get("link")));
                    }}
                  >
                    <input
                      required
                      aria-label="Pairing link"
                      name="link"
                      type="password"
                      autoComplete="off"
                    />
                    <button>Continue</button>
                  </form>
                </details>
                {active && <a href="/app">Back to dashboard</a>}
              </>
            ) : (
              <>
                <code>
                  <QrCode size={16} />
                  {deviceId}
                </code>
                {!active && (
                  <p>
                    {existing
                      ? "Sign in with your rider username."
                      : "Create your rider account. Save your username and password for future sign-ins."}
                  </p>
                )}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    wait(true);
                    fail("");
                    const fields = Object.fromEntries(
                      new FormData(e.currentTarget),
                    );
                    try {
                      if (!active && existing) {
                        await request("rider-login", {
                          username: fields.username,
                          password: fields.password,
                        });
                        setActive(true);
                      }
                      const result = await request(
                        active || existing ? "claim" : "rider-claim",
                        { ...fields, deviceId, code },
                      );
                      localStorage.setItem("bg.bike", result.id);
                      paired(true);
                    } catch (e) {
                      fail((e as Error).message);
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  {!active && (
                    <>
                      <label>
                        Username
                        <input
                          name="username"
                          pattern="[a-zA-Z0-9_\-]{3,32}"
                          placeholder="3–32 letters, digits, _ or -"
                          autoComplete="username"
                          required
                        />
                      </label>
                      <label>
                        Password
                        <input
                          name="password"
                          type="password"
                          minLength={10}
                          maxLength={128}
                          placeholder="At least 10 characters"
                          autoComplete={
                            existing ? "current-password" : "new-password"
                          }
                          required
                        />
                      </label>
                    </>
                  )}
                  <label>
                    Bicycle name
                    <input
                      name="name"
                      maxLength={100}
                      placeholder="My commuter"
                      required
                    />
                  </label>
                  <button disabled={busy} className="primary">
                    {busy
                      ? "Pairing…"
                      : active
                        ? "Pair with signed-in account"
                        : existing
                          ? "Sign in and pair"
                          : "Create account and pair"}
                  </button>
                </form>
                {!active && (
                  <button className="plain" onClick={() => signin(!existing)}>
                    {existing
                      ? "Create a rider account"
                      : "Already have a rider account? Sign in"}
                  </button>
                )}
                <button
                  onClick={() => {
                    setLabel("");
                    fail("");
                  }}
                >
                  Scan another card
                </button>
              </>
            )}
          </>
        )}
        {err && (
          <p className="critical" role="alert">
            {err}
          </p>
        )}
      </article>
    </main>
  );
}
