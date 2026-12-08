import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The dev server proxies the API and WebSocket so one HTTPS tunnel (ngrok) can expose both.
// The proxy keeps the browser's Origin header, which the backend checks against CORS_ORIGINS.
const api = process.env.ANCHOR_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    allowedHosts: [".ngrok-free.app", ".ngrok.app", ".ngrok.io"],
    proxy: {
      "/api/v1/ws": { target: api.replace(/^http/, "ws"), ws: true },
      "/api": { target: api },
    },
  },
});
