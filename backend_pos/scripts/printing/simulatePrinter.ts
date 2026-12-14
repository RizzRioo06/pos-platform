import fs from "node:fs";
import path from "node:path";
import { formatKitchenReceiptText, ReceiptPayload } from "./receiptFormatter";

type Mode =
  | "success"
  | "timeout"
  | "disconnect"
  | "out-of-paper"
  | "cover-open"
  | "unsupported-text"
  | "partial-failure";

type Args = {
  apiBaseUrl: string;
  token: string;
  printerId: string;
  deviceId: string;
  mode: Mode;
  delayMs: number;
  limit: number;
  once: boolean;
  outDir: string;
};

const parseArgs = (): Args => {
  const raw = process.argv.slice(2);
  const get = (name: string, fallback: string) => {
    const index = raw.indexOf(name);
    return index >= 0 ? raw[index + 1] ?? fallback : fallback;
  };

  return {
    apiBaseUrl: get("--api-base-url", process.env.PRINT_SIMULATOR_API_BASE_URL ?? "http://localhost:4000"),
    token: get("--token", process.env.PRINT_SIMULATOR_TOKEN ?? ""),
    printerId: get("--printer-id", process.env.PRINT_SIMULATOR_PRINTER_ID ?? "kitchen"),
    deviceId: get("--device-id", process.env.PRINT_SIMULATOR_DEVICE_ID ?? "simulator-local"),
    mode: get("--mode", process.env.PRINT_SIMULATOR_MODE ?? "success") as Mode,
    delayMs: Number(get("--delay", process.env.PRINT_SIMULATOR_DELAY_MS ?? "500")),
    limit: Number(get("--limit", process.env.PRINT_SIMULATOR_LIMIT ?? "20")),
    once: raw.includes("--once") || process.env.PRINT_SIMULATOR_ONCE === "true",
    outDir: get("--out-dir", process.env.PRINT_SIMULATOR_OUT_DIR ?? "simulated-prints"),
  };
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const request = async <T>(url: string, options: RequestInit, label: string): Promise<T> => {
  const response = await fetch(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${label} failed HTTP ${response.status}: ${text}`);
  }
  return JSON.parse(text) as T;
};

const ack = async (
  args: Args,
  job: any,
  status: string,
  attemptNumber: number,
  errorCode?: string,
  errorMessage?: string,
) => {
  const body: Record<string, unknown> = {
    printerId: args.printerId,
    androidDeviceId: args.deviceId,
    status,
    attemptNumber,
    timestamp: new Date().toISOString(),
  };
  if (errorCode) body.errorCode = errorCode;
  if (errorMessage) body.errorMessage = errorMessage;

  await request(
    `${args.apiBaseUrl}/api/v1/print-jobs/${job.id}/ack`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${args.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    },
    `ack ${status} for ${job.id}`,
  );
  console.log(JSON.stringify({ event: "ack_sent", printJobId: job.id, status, attemptNumber }));
};

const writeSimulationFiles = (args: Args, job: any, attemptNumber: number, finalStatus: string) => {
  fs.mkdirSync(args.outDir, { recursive: true });
  const base = path.join(args.outDir, `print-job-${job.id}-attempt-${attemptNumber}`);
  const payload = (job.payload ?? {}) as ReceiptPayload;
  const text = formatKitchenReceiptText(payload, { language: "MM", paperSize: "80mm" });
  fs.writeFileSync(`${base}.txt`, text, "utf8");
  fs.writeFileSync(
    `${base}.json`,
    JSON.stringify(
      {
        printJobId: job.id,
        orderId: job.orderId,
        printerId: job.printerId,
        attemptNumber,
        mode: args.mode,
        finalStatus,
        payload,
      },
      null,
      2,
    ),
    "utf8",
  );
};

const errorForMode = (mode: Mode) => {
  if (mode === "timeout") return ["PRINTER_TIMEOUT", "Simulated printer timeout"];
  if (mode === "disconnect") return ["PRINTER_DISCONNECTED", "Simulated printer disconnected"];
  if (mode === "out-of-paper") return ["OUT_OF_PAPER", "Simulated printer out of paper"];
  if (mode === "cover-open") return ["COVER_OPEN", "Simulated printer cover open"];
  if (mode === "unsupported-text") return ["UNSUPPORTED_TEXT", "Simulated unsupported text/code page"];
  if (mode === "partial-failure") return ["PARTIAL_FAILURE", "Simulated partial print failure"];
  return null;
};

const runOnce = async (args: Args) => {
  const query = new URLSearchParams({
    printerId: args.printerId,
    androidDeviceId: args.deviceId,
    limit: String(args.limit),
  });
  const response = await request<{ data: any[] }>(
    `${args.apiBaseUrl}/api/v1/print-jobs?${query}`,
    {
      headers: {
        Authorization: `Bearer ${args.token}`,
        "Content-Type": "application/json",
      },
    },
    "fetch print jobs",
  );

  for (const job of response.data ?? []) {
    const attemptNumber = Number(job.attemptCount ?? 0) + 1;
    console.log(JSON.stringify({ event: "job_received", printJobId: job.id, attemptNumber, status: job.status }));
    await ack(args, job, "RECEIVED", Number(job.attemptCount ?? 0));
    await ack(args, job, "PRINTING", attemptNumber);
    await sleep(args.delayMs);

    const failure = errorForMode(args.mode);
    if (failure) {
      writeSimulationFiles(args, job, attemptNumber, "FAILED");
      await ack(args, job, "FAILED", attemptNumber, failure[0], failure[1]);
      console.log(JSON.stringify({ event: "simulated_result", printJobId: job.id, status: "FAILED", errorCode: failure[0] }));
      continue;
    }

    writeSimulationFiles(args, job, attemptNumber, "PRINTED");
    await ack(args, job, "PRINTED", attemptNumber);
    console.log(JSON.stringify({ event: "simulated_result", printJobId: job.id, status: "PRINTED" }));
  }

  return response.data?.length ?? 0;
};

const main = async () => {
  const args = parseArgs();
  if (!args.token) {
    throw new Error("Missing auth token. Pass --token or set PRINT_SIMULATOR_TOKEN.");
  }

  do {
    const count = await runOnce(args);
    if (args.once) break;
    if (count === 0) await sleep(2000);
  } while (true);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
