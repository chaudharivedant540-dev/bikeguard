import { createFileRoute } from "@tanstack/react-router";
import { head } from "../common";
import { Device } from "../console";
export const Route = createFileRoute("/app/device")({
  head: head("Device Status", "Inspect hardware, battery and network status."),
  component: Device,
});
