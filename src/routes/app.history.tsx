import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { History } from "../console";
export const Route = createFileRoute("/app/history")({
  head: head("Location History", "Explore previous GPS fixes and routes."),
  component: History,
});
