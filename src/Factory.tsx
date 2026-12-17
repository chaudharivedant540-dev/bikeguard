import { useState } from "react";
import { Printer, Usb } from "lucide-react";
import { request } from "./common";

type Port = {
  open: (options: { baudRate: number }) => Promise<void>;
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close: () => Promise<void>;
};
type Label = {
  id: string;
  link: string;
  wifi: string;
  ssid: string;
  pass: string;
};
async function readBoard() {
  const serial = (
    navigator as Navigator & { serial?: { requestPort: () => Promise<Port> } }
  ).serial;
  if (!serial)
    throw Error(
      "Use Chrome or Edge on a computer, or paste the LABEL response below.",
    );
  const port = await serial.requestPort();
  await port.open({ baudRate: 115200 });
  const reader = port.readable.getReader(),
    writer = port.writable.getWriter();
  const timer = setTimeout(() => void reader.cancel(), 22000);
  const ask = () =>
    writer.write(new TextEncoder().encode("LABEL\n")).catch(() => {});
  const poll = setInterval(ask, 1100);
  try {
    let buffer = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done)
        throw Error(
          "No label received. Start Wi-Fi setup and close Serial Monitor, then retry.",
        );
      buffer += new TextDecoder().decode(value);
      const line = buffer.match(/BG2:BG2-[a-f0-9:]+[\r\n]/);
      if (line) return line[0].trim();
      buffer = buffer.slice(-1024);
    }
  } finally {
    clearTimeout(timer);
    clearInterval(poll);
    reader.releaseLock();
    writer.releaseLock();
    await port.close().catch(() => {});
  }
}
async function sha256(s: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(s),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export default function Factory() {
  const [label, set] = useState<Label>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function produce(value?: string) {
    wait(true);
    fail("");
    set(undefined);
    try {
      const line = value?.trim() || (await readBoard());
      const parsed =
        /^BG2:(BG2-[0-9a-f]{16}):([0-9a-f]{32}):([0-9a-f]{64}):([0-9a-f]{16})$/.exec(
          line,
        );
      if (!parsed)
        throw Error("Use the entire BG2: line from the setup firmware.");
      const [, id, code, tokenHash, pass] = parsed,
        ssid = "BikeGuard-" + id.slice(-6);
      const qr = (await import("qrcode")).default;
      const options = {
        width: 420,
        margin: 4,
        errorCorrectionLevel: "M" as const,
      };
      const link = await qr.toDataURL(
        location.origin + "/pair#" + id + "." + code,
        options,
      );
      const wifi = await qr.toDataURL(
        "WIFI:T:WPA;S:" + ssid + ";P:" + pass + ";;",
        options,
      );
      await request("provision", {
        deviceId: id,
        tokenHash,
        codeHash: await sha256(code),
      });
      set({ id, link, wifi, ssid, pass });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <details className="factory">
      <summary>Factory setup · Prepare a new tracker</summary>
      <p>
        Flash the universal bikeguard_setup sketch once. Connect it by USB with
        Wi-Fi setup active. Close Arduino Serial Monitor before using Chrome or
        Edge.
      </p>
      <button onClick={() => produce()} disabled={busy}>
        <Usb size={18} />
        {busy ? "Reading tracker…" : "Read USB tracker"}
      </button>
      <details>
        <summary>Use Serial Monitor instead</summary>
        <p>
          At 115200 baud, select Newline, send LABEL and paste the single line
          beginning BG2: here. Keep it private.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const line = String(new FormData(f).get("line"));
            f.reset();
            void produce(line);
          }}
        >
          <input
            aria-label="Factory label"
            name="line"
            type="password"
            autoComplete="off"
            required
          />
          <button disabled={busy}>Create label</button>
        </form>
      </details>
      {error && (
        <p role="alert" className="critical">
          {error}
        </p>
      )}
      {label && (
        <>
          <div id="printlabel">
            <h2>BikeGuard</h2>
            <code>{label.id}</code>
            <div className="stickers">
              <div>
                <img src={label.link} alt="Claim tracker" />1 · Pair this bike
              </div>
              <div>
                <img src={label.wifi} alt="Join Wi-Fi setup" />2 · Join setup
                Wi-Fi
              </div>
            </div>
            <p>
              Scan 1 with your phone camera while online. Create your account
              and name the bike. Then scan 2 and stay connected even without
              internet.
            </p>
            <p>
              Setup network <b>{label.ssid}</b> · Password <b>{label.pass}</b>
            </p>
            <p>
              Open http://192.168.4.1 to select your 2.4 GHz network. Keep this
              card private.
            </p>
          </div>
          <button onClick={() => window.print()}>
            <Printer size={16} />
            Print pairing card
          </button>{" "}
          <button onClick={() => set(undefined)}>Hide card</button>
        </>
      )}
    </details>
  );
}
