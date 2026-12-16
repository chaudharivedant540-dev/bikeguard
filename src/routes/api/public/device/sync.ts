import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/public/device/sync")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("../../../../lib/sync.server")).sync(request),
    },
  },
});
