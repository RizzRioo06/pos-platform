// Forward only sandbox payment notifications to the verified local demo API.
// Do not put secrets in argv, store another copy, or echo the CLI signing secret.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const backend = fileURLToPath(new URL("../backend_pos/", import.meta.url));
const require = createRequire(resolve(backend, "package.json"));
process.env.TS_NODE_PROJECT = resolve(backend, "tsconfig.json");
require("ts-node/register/transpile-only");
const { readDeployment } = require("./src/config/deployment");
const config = require("dotenv").parse(readFileSync(resolve(backend, ".env.demo")));
const target = readDeployment(config, backend);
if (!target.stripe || target.DEPLOYMENT_ID !== "pos-platform-demo" || !target.DEMO_MODE ||
    target.NODE_ENV !== "development" || target.HOST !== "127.0.0.1") {
  throw Error("Enable Stripe Sandbox in the loopback demo first. See docs/PHASE18_STRIPE_SANDBOX.md.");
}

const events = [
  "checkout.session.completed", "checkout.session.expired",
  "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed",
  "payment_intent.succeeded", "payment_intent.processing", "payment_intent.payment_failed",
  "refund.created", "refund.updated", "refund.failed",
];
const listener = spawn("stripe", [
  "listen", "--events", events.join(","),
  "--forward-to", "http://127.0.0.1:" + target.PORT + "/api/v1/stripe/webhook",
], {
  env: { ...process.env, STRIPE_API_KEY: target.stripe.secret },
  stdio: ["ignore", "pipe", "pipe"],
});
listener.on("error", () => {
  console.error("Stripe CLI could not start. Check the installation and PATH.");
  process.exitCode = 1;
});
for (const input of [listener.stdout, listener.stderr]) {
  createInterface({ input }).on("line", (line) => {
    const secret = line.match(/whsec_[a-zA-Z0-9]+/)?.[0];
    if (secret) {
      if (secret !== target.stripe.webhook) {
        console.error("Listener secret changed. Update backend_pos/.env.demo using the local setup guide and restart the demo API.");
        process.exitCode = 1;
        listener.kill();
      } else console.log("Stripe Sandbox listener ready. Signing secret matches the demo API configuration.");
      return;
    }
    const event = events.find((name) => line.includes(name));
    const status = line.match(/\[([1-5]\d\d)\]/)?.[1];
    if (event || status) console.log(event ?? "Webhook response", status ?? "");
    else if (/failed|error|denied|unable/i.test(line))
      console.error("Stripe CLI reported a connection or forwarding problem. Check the local API and sandbox settings.");
  });
}
for (const signal of ["SIGTERM","SIGINT"]) process.once(signal, () => listener.kill(signal));
listener.once("close", (code) => {
  if (!process.exitCode) process.exitCode = code ?? 0;
});
