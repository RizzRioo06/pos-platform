import http from "node:http";
import { createRequire } from "node:module";

const moduleRequire = createRequire(__filename);

export type TestServer = {
  baseUrl: string;
  close: () => Promise<void>;
};

export const startTestServer = async (appModulePath = "../../src/app"): Promise<TestServer> => {
  process.env.JWT_SECRET ||= "test-jwt-secret";
  process.env.CORS_ORIGIN ||= "*";

  const { default: app } = moduleRequire(appModulePath) as { default: unknown };
  const listener = app as unknown as http.RequestListener;
  const server = http.createServer(listener);

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Unable to start test server");
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  };
};
