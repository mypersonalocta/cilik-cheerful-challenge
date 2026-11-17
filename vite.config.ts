import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";

// Nitro picks the deploy target from the NITRO_PRESET env var
// (default: node-server -> `node .output/server/index.mjs`).
// Examples: NITRO_PRESET=vercel, NITRO_PRESET=netlify, NITRO_PRESET=cloudflare-module.
export default defineConfig(({ command }) => ({
  resolve: {
    tsconfigPaths: true,
    dedupe: ["react", "react-dom", "@tanstack/react-query", "@tanstack/query-core"],
  },
  server: {
    port: 3000,
    allowedHosts: [
      '16ae-103-246-107-3.ngrok-free.app'
    ]
  },
  plugins: [
    tailwindcss(),
    tanstackStart({
      // Server entry with SSR error wrapper (src/server.ts)
      server: { entry: "server" },
      importProtection: {
        behavior: "error",
        // Everything under src/server/ and any *.server.* files are server-only (secrets, service role key).
        client: { files: ["**/server/**", "**/*.server.*"], specifiers: ["server-only"] },
      },
    }),
    ...(command === "build" ? [nitro()] : []),
    viteReact(),
  ],
}));
