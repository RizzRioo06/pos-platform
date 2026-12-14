import { createReadStream, existsSync } from "node:fs";
import { createServer } from "vite";

const [host, restaurant] = process.argv.slice(2);
const privateHost = /^(?:(?:192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3})$/;
if (!privateHost.test(host ?? "") || !["1", "2"].includes(restaurant)) {
  throw new Error("Usage: node scripts/local-android-gateway.mjs <private Mac IPv4> <1 or 2>");
}

const branch = Number(restaurant);
const port = 5280 + branch;
const origin = `http://${host}:${port}`;
const backend = process.env.LOCAL_POS_BACKEND_URL?.trim();
if (!backend || !/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(backend)) {
  throw new Error("Set LOCAL_POS_BACKEND_URL to the chosen local product API origin.");
}
process.env.VITE_DEPLOYMENT_MODE = "local";
process.env.VITE_DEPLOYMENT_ID = `local-android-${restaurant}`;
process.env.VITE_PUBLIC_SHOPS = JSON.stringify([{ id: "main", label: "Our shop", apiUrl: origin }]);
process.env.VITE_PUBLIC_DEFAULT_SHOP = "main";

process.env.VITE_FORCE_ADMIN = "true";
process.env.VITE_LOCAL_POS_ANDROID = "true";
process.env.VITE_API_BASE_URL = origin;
process.env.VITE_SOCKET_URL = origin;
process.env.VITE_CUSTOMER_BASE_URL = origin;

const apk = process.env.LOCAL_POS_APK;
const server = await createServer({
  cacheDir: `node_modules/.vite-local-android-r${restaurant}`,
  plugins: apk ? [{
    name: "local-android-apk",
    configureServer(vite) {
      vite.middlewares.use((request, response, next) => {
        if (request.method !== "GET" || request.url !== "/local-pos.apk" || !existsSync(apk)) {
          next();
          return;
        }
        response.setHeader("Content-Type", "application/vnd.android.package-archive");
        response.setHeader("Content-Disposition", 'attachment; filename="pos-platform-local.apk"');
        createReadStream(apk).on("error", (error) => response.destroy(error)).pipe(response);
      });
    },
  }] : [],
  server: {
    host,
    port,
    strictPort: true,
    proxy: {
      "/api": backend,
      "/uploads": backend,
      "/socket.io": { target: backend, ws: true },
    },
  },
});
await server.listen();
server.printUrls();
