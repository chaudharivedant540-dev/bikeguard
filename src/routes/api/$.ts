import { createFileRoute } from "@tanstack/react-router";
const run = async ({ request }: { request: Request }) =>
  (await import("../../lib/auth.server")).handler(request);
export const Route = createFileRoute("/api/$")({
  server: { handlers: { GET: run, POST: run } },
});
