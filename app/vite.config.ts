import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const bakeoff = (path: string) => fileURLToPath(new URL(`../bakeoff/${path}`, import.meta.url));

export default defineConfig({
  base: "./",
  plugins: [react()],
  resolve: { alias: { "@core": bakeoff("claude/index.ts"), "@contract": bakeoff("contract/types.ts") } },
  server: { host: "127.0.0.1", port: 5173, strictPort: true, fs: { allow: [".", "../bakeoff"] } },
});
