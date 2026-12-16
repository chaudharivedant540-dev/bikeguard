import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { Settings } from "../console";
export const Route = createFileRoute("/app/settings")({
  head: head("Settings", "Manage bicycles and provision ESP32 trackers."),
  component: Settings,
});
