import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // 127.0.0.1, not "localhost": on some Windows machines Vite would listen on IPv6 (::1) only.
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy: { "/api": { target: "http://127.0.0.1:8000", ws: true, rewrite: (p) => p.replace(/^\/api/, "") } } },
});
