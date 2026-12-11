import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@infinite/shared": path.resolve(__dirname, "./packages/shared/src/index.ts"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 9871,
    allowedHosts: [".ts.net", ".local"],
    proxy: {
      "/api": {
        target: "http://localhost:7891",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:7891",
        ws: true,
      },
    },
  },
});
