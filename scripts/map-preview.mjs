// Standalone entry. Never load the application router, environment or Firebase.
import { build, preview } from "vite";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../map-preview/", import.meta.url));
const config = {
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  plugins: [tailwind()],
  preview: {
    host: "127.0.0.1",
    port: 4174,
    strictPort: true,
    headers: {
      "Permissions-Policy": "geolocation=(), microphone=(), camera=()",
      "Referrer-Policy": "no-referrer",
    },
  },
};
await build(config);
const server = await preview(config);
server.printUrls();
