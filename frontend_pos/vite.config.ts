import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFrontendDeployment } from "./src/config/deployment";
import { siteDocuments } from "./src/config/siteDocuments";

export default defineConfig(({ mode }) => {
  const values = loadEnv(mode, process.cwd(), "VITE_");
  const config = readFrontendDeployment(values);
  const documents = siteDocuments(
    config.publicUrl,
    config.publicIndexing,
    config.catalogue.map((shop) => shop.id),
  );
  return {
    // Keep LAN and localhost optimizers independent; scan lazy screens up front.
    cacheDir: values.VITE_DEMO_LAN_HOST
      ? `node_modules/.vite-demo-lan-${values.VITE_DEMO_LAN_HOST}`
      : undefined,
    optimizeDeps: {
      entries: [
        "index.html",
        "src/app/App.tsx",
        "src/features/**/*.tsx",
        "src/shared/ui/**/*.tsx",
        "src/utils/**/*.ts",
      ],
      include: ["react-hook-form", "@capacitor/core", "clsx", "tailwind-merge"],
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: "deployment-site-documents",
        transformIndexHtml: (html) =>
          html
            .replaceAll("__PUBLIC_ORIGIN__", config.publicUrl)
            .replaceAll(
              "__PUBLIC_ROBOTS__",
              config.publicIndexing ? "index, follow" : "noindex, follow",
            ),
        generateBundle() {
          for (const [fileName, source] of Object.entries(documents))
            this.emitFile({ type: "asset", fileName, source });
        },
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            const name = req.url?.split("?")[0]?.slice(1);
            if (req.method !== "GET" || (name !== "robots.txt" && name !== "sitemap.xml"))
              return next();
            res.setHeader("Content-Type", name.endsWith("xml") ? "application/xml" : "text/plain");
            res.end(documents[name]);
          });
        },
      },
    ],
    server: {
      host: values.VITE_DEV_HOST || "127.0.0.1",
      port: Number(
        new URL(config.publicUrl).port ||
          (new URL(config.publicUrl).protocol === "https:" ? "443" : "80"),
      ),
      strictPort: true,
    },
  };
});
