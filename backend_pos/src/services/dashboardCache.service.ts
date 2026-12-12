import net from "net";
import tls from "tls";
import { env } from "../config/env";

type RedisValue = string | number | null | RedisValue[];

const encodeCommand = (parts: Array<string | number>) =>
  `*${parts.length}\r\n${parts
    .map((part) => {
      const value = String(part);
      return `$${Buffer.byteLength(value)}\r\n${value}\r\n`;
    })
    .join("")}`;

class RespParser {
  private offset = 0;

  constructor(private readonly buffer: Buffer) {}

  parse(): RedisValue {
    const prefix = String.fromCharCode(this.buffer[this.offset] ?? 0);
    this.offset += 1;

    if (prefix === "+") return this.readLine();
    if (prefix === "-") throw new Error(this.readLine());
    if (prefix === ":") return Number(this.readLine());
    if (prefix === "$") return this.readBulkString();
    if (prefix === "*") return this.readArray();
    throw new Error("Invalid Redis response");
  }

  private readLine() {
    const end = this.buffer.indexOf("\r\n", this.offset);
    if (end < 0) throw new Error("Incomplete Redis response");
    const value = this.buffer.toString("utf8", this.offset, end);
    this.offset = end + 2;
    return value;
  }

  private readBulkString() {
    const length = Number(this.readLine());
    if (length === -1) return null;
    const value = this.buffer.toString("utf8", this.offset, this.offset + length);
    this.offset += length + 2;
    return value;
  }

  private readArray() {
    const length = Number(this.readLine());
    if (length === -1) return null;
    const values: RedisValue[] = [];
    for (let index = 0; index < length; index += 1) {
      values.push(this.parse());
    }
    return values;
  }
}

const sendRedisCommands = async (commands: Array<Array<string | number>>) => {
  if (!env.REDIS_URL) return [];

  const url = new URL(env.REDIS_URL);
  const port = Number(url.port || (url.protocol === "rediss:" ? 6380 : 6379));
  const host = url.hostname;
  const password = decodeURIComponent(url.password || "");
  const username = decodeURIComponent(url.username || "");
  const socket =
    url.protocol === "rediss:"
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });

  socket.setTimeout(1500);

  const payloadCommands: Array<Array<string | number>> = [];
  if (password) {
    payloadCommands.push(username ? ["AUTH", username, password] : ["AUTH", password]);
  }
  payloadCommands.push(...commands, ["QUIT"]);

  const response = await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const send = () => {
      socket.write(payloadCommands.map(encodeCommand).join(""));
    };
    socket.once(url.protocol === "rediss:" ? "secureConnect" : "connect", send);
    socket.on("data", (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
    socket.on("end", () => resolve(Buffer.concat(chunks)));
    socket.on("timeout", () => {
      socket.destroy();
      reject(new Error("Redis request timed out"));
    });
    socket.on("error", reject);
  });

  const parser = new RespParser(response);
  const values = payloadCommands.map(() => parser.parse());
  return password ? values.slice(1, -1) : values.slice(0, -1);
};

const inflightLoads = new Map<string, Promise<unknown>>();

export const getDashboardCacheKey = (scope: string, parts: Array<string | number | undefined>) =>
  ["pos", env.DEPLOYMENT_ID, "dashboard", scope, ...parts.filter((part) => part !== undefined && part !== "")]
    .map((part) => String(part))
    .join(":");

export const getCachedDashboardValue = async <T>(key: string): Promise<T | null> => {
  try {
    const [value] = await sendRedisCommands([["GET", key]]);
    return typeof value === "string" ? (JSON.parse(value) as T) : null;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "dashboard_cache_get_failed",
        key,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    return null;
  }
};

export const setCachedDashboardValue = async (key: string, value: unknown): Promise<void> => {
  try {
    await sendRedisCommands([["SET", key, JSON.stringify(value), "EX", env.DASHBOARD_CACHE_TTL_SECONDS]]);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "dashboard_cache_set_failed",
        key,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
  }
};

export const getOrLoadDashboardCache = async <T>(
  key: string,
  loader: () => Promise<T>,
): Promise<T> => {
  const cached = await getCachedDashboardValue<T>(key);
  if (cached !== null) {
    return cached;
  }

  let inflight = inflightLoads.get(key) as Promise<T> | undefined;
  if (!inflight) {
    inflight = (async () => {
      const value = await loader();
      await setCachedDashboardValue(key, value);
      return value;
    })();
    inflightLoads.set(key, inflight);
  }

  try {
    return await inflight;
  } finally {
    if (inflightLoads.get(key) === inflight) {
      inflightLoads.delete(key);
    }
  }
};
