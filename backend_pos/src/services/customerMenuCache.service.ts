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

export const getCustomerMenuCacheKey = (
  restaurantId = env.MENU_CACHE_RESTAURANT_ID,
  branchId = env.MENU_CACHE_BRANCH_ID,
  dayOfWeek?: string,
) =>
  [
    `pos:${env.DEPLOYMENT_ID}:customer-menu:restaurant:${restaurantId}:branch:${branchId}:v2`,
    dayOfWeek ? `day:${dayOfWeek}` : null,
  ]
    .filter(Boolean)
    .join(":");

export const getCustomerMenuCachePattern = (
  restaurantId = env.MENU_CACHE_RESTAURANT_ID,
  branchId = env.MENU_CACHE_BRANCH_ID,
) => `pos:${env.DEPLOYMENT_ID}:customer-menu:restaurant:${restaurantId}:branch:${branchId}:*`;

export const getCachedCustomerMenu = async <T>(key: string): Promise<T | null> => {
  try {
    const [value] = await sendRedisCommands([["GET", key]]);
    return typeof value === "string" ? (JSON.parse(value) as T) : null;
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "customer_menu_cache_get_failed",
        key,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
    return null;
  }
};

export const setCachedCustomerMenu = async (key: string, value: unknown): Promise<void> => {
  try {
    await sendRedisCommands([["SET", key, JSON.stringify(value), "EX", env.MENU_CACHE_TTL_SECONDS]]);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "customer_menu_cache_set_failed",
        key,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
  }
};

export const invalidateCustomerMenu = async (key = getCustomerMenuCacheKey()): Promise<void> => {
  try {
    await sendRedisCommands([["DEL", key]]);
  } catch (error) {
    console.error(
      JSON.stringify({
        event: "customer_menu_cache_invalidate_failed",
        key,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
  }
};

export const invalidateRestaurantMenuCaches = async (): Promise<void> => {
  const days = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ];
  await Promise.all(days.map((day) => invalidateCustomerMenu(getCustomerMenuCacheKey(undefined, undefined, day))));
  await invalidateCustomerMenu(getCustomerMenuCacheKey());
};
