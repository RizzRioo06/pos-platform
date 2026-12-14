import { readFrontendDeployment } from "./src/config/deployment";
import type { CapacitorConfig } from "@capacitor/cli";

const serverUrl = process.env.CAPACITOR_SERVER_URL?.trim();
const cleartext = process.env.CAPACITOR_SERVER_CLEARTEXT === "true";
if (serverUrl) {
  if (serverUrl.startsWith("http:") && !cleartext)
    throw new Error("Local HTTP requires CAPACITOR_SERVER_CLEARTEXT=true.");
  readFrontendDeployment({
    VITE_DEPLOYMENT_MODE: serverUrl.startsWith("http:") ? "local" : "production",
    VITE_DEPLOYMENT_ID: "android-server",
    VITE_API_BASE_URL: serverUrl,
    VITE_CUSTOMER_BASE_URL: serverUrl,
  });
}

const config: CapacitorConfig = {
  // Temporary independent product identity; never install over the client's app.
  appId: "com.example.posplatform",
  appName: "POS Platform",
  webDir: "dist",
  ...(serverUrl ? { server: { url: serverUrl, cleartext } } : {}),
};
export default config;
