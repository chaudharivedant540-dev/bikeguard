import Factory from "./Factory";
import {
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { ClientOnly, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import * as Dialog from "@radix-ui/react-dialog";
import {
  LayoutGrid,
  Map,
  ShieldAlert,
  Cpu,
  History as HistoryIcon,
  Settings as Gear,
  LogOut,
  Satellite,
  BatteryMedium,
  Activity,
  ShieldCheck,
  Radio,
  Bike,
  Plus,
  X,
  Copy,
} from "lucide-react";
import { Brand, request } from "./common";
import {
  armState,
  online,
  valid,
  relative,
  locationState,
  lowBattery,
} from "./lib/bikeguard";
import { issueDeviceToken, revokeDeviceToken } from "./lib/action";
import type { Fix } from "./Map";
const BikeMap = lazy(() => import("./Map"));
type BikeRow = {
  name: string;
  id: string;
  description: string;
  frame_number: string;
};
type Tracker = {
  id: string;
  last_seen: string;
  armed: boolean;
  desired_armed: boolean;
  firmware_version: string;
  battery_percent: number | null;
  battery_voltage: number | null;
  created_at: string;
  revoked_at: string;
};
type Alert = {
  id: string;
  severity: string;
  description: string;
  event_type: string;
  created_at: string;
  acknowledged: boolean;
  latitude: number | null;
  longitude: number | null;
};
type State = {
  factory: boolean;
  customer: boolean;
  bikes: BikeRow[];
  bike?: BikeRow;
  device?: Tracker;
  fix?: Fix;
  gps: Fix[];
  events: Alert[];
  readings: Record<string, number | null>[];
  pending: boolean;
};
type Context = State & {
  now: number;
  refresh: () => void;
  run: (
    action: string,
    params?: object,
    message?: string,
  ) => Promise<{ id?: string; token?: string } | undefined>;
};
const ctx = createContext<Context>(null!);
const useBike = () => useContext(ctx);
const nav = [
  ["/app", "Overview", LayoutGrid],
  ["/app/map", "Live Map", Map],
  ["/app/events", "Security Events", ShieldAlert],
  ["/app/device", "Device Status", Cpu],
  ["/app/history", "Location History", HistoryIcon],
  ["/app/settings", "Settings", Gear],
] as const;
const stamp = (t?: string) => (t ? new Date(t).toLocaleString() : "never");
const logout = async () => {
  await request("logout", {});
  location.replace("/auth");
};
export function BikeProvider({ children }: { children: ReactNode }) {
  const [id, select] = useState(() => localStorage.getItem("bg.bike") || ""),
    [now, tick] = useState(Date.now);
  const client = useQueryClient();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["bike"] });
    tick(Date.now());
  };
  const { data, error } = useQuery<State>({
    queryKey: ["bike", id],
    queryFn: () => request("console", { action: "state", id }),
    refetchInterval: 60000,
  });
  function choose(key: string) {
    localStorage.setItem("bg.bike", key);
    select(key);
  }
  useEffect(() => {
    if (data?.bike && id !== data.bike.id) choose(data.bike.id);
  }, [data?.bike?.id]);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 15000);
    const source = new EventSource("/api/stream");
    source.onmessage = (e) => {
      if (e.data === "expired") location.replace("/auth");
      else refresh();
    };
    return () => {
      clearInterval(timer);
      source.close();
    };
  }, []);
  const run: Context["run"] = async (action, params = {}, message) => {
    try {
      const result = await request("console", { action, id, ...params });
      if (result.id) choose(result.id);
      refresh();
      if (message) toast.success(message);
      return result;
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  if (error) throw error;
  if (!data) return <div className="center">Connecting…</div>;
  return (
    <ctx.Provider value={{ ...data, now, refresh, run }}>
      <div className="shell">
        <aside>
          <Brand />
          <div className="selector">
            <select
              aria-label="Bicycle"
              value={data.bike?.id || ""}
              onChange={(e) => choose(e.target.value)}
            >
              {!data.bike && <option>No bicycles</option>}
              {data.bikes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <small>
              <i
                className={online(data.device?.last_seen, now) ? "" : "offline"}
              />
              {data.device?.id || "No tracker"}
            </small>
          </div>
          <nav>
            {nav.map(([to, name, I]) => (
              <Link key={to} to={to} activeOptions={{ exact: true }}>
                <I size={18} />
                {name}
              </Link>
            ))}
          </nav>
          <button className="signout" onClick={logout}>
            <LogOut size={16} />
            Sign out
          </button>
        </aside>
        <main className="workspace" key={data.bike?.id}>
          {children}
        </main>
      </div>
    </ctx.Provider>
  );
}
const Panel = ({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) => (
  <article>
    <div className="row">
      <h3>{title}</h3>
      {action}
    </div>
    {children}
  </article>
);
const PageTitle = ({ name, sub }: { name: string; sub?: string }) => (
  <div className="title">
    <h1>{name}</h1>
    {sub && <p>{sub}</p>}
  </div>
);
const NoBike = () => (
  <article className="empty">
    <Bike size={46} />
    <h2>Connect your bicycle</h2>
    <p>Scan the QR on your tracker’s pairing card to get started.</p>
    <Link className="btn primary" to="/pair">
      Add device
    </Link>
    <Link className="btn" to="/app/settings">
      Go to Settings
    </Link>
  </article>
);
function ArmControls() {
  const { device: d, pending, run, now } = useBike();
  if (!d) return <Link to="/app/settings">Register a tracker</Link>;
  const send = (on: boolean) =>
    run(
      on ? "ARM" : "DISARM",
      { id: d.id },
      online(d.last_seen, now)
        ? (on ? "Arm" : "Disarm") + " command sent"
        : "Request queued — device will apply it on next sync",
    );
  return (
    <>
      <div className="actions">
        <button
          className="primary"
          disabled={d.desired_armed}
          onClick={() => send(true)}
        >
          Arm
        </button>
        <button disabled={!d.desired_armed} onClick={() => send(false)}>
          Disarm
        </button>
      </div>
      <p>
        {pending || d.armed !== d.desired_armed
          ? (d.desired_armed ? "Arm" : "Disarm") +
            " request waiting for the device to sync"
          : d.last_seen
            ? "Device reports " + armState(d.armed, d.desired_armed)
            : "Waiting for first sync"}
      </p>
    </>
  );
}
function Location({ full = false, history = false, path = false }) {
  const { fix: f, gps, now, device } = useBike();
  const points = history ? gps.filter(valid) : f ? [f] : [];
  return (
    <div className={"mapframe " + (full ? "large" : "")}>
      {points.length ? (
        <ClientOnly fallback="Loading map…">
          <Suspense fallback="Loading map…">
            <BikeMap {...{ points, path, fit: history }} />
          </Suspense>
        </ClientOnly>
      ) : (
        <div className="empty">
          <Satellite size={36} />
          <strong>No GPS fix</strong>Waiting for the device to report a valid
          fix.
        </div>
      )}
      {!history && f && (
        <div className="overlay">
          <b
            className={
              locationState(f, now) === "Live location" ? "good" : "warn"
            }
          >
            {locationState(f, now)}
          </b>
          <code>
            {f.latitude.toFixed(6)}, {f.longitude.toFixed(6)}
          </code>
          {full && (
            <>
              <small>
                {f.satellites ?? "—"} sats · HDOP {f.hdop ?? "—"} ·{" "}
                {f.speed_kmh ?? "—"} km/h
              </small>
              <small>
                Fix {relative(f.recorded_at, now)} · Last seen{" "}
                {relative(device?.last_seen, now)}
              </small>
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  "https://www.google.com/maps/dir/?api=1&destination=" +
                  f.latitude +
                  "," +
                  f.longitude
                }
              >
                Directions ↗
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}
export function LiveMap() {
  const { bike, device, run, now } = useBike();
  return !bike ? (
    <NoBike />
  ) : (
    <>
      <div className="row">
        <PageTitle
          name="Live Map"
          sub={"Last seen " + relative(device?.last_seen, now)}
        />
        {device && (
          <button
            onClick={() =>
              run(
                "LOCATE_NOW",
                { id: device.id },
                "Location requested on next sync",
              )
            }
          >
            Request fix
          </button>
        )}
      </div>
      <Location full />
    </>
  );
}
function Sparkline({ values }: { values: number[] }) {
  const min = Math.min(...values),
    span = Math.max(...values) - min || 1;
  return values.length ? (
    <svg viewBox="0 0 240 36" preserveAspectRatio="none">
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        points={values
          .map((v, i) =>
            [
              (i * 240) / Math.max(values.length - 1, 1),
              33 - (v - min) * 30,
            ].join(","),
          )
          .join(" ")}
      />
    </svg>
  ) : (
    <small>Waiting for readings</small>
  );
}
function StatCard({
  name,
  value,
  sub,
  icon: I,
  tone,
}: {
  name: string;
  value: string;
  sub: string;
  icon: typeof Radio;
  tone: string;
}) {
  return (
    <article className="stat">
      <h3>
        <I size={17} />
        {name}
      </h3>
      <b className={tone}>{value}</b>
      <small>{sub}</small>
    </article>
  );
}
export function Overview() {
  const { bike, device: d, fix, events, readings, pending, now } = useBike();
  if (!bike) return <NoBike />;
  const on = online(d?.last_seen, now),
    seen = relative(d?.last_seen, now),
    gps = locationState(fix, now),
    recent = events.filter((e) => now - Date.parse(e.created_at) < 86400000);
  return (
    <>
      <PageTitle name={bike.name} sub={"Last sync " + seen} />
      <div className="stats">
        <StatCard
          name="Armed"
          icon={ShieldCheck}
          value={!d?.last_seen ? "—" : d.armed ? "ARMED" : "OFF"}
          tone={d?.armed ? "good" : ""}
          sub={
            pending
              ? "Change pending"
              : d?.last_seen
                ? "Device reported"
                : "No report"
          }
        />
        <StatCard
          name="Connection"
          icon={Radio}
          value={on ? "ONLINE" : "OFFLINE"}
          tone={on ? "good" : ""}
          sub={seen}
        />
        <StatCard
          name="GPS"
          icon={Satellite}
          value={!fix ? "NO FIX" : gps === "Live location" ? "LIVE" : "STALE"}
          tone={!fix ? "" : gps === "Live location" ? "good" : "warn"}
          sub={(fix?.satellites ?? "—") + " satellites"}
        />
        <StatCard
          name="Battery"
          icon={BatteryMedium}
          value={d?.battery_percent == null ? "—" : d.battery_percent + "%"}
          sub={
            d?.battery_voltage == null
              ? "No report"
              : d.battery_voltage.toFixed(2) + " V"
          }
          tone={
            d?.battery_voltage != null && lowBattery(d.battery_voltage)
              ? "critical"
              : ""
          }
        />
        <StatCard
          name="Movement"
          icon={Activity}
          value={String(
            recent.filter((x) => /MOTION|FALL/.test(x.event_type)).length,
          )}
          sub="Last 24 hours"
          tone=""
        />
        <StatCard
          name="Tamper"
          icon={ShieldAlert}
          value={String(
            recent.filter((x) => x.event_type === "TAMPER_TRIGGERED").length,
          )}
          sub="Last 24 hours"
          tone="critical"
        />
      </div>
      <div className="cols">
        <Panel title="Location" action={<Link to="/app/map">Full map ↗</Link>}>
          <Location />
        </Panel>
        <div className="stack">
          <Panel title="Arm control">
            <ArmControls />
          </Panel>
          <Panel title="Motion · m/s²">
            {["x", "y", "z"].map((axis) => {
              const values = readings
                .map((r) => r["accel_" + axis])
                .filter((v): v is number => v != null)
                .reverse();
              return (
                <div className="spark" key={axis}>
                  {axis.toUpperCase()}
                  <Sparkline values={values} />
                  {values.at(-1)?.toFixed(2)}
                </div>
              );
            })}
          </Panel>
        </div>
      </div>
      <Panel
        title="Recent alerts"
        action={<Link to="/app/events">All events ↗</Link>}
      >
        <Alerts items={events.slice(0, 5)} />
      </Panel>
    </>
  );
}
function Alerts({ items }: { items: Alert[] }) {
  const { run } = useBike();
  return items.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {["Severity", "Type", "Details", "When", "Location", "Action"].map(
              (x) => (
                <th key={x}>{x}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {items.map((e) => (
            <tr className={e.acknowledged ? "" : "unread"} key={e.id}>
              <td>
                <span className={"severity " + e.severity}>{e.severity}</span>
              </td>
              <td>{e.event_type}</td>
              <td>{e.description}</td>
              <td>{stamp(e.created_at)}</td>
              <td>
                {e.latitude != null && e.longitude != null ? (
                  <a
                    href={
                      "https://www.openstreetmap.org/?mlat=" +
                      e.latitude +
                      "&mlon=" +
                      e.longitude
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {e.latitude}, {e.longitude} ↗
                  </a>
                ) : (
                  "—"
                )}
              </td>
              <td>
                {e.acknowledged ? (
                  "Acknowledged"
                ) : (
                  <button onClick={() => run("ack", { id: e.id })}>Ack</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>No alerts. All quiet.</p>
  );
}
export function Events() {
  const { bike, events } = useBike(),
    [filter, set] = useState("all"),
    [page, go] = useState(0);
  const items = events.filter((e) => filter === "all" || filter === e.severity),
    pages = Math.max(1, Math.ceil(items.length / 15));
  return !bike ? (
    <NoBike />
  ) : (
    <>
      <PageTitle name="Security Events" sub={items.length + " events"} />
      <Panel
        title="Alerts"
        action={
          <select
            aria-label="Severity"
            value={filter}
            onChange={(e) => {
              set(e.target.value);
              go(0);
            }}
          >
            {["all", "critical", "high", "medium", "low"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        }
      >
        <Alerts items={items.slice(page * 15, page * 15 + 15)} />
        <div className="row pagination">
          <button disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </button>
          {page + 1} / {pages}
          <button disabled={page + 1 >= pages} onClick={() => go(page + 1)}>
            Next
          </button>
        </div>
      </Panel>
    </>
  );
}
export function History() {
  const { gps, bike } = useBike(),
    [path, toggle] = useState(true);
  return !bike ? (
    <NoBike />
  ) : (
    <>
      <PageTitle
        name="Location History"
        sub={gps.filter(valid).length + " valid fixes"}
      />
      <Panel
        title="Route"
        action={
          <label>
            Draw path{" "}
            <input
              type="checkbox"
              role="switch"
              checked={path}
              onChange={() => toggle(!path)}
            />
          </label>
        }
      >
        <Location history path={path} />
      </Panel>
      <Panel title="Breadcrumbs">
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Time",
                  "Lat",
                  "Lng",
                  "Alt (m)",
                  "Speed (km/h)",
                  "Sats",
                  "HDOP",
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {gps.map((x, i) => (
                <tr key={i}>
                  <td>{stamp(x.recorded_at)}</td>
                  {valid(x) ? (
                    [
                      x.latitude,
                      x.longitude,
                      x.altitude,
                      x.speed_kmh,
                      x.satellites,
                      x.hdop,
                    ].map((v, j) => <td key={j}>{v ?? "—"}</td>)
                  ) : (
                    <td colSpan={6}>No GPS fix</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!gps.length && <p>No GPS records yet.</p>}
        </div>
      </Panel>
    </>
  );
}
export function Device() {
  const { device: d, now } = useBike();
  return !d ? (
    <NoBike />
  ) : (
    <>
      <PageTitle name="Device Status" />
      <div className="cols">
        <Panel title="Tracker">
          <dl>
            {Object.entries({
              "Hardware ID": d.id,
              Firmware: d.firmware_version || "—",
              Connection: online(d.last_seen, now) ? "Online" : "Offline",
              "Last sync":
                stamp(d.last_seen) + " · " + relative(d.last_seen, now),
              "Reported armed": d.last_seen ? String(d.armed) : "—",
              "Requested armed": String(d.desired_armed),
              Token: d.revoked_at ? "Revoked" : "Active",
              Registered: stamp(d.created_at),
            }).map(([k, v]) => (
              <div className="row" key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Panel>
        <div className="stack">
          <Panel title="Battery">
            <h2
              className={
                d.battery_voltage != null && lowBattery(d.battery_voltage)
                  ? "critical"
                  : ""
              }
            >
              {d.battery_voltage == null
                ? "No report"
                : d.battery_voltage.toFixed(2) +
                  " V · " +
                  d.battery_percent +
                  "%"}
            </h2>
            <div className="battery">
              <div style={{ width: (d.battery_percent || 0) + "%" }} />
              <i />
            </div>
            <small className="row">
              3.3V <span className="warn">Low 3.4V</span> 4.2V
            </small>
          </Panel>
          <Panel title="Arm control">
            <ArmControls />
          </Panel>
        </div>
      </div>
    </>
  );
}
function Modal({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  return (
    <Dialog.Root open onOpenChange={close}>
      <Dialog.Portal>
        <Dialog.Overlay className="shade" />
        <Dialog.Content className="dialog" aria-describedby={undefined}>
          <div className="row">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close">
              <X size={16} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function CopyButton({ value }: { value: string }) {
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          toast.success("Copied");
        } catch {
          toast.error("Select the text and copy it manually");
        }
      }}
    >
      <Copy size={16} />
      Copy
    </button>
  );
}
export function Settings() {
  const { bike: b, device: d, run, refresh, factory, customer } = useBike(),
    [modal, show] = useState(""),
    [token, reveal] = useState("");
  const close = () => {
    show("");
    reveal("");
  };
  const snippet = [
    "#pragma once",
    '#define WIFI_SSID "your-wifi"',
    '#define WIFI_PASSWORD "your-password"',
    '#define DEVICE_ID "' + (d?.id || "esp32-bike-01") + '"',
    '#define DEVICE_TOKEN "bgd_..."',
    '#define SYNC_URL "' + location.origin + '/api/public/device/sync"',
  ].join("\n");
  async function change(revoke: boolean) {
    if (
      !d ||
      !confirm(
        (revoke ? "Revoke" : "Replace") +
          " the current token? The tracker will stop syncing with the old token.",
      )
    )
      return;
    try {
      const result = await (revoke ? revokeDeviceToken : issueDeviceToken)({
        data: { deviceId: d.id },
      });
      if (result.token) reveal(result.token);
      refresh();
    } catch {
      toast.error("Unable to update token");
    }
  }
  return (
    <>
      <div className="row">
        <PageTitle name="Settings" />
        <button onClick={logout}>Sign out</button>
      </div>
      <Panel
        title="Pair a tracker"
        action={
          <Link className="btn primary" to="/pair">
            Add device
          </Link>
        }
      >
        <p>Use the pairing QR on the card supplied with your bike tracker.</p>
        {factory && <Factory />}
      </Panel>
      <Panel
        title="Bicycles"
        action={
          !customer && (
            <button onClick={() => show("Add bicycle")}>
              <Plus size={16} />
              Add bicycle
            </button>
          )
        }
      >
        {b ? (
          <>
            <h2>{b.name}</h2>
            <p>
              {b.description} {b.frame_number}
            </p>
            <div className="actions">
              <button onClick={() => show("Rename bicycle")}>Rename</button>
              <button
                className="critical"
                onClick={() => {
                  if (
                    confirm(
                      "Delete this bicycle and its device, telemetry, events and commands permanently? A used pairing card cannot be reused. A paired tracker would need factory reprovisioning.",
                    )
                  )
                    run("delete");
                }}
              >
                Delete
              </button>
            </div>
          </>
        ) : (
          <p>No bicycle paired yet.</p>
        )}
      </Panel>
      {b && (
        <Panel title="Device">
          {d ? (
            <>
              <code>
                {d.id} · {d.revoked_at ? "Revoked" : "Active"}
              </code>
              {d.id.startsWith("BG2-") ? (
                <>
                  <p>
                    To change Wi-Fi, hold the button for six seconds while
                    powering on. Scan QR 2 to join BikeGuard-{d.id.slice(-6)}{" "}
                    and open http://192.168.4.1. Your pairing stays active.
                  </p>
                  <p>
                    {d.last_seen
                      ? "Last report " + stamp(d.last_seen)
                      : "Waiting for first sync"}
                  </p>
                </>
              ) : (
                <div className="actions">
                  <button onClick={() => change(false)}>
                    {d.revoked_at ? "Generate token" : "Rotate token"}
                  </button>
                  <button
                    disabled={!!d.revoked_at}
                    onClick={() => change(true)}
                  >
                    Revoke token
                  </button>
                </div>
              )}
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const result = await run(
                  "register",
                  Object.fromEntries(new FormData(e.currentTarget)),
                );
                if (result?.token) reveal(result.token);
              }}
            >
              <label>
                Hardware ID
                <input
                  name="deviceId"
                  required
                  pattern="[a-zA-Z0-9_\-]{3,64}"
                  placeholder="esp32-bike-01"
                />
              </label>
              <button>Register device</button>
            </form>
          )}
        </Panel>
      )}
      {!customer && !d?.id.startsWith("BG2-") && (
        <Panel title="Legacy ESP32 firmware">
          <p>
            Install Adafruit MPU6050, Adafruit Unified Sensor, TinyGPSPlus and
            ArduinoJson v7. Select ESP32 Dev Module in Arduino IDE.
          </p>
          <p>
            MPU6050 SDA/SCL → 21/22 · SW-420 DO → 27 · NEO-M8N TX/RX → 16/17 at
            9600 baud · Arm button → 14 · NC tamper → 26 · LED → 2 · Battery
            divider (2 × 100 kΩ) → 34.
          </p>
          <div className="row">
            <code>secrets.h</code>
            <CopyButton value={snippet} />
          </div>
          <pre>{snippet}</pre>
          <p>
            Fill in Wi-Fi and the one-time token. Use an HTTPS address reachable
            from your ESP32.
          </p>
        </Panel>
      )}
      {modal && (
        <Modal title={modal} close={close}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await run(
                  modal.startsWith("Add") ? "add" : "rename",
                  Object.fromEntries(new FormData(e.currentTarget)),
                )
              )
                close();
            }}
          >
            <label>
              Name
              <input
                required
                name="name"
                maxLength={100}
                defaultValue={modal.startsWith("Add") ? "" : b?.name}
              />
            </label>
            {modal.startsWith("Add") && (
              <>
                <label>
                  Description
                  <input name="description" />
                </label>
                <label>
                  Frame number
                  <input name="frame" />
                </label>
              </>
            )}
            <button className="primary">Save</button>
          </form>
        </Modal>
      )}
      {token && (
        <Modal title="Save your device token" close={close}>
          <p>
            Only the hash is stored. Copy this token now. It will never be shown
            again.
          </p>
          <code>{token}</code>
          <CopyButton value={token} />
        </Modal>
      )}
    </>
  );
}
