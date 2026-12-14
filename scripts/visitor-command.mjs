import { spawn } from "node:child_process";
import { join } from "node:path";
import { ROOT, HOME, setup, configuration, ownedHome } from "./visitors/config.mjs";
const action = process.argv[2];
try {
  if (action === "setup") await setup();
  else if (action === "build") {
    await configuration();
    await ownedHome();
    const env = {
      ...process.env,
      VITE_DEMO_WORKSPACE_BUILD: "true",
      VITE_DEPLOYMENT_MODE: "local",
      VITE_DEMO_MODE: "true",
      VITE_DEPLOYMENT_ID: "pos-platform-demo",
      VITE_API_BASE_URL: "http://127.0.0.1:4002",
      VITE_SOCKET_URL: "http://127.0.0.1:4002",
      VITE_CUSTOMER_BASE_URL: "http://127.0.0.1:5175",
      VITE_PUBLIC_SHOPS: "",
      VITE_PUBLIC_DEFAULT_SHOP: "",
      VITE_PUBLIC_INDEXING: "false",
      VITE_FORCE_ADMIN: "false",
    };
    const child = spawn(
      "npm",
      ["run", "build", "--", "--mode", "visitor", "--outDir", join(HOME, "web"), "--emptyOutDir"],
      { cwd: join(ROOT, "frontend_pos"), env, stdio: "inherit" },
    );
    child.once("error", () => process.exit(1));
    child.once("exit", (code) => process.exit(code ?? 1));
  } else if (action === "start") {
    const { VisitorManager } = await import("./visitors/manager.mjs");
    const manager = new VisitorManager(await configuration());
    await manager.start();
    console.log("Private local visitor launcher: http://127.0.0.1:5180");
    const stop = async () => {
      await manager.close();
      process.exit(0);
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  } else throw new Error("Unknown visitor command.");
} catch {
  console.error(
    "Visitor command failed. Check the local guide, owned configuration, database and available ports. Details withheld.",
  );
  process.exitCode = 1;
}
