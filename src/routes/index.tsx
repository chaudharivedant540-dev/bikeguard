import { createFileRoute, Link } from "@tanstack/react-router";
import { Brand, head } from "../common";
import {
  ArrowRight,
  RadioTower,
  MapPinned,
  Activity,
  ShieldCheck,
  BatteryCharging,
} from "lucide-react";
export const Route = createFileRoute("/")({
  head: head(
    "",
    "Protect your bicycle with live GPS, motion alerts and remote arming.",
  ),
  component: Home,
});
function Home() {
  return (
    <div className="patrol">
      <div className="wrap">
        <header>
          <Brand />
          <Link to="/auth" className="btn">
            Sign in <ArrowRight size={16} />
          </Link>
        </header>
        <main className="hero">
          <div>
            <div className="eyebrow">
              <i /> Night patrol console
            </div>
            <h1>
              Your bike, watched
              <br />
              <em>every second</em>
              <br />
              you're not.
            </h1>
            <p>
              An ESP32 tracker under the saddle and a real-time console in your
              pocket. Get alerted the moment someone touches it.
            </p>
            <Link to="/app" className="btn primary">
              Open console <ArrowRight size={20} />
            </Link>
          </div>
          <Blueprint />
        </main>
        <div className="features">
          {(
            [
              [
                MapPinned,
                "Live GPS",
                "Track NEO-M8N fixes on OpenStreetMap with stale-fix warnings.",
              ],
              [
                Activity,
                "Motion & tamper",
                "MPU6050 and vibration sensors detect movement and filter repeat alerts.",
              ],
              [
                ShieldCheck,
                "Remote arming",
                "Arm from anywhere. Commands queue until the device syncs.",
              ],
              [
                BatteryCharging,
                "Telemetry",
                "Check battery voltage, firmware and sync timing at a glance.",
              ],
            ] as const
          ).map(([I, name, copy]) => (
            <article key={name}>
              <I size={27} />
              <h2>{name}</h2>
              <p>{copy}</p>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}
function Blueprint() {
  return (
    <svg
      className="blueprint"
      viewBox="0 0 640 510"
      role="img"
      aria-label="Bicycle tracker beneath the saddle"
    >
      <defs>
        <pattern id="grid" width="26" height="26" patternUnits="userSpaceOnUse">
          <path d="M26 0H0V26" stroke="currentColor" fill="none" opacity=".2" />
        </pattern>
        <filter id="glow" x="-100%" y="-100%" width="300%" height="300%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <g fill="none" stroke="currentColor">
        <circle cx="321" cy="254" r="227" fill="url(#grid)" opacity=".2" />
        {[100, 148, 203, 236].map((r) => (
          <circle
            key={r}
            cx="321"
            cy="254"
            r={r}
            opacity=".22"
            strokeDasharray={r === 203 ? "4 6" : ""}
          />
        ))}
        {Array.from({ length: 120 }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? "M321 22v4" : "M321 19v11"}
            opacity=".54"
            transform={"rotate(" + i * 3 + " 321 254)"}
          />
        ))}
        <path
          d="M3 313H635M320 5V505M36 427H610M223 110V435M488 145V435"
          strokeDasharray="5 6"
          opacity=".33"
        />
        {[143, 500].map((x) => (
          <g key={x} transform={"translate(" + x + " 312)"}>
            <circle r="115" fill="var(--background)" fillOpacity=".62" />
            <circle
              r="111"
              strokeWidth="6"
              opacity=".35"
              strokeDasharray="2 2"
            />
            <circle r="106" />
            <circle r="101" />
            {Array.from({ length: 32 }, (_, i) => (
              <path
                key={i}
                d="M-10 0L0 -101"
                transform={"rotate(" + i * 11.25 + ")"}
                opacity=".38"
              />
            ))}
            {[6, 14, 24, 28].map((r) => (
              <circle r={r} key={r} strokeDasharray={r === 24 ? "3 2" : ""} />
            ))}
          </g>
        ))}
        <g strokeLinejoin="round" strokeLinecap="round">
          {[
            "M143 312L249 193L440 165L457 210L291 328Z",
            "M291 328L222 131",
            "M440 167L431 137L470 125L489 130",
            "M457 210L480 282L500 312",
            "M288 328L456 204",
          ].map((d, i) => (
            <g key={d}>
              <path
                d={d}
                strokeWidth={[10, 12, 9, 13, 19][i]}
                stroke="var(--background)"
              />
              <path d={d} strokeWidth={[9, 10, 7, 11, 17][i]} opacity=".25" />
              <path d={d} strokeWidth="1.8" />
            </g>
          ))}
          <path
            d="M143 307L246 189L443 159L463 215L295 335L143 317Z M155 307L252 198L436 171L450 201L286 321Z M216 135L286 330M227 130L297 326M450 210L477 289L500 312L484 281L463 209M432 143L439 165M427 134L470 121L492 127V135L469 130L436 141"
            strokeWidth="1.6"
          />
          <path
            d="M188 119Q196 115 219 119L271 122Q281 130 260 131H211Q188 132 188 119ZM211 132L222 143L245 131M468 133Q450 137 463 175L475 218M490 133L482 142L501 161"
            fill="var(--card)"
            strokeWidth="2"
          />
          <path
            d="M145 298L293 300A28 28 0 1 1 289 356L141 326A14 14 0 0 1 145 298Z"
            strokeDasharray="3 2"
          />
          {[9, 21, 27].map((r) => (
            <circle key={r} cx="291" cy="328" r={r} strokeWidth="2" />
          ))}
          <path d="M264 287L318 369M307 369H330M252 287H276" strokeWidth="5" />
          <path
            d="M319 316L437 228M266 193L395 174M463 231L480 275"
            strokeWidth="3"
            stroke="white"
            opacity=".7"
          />
        </g>
        <path d="M229 150L296 83H397" strokeWidth="1.4" />
        {[16, 30, 44].map((r) => (
          <circle
            key={r}
            cx="229"
            cy="150"
            r={r}
            fill="currentColor"
            fillOpacity=".08"
            strokeOpacity=".65"
          />
        ))}
        <circle
          cx="229"
          cy="150"
          r="14"
          fill="currentColor"
          filter="url(#glow)"
        />
        <circle cx="229" cy="150" r="7" fill="white" strokeWidth="3" />
        <rect
          x="299"
          y="49"
          width="174"
          height="36"
          rx="6"
          fill="var(--background)"
        />
        <RadioTower x="312" y="57" size={19} />
        <text
          x="342"
          y="72"
          stroke="none"
          fill="currentColor"
          fontSize="14"
          letterSpacing="1.6"
        >
          GPS TRACKER
        </text>
        {[
          [54, 99],
          [589, 99],
          [54, 460],
          [589, 460],
        ].map(([x, y]) => (
          <path key={x + "-" + y} d={"M" + x + " " + y + "h12m-6 -6v12"} />
        ))}
      </g>
    </svg>
  );
}
