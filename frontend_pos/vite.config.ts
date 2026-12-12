import { defineConfig, loadEnv } from "vite";
import type { ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const publicMenuProxy = (target: string, path = "/api/v1/menu"): ProxyOptions => ({
  target,
  changeOrigin: true,
  rewrite: () => path,
  configure: (proxy) => {
    proxy.on("proxyReq", (request) => {
      request.removeHeader("authorization");
      request.removeHeader("cookie");
    });
  },
  bypass: (req, res) => {
    if (req.method !== "GET") {
      res?.writeHead(405).end();
      return false;
    }
  },
});

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: "0.0.0.0",
      proxy: {
        "^/showcase-api/mfu/menu$": publicMenuProxy(
          env.VITE_PUBLIC_MENU_MFU_API_URL || "https://api.example.invalid",
        ),
        "^/showcase-api/cm/menu$": publicMenuProxy(
          env.VITE_PUBLIC_MENU_CM_API_URL || "https://api2.example.invalid",
        ),
        "^/showcase-api/mfu/settings$": publicMenuProxy(
          env.VITE_PUBLIC_MENU_MFU_API_URL || "https://api.example.invalid",
          "/api/v1/settings/showcase",
        ),
        "^/showcase-api/cm/settings$": publicMenuProxy(
          env.VITE_PUBLIC_MENU_CM_API_URL || "https://api2.example.invalid",
          "/api/v1/settings/showcase",
        ),
      },
    },
  };
});
