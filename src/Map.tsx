import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import { LocateFixed } from "lucide-react";
export type Fix = {
  latitude: number;
  longitude: number;
  recorded_at: string;
  hdop: number | null;
  speed_kmh: number | null;
  satellites: number | null;
  altitude: number | null;
  is_valid: boolean;
};
export default function BikeMap({
  points,
  path = false,
  fit = false,
}: {
  points: Fix[];
  path?: boolean;
  fit?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    follow = useRef(true);
  const last = points[0];
  useEffect(() => {
    const m = (map.current = L.map(ref.current!, { zoomControl: false }));
    L.control.zoom({ position: "bottomright" }).addTo(m);
    const streets = L.tileLayer(
      "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    ).addTo(m);
    const satellite = L.tileLayer(
      "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      {
        maxZoom: 19,
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
      },
    );
    L.control.layers({ OpenStreetMap: streets, Satellite: satellite }).addTo(m);
    m.on("dragstart", () => {
      follow.current = false;
    });
    const observer = new ResizeObserver(() => m.invalidateSize());
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      m.remove();
    };
  }, []);
  useEffect(() => {
    const m = map.current!,
      group = L.layerGroup().addTo(m);
    const coords = points
      .map((x) => L.latLng(x.latitude, x.longitude))
      .reverse();
    if (fit && coords.length > 1)
      m.fitBounds(L.latLngBounds(coords), { padding: [35, 35], maxZoom: 18 });
    else if (follow.current) m.setView(coords.at(-1)!, m.getZoom() || 17);
    if (path) L.polyline(coords, { color: "#008f83", weight: 5 }).addTo(group);
    if (fit)
      coords.forEach((x) =>
        L.circleMarker(x, { radius: 3, color: "#005859" }).addTo(group),
      );
    L.marker(coords.at(-1)!, {
      icon: L.divIcon({ className: "gpsPin", iconSize: [22, 22] }),
    }).addTo(group);
    return () => {
      group.remove();
    };
  }, [points, path, fit]);
  return (
    <>
      <div ref={ref} className="map" />
      <button
        className="locate"
        onClick={() => {
          follow.current = true;
          map.current!.flyTo([last.latitude, last.longitude], 17);
        }}
      >
        <LocateFixed size={17} />
        Center
      </button>
    </>
  );
}
