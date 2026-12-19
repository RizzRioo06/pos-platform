import { networkInterfaces } from "node:os";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const isPrivateAddress = (host) =>
  /^\d+\.\d+\.\d+\.\d+$/.test(host) &&
  host.split(".").every((part) => Number(part) <= 255 && String(Number(part)) === part) &&
  /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host);

export function demoLanOverrides(host) {
  if (!isPrivateAddress(host))
    throw new Error("Use your computer's private IPv4 Wi-Fi/LAN address.");
  const publicUrl = `http://${host}:5175`,
    apiUrl = `http://${host}:4002`;
  return {
    backend: {
      DEMO_LAN_HOST: host,
      HOST: host,
      PUBLIC_BASE_URL: publicUrl,
      QR_BASE_URL: publicUrl,
      CORS_ORIGIN: `http://127.0.0.1:5175,http://localhost:5175,${publicUrl}`,
    },
    frontend: {
      VITE_DEMO_LAN_HOST: host,
      VITE_DEV_HOST: host,
      VITE_API_BASE_URL: apiUrl,
      VITE_SOCKET_URL: apiUrl,
      VITE_CUSTOMER_BASE_URL: publicUrl,
      VITE_ADMIN_HOST: host,
      VITE_PUBLIC_SHOPS: JSON.stringify([{ id: "main", label: "Demo shop", apiUrl }]),
    },
  };
}

if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] && !args[0].startsWith("--host=")))
    throw new Error("Usage: npm run demo:lan -- --host=192.168.x.x");
  const interfaces = networkInterfaces();
  const candidates = Object.entries(interfaces).flatMap(([name, addresses]) =>
    /^(?:en\d+|eth\d+|wlan\d+|wl\w+)$/.test(name)
      ? (addresses ?? [])
          .filter(
            (entry) =>
              !entry.internal && entry.family === "IPv4" && isPrivateAddress(entry.address),
          )
          .map((entry) => entry.address)
      : [],
  );
  const host =
    args[0]?.slice("--host=".length) || (new Set(candidates).size === 1 ? candidates[0] : "");
  demoLanOverrides(host);
  const assigned = Object.values(interfaces)
    .flat()
    .some((entry) => entry?.address === host && !entry.internal);
  if (!assigned) throw new Error("The requested LAN address is not assigned to this computer.");
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const children = ["api", "web"].map((action) =>
    spawn(process.execPath, ["scripts/demo-command.mjs", action], {
      cwd: root,
      env: { ...process.env, DEMO_LAN_HOST: host },
      stdio: "inherit",
    }),
  );
  let stopping = false;
  const stop = (code) => {
    if (stopping) return;
    stopping = true;
    for (const child of children) child.kill("SIGTERM");
    process.exitCode = code;
  };
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop(0));
  for (const child of children) {
    child.once("error", () => stop(1));
    child.once("exit", (code) => stop(code ?? 1));
  }
  console.log(
    `Phone/staff: http://${host}:5175/login · Kitchen: http://${host}:5175/admin/kitchen`,
  );
  console.log(
    "Use the same Wi-Fi network. Ctrl-C stops both demo servers. Existing configuration files are unchanged.",
  );
}
