import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

const apiTarget = process.env.VITE_API_TARGET || "http://10.10.10.202:8080";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 5175,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/v1": { target: apiTarget, changeOrigin: true },
      "/upstream": { target: apiTarget, changeOrigin: true },
      "/logs": { target: apiTarget, changeOrigin: true },
      "/running": { target: apiTarget, changeOrigin: true },
      "/unload": { target: apiTarget, changeOrigin: true },
      "/health": { target: apiTarget, changeOrigin: true },
      "/rerank": { target: apiTarget, changeOrigin: true },
    },
  },
  build: {
    target: "es2022",
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom", "react-router-dom", "zustand"],
          "vendor-markdown": ["marked", "highlight.js", "katex"],
          "vendor-icons": ["lucide-react"],
        },
      },
    },
  },
});
