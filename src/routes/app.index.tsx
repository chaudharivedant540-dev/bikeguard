import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { Overview } from "../console";
export const Route = createFileRoute("/app/")({
  head: head("Overview", "Monitor GPS, security and motion."),
  component: Overview,
});
