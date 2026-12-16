import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { LiveMap } from "../console";
export const Route = createFileRoute("/app/map")({
  head: head("Live Map", "Locate your bike and check GPS freshness."),
  component: LiveMap,
});
