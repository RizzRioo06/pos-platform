import http from "http";
import app from "./app";
import { env } from "./config/env";
import { initSocket, getIo } from "./socket";
import { startDemoRuntime } from "./demo/runtime";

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
  const stop = () =>
    getIo().close(async () => {
      await release();
      process.exit(0);
    });
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
void main().catch(() => {
  console.error("API startup failed. Verify configuration and demo database setup.");
  process.exit(1);
});
