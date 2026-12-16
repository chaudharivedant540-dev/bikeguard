import { serve } from "srvx";
import { readFile } from "node:fs/promises";
import app from "./dist/server/server.js";
const local = process.argv.includes("--local");
if (local) process.env.BG_DEV_MAIL = "1";
serve({
  port: Number(process.env.PORT || 5180),
  host: local ? "127.0.0.1" : "0.0.0.0",
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (/^\/(assets\/)?[\w.-]+\.(css|js|woff2|png|svg)$/.test(path)) {
      const type = {
        css: "text/css",
        js: "text/javascript",
        woff2: "font/woff2",
        png: "image/png",
        svg: "image/svg+xml",
      }[path.split(".").pop()];
      try {
        return new Response(await readFile("dist/client" + path), {
          headers: { "Content-Type": type },
        });
      } catch {
        return new Response(null, { status: 404 });
      }
    }
    if (+request.headers.get("content-length") > 1048576)
      return new Response(null, { status: 413 });
    return app.fetch(request);
  },
});
