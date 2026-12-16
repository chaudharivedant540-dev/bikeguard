import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { Events } from "../console";
export const Route = createFileRoute("/app/events")({
  head: head("Security Events", "Review and acknowledge tracker alerts."),
  component: Events,
});
