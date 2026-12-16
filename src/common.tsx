import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
export const head = (name: string, description: string) => () => {
  const title = name
    ? name + " — BikeGuard"
    : "BikeGuard — Know where your bike is, always";
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
};
export const Brand = () => (
  <Link to="/" className="brand">
    <ShieldCheck size={31} />
    BIKEGUARD
  </Link>
);
export async function request(path: string, data?: unknown) {
  const r = await fetch(
    "/api/" + path,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : { cache: "no-store" },
  );
  if (r.status === 401) location.replace("/auth");
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Request failed");
  return result;
}
