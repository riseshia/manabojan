import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const core = (path: string) => fileURLToPath(new URL(`../core/${path}`, import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { alias: { "@core": core("index.ts"), "@contract": core("contract.ts") } },
  server: { host: "127.0.0.1", port: 5173, strictPort: true, fs: { allow: [".", "../core"] } },
});
