import http from "http";
import app from "./app";
import { env } from "./config/env";
import { initSocket, getIo } from "./socket";
import { startDemoRuntime } from "./demo/runtime";
import { workspaceActive } from "./demo/workspaceLease";

const server = http.createServer(app);
initSocket(server);

async function main() {
  const release = await startDemoRuntime();
  server.once("error", async () => {
    await release();
    process.exit(1);
  });
  server.listen(env.PORT, env.HOST, () => {
    console.log(`Server running at http://${env.HOST}:${env.PORT}`);
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    getIo().disconnectSockets(true);
    getIo().close(async () => {
      await release();
      process.exit(0);
    });
  };
  if (env.DEMO_WORKSPACE_ID)
    setInterval(() => {
      if (!workspaceActive()) stop();
    }, 1000).unref();
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
void main().catch(() => {
  console.error("API startup failed. Verify configuration and demo database setup.");
  process.exit(1);
});
