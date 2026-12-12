import http from "http";
import app from "./app";
import { env } from "./config/env";
import { initSocket } from "./socket";

const server = http.createServer(app);
initSocket(server);

server.listen(env.PORT, env.HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`Server running at http://${env.HOST}:${env.PORT}`);
});
