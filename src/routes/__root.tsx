import {
  createRootRoute,
  HeadContent,
  Scripts,
  Link,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import css from "../styles.css?url";
export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [
      { rel: "stylesheet", href: css },
      { rel: "icon", href: "data:," },
      ...["space-grotesk", "jetbrains-mono"].map((font) => ({
        rel: "preload",
        href: "/" + font + "-latin-wght-normal.woff2",
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous" as const,
      })),
    ],
  }),
  shellComponent: Shell,
  notFoundComponent: () => (
    <div className="center">
      <h1>404 · Page not found</h1>
      <Link to="/">Go home</Link>
    </div>
  ),
  errorComponent: ({ reset }) => (
    <div className="center">
      <h1>Something went wrong</h1>
      <button onClick={reset}>Try again</button>
      <Link to="/">Go home</Link>
    </div>
  ),
});
function Shell({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
        <Toaster theme="dark" />
        <Scripts />
      </body>
    </html>
  );
}
