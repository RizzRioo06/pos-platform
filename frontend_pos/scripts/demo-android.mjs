import { readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(frontend, "..");
const require = createRequire(resolve(root, "backend_pos/package.json"));
const values = require("dotenv").parse(readFileSync(resolve(frontend, ".env.demo.local")));
if (
  values.VITE_DEMO_MODE !== "true" ||
  values.VITE_DEPLOYMENT_ID !== "pos-platform-demo" ||
  values.VITE_API_BASE_URL !== "http://127.0.0.1:4002" ||
  values.VITE_CUSTOMER_BASE_URL !== "http://127.0.0.1:5175"
)
  throw new Error("Run demo:setup and use the dedicated loopback demo configuration.");
const env = {
  ...process.env,
  ...values,
  CAPACITOR_SERVER_URL: "http://localhost:5175",
  CAPACITOR_SERVER_CLEARTEXT: "true",
};
for (const [command, args] of [
  ["npm", ["run", "build", "--", "--mode", "demo"]],
  ["npm", ["run", "android:sync"]],
  [
    process.execPath,
    [
      "scripts/android-gradle.mjs",
      "-PdemoPos=true",
      ":app:testDebugUnitTest",
      ":app:assembleDebug",
    ],
  ],
]) {
  const result = spawnSync(command, args, { cwd: frontend, env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status || 1);
}
const destination = resolve(root, ".local/demo-artifacts");
mkdirSync(destination, { recursive: true });
copyFileSync(
  resolve(frontend, "android/app/build/outputs/apk/debug/app-debug.apk"),
  resolve(destination, "pos-platform-demo-debug.apk"),
);
console.log(
  "Built independent com.example.posplatform.demo APK at .local/demo-artifacts/pos-platform-demo-debug.apk. No installation performed.",
);
