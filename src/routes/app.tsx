import { createFileRoute, redirect, Outlet } from "@tanstack/react-router";
import { BikeProvider } from "../console";
export const Route = createFileRoute("/app")({
  ssr: false,
  beforeLoad: async () => {
    if (
      !(await (await fetch("/api/session", { cache: "no-store" })).json())
        .active
    )
      throw redirect({ to: "/auth" });
  },
  component: () => (
    <BikeProvider>
      <Outlet />
    </BikeProvider>
  ),
});
