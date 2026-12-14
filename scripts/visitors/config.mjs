import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";
import { lstat, readFile, mkdir, writeFile, rename, open } from "node:fs/promises";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const HOME = join(ROOT, ".local/visitor-demo");
export const BACKEND = join(ROOT, "backend_pos");
export const requireBackend = createRequire(join(BACKEND, "package.json"));
export const OWNER = "pos-visitor-workspaces-v1";
export const MANAGER_ORIGIN = "http://127.0.0.1:5180";
export const token = () => randomBytes(32).toString("hex");
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export const matches = (actual, digest) =>
  typeof actual === "string" &&
  typeof digest === "string" &&
  digest.length === 64 &&
  timingSafeEqual(Buffer.from(hash(actual)), Buffer.from(digest));
export const validId = (id) => typeof id === "string" && /^[a-f0-9]{32}$/.test(id);
export const resource = (id) => {
  if (!validId(id)) throw new Error("Invalid workspace identity.");
  return {
    database: `pos_ws_${id}`,
    role: `pos_ws_${id}`,
    directory: join(HOME, "workspaces", id),
  };
};
export function limits(values) {
  const number = (key, fallback, min, max) => {
    const value = Number(values[key] || fallback);
    if (!Number.isInteger(value) || value < min || value > max)
      throw new Error(`Invalid visitor setting: ${key}`);
    return value;
  };
  return {
    capacity: number("VISITOR_CAPACITY", 2, 1, 4),
    idleMs: number("VISITOR_IDLE_MINUTES", 30, 1, 60) * 60000,
    hardMs: number("VISITOR_HARD_MINUTES", 120, 2, 240) * 60000,
    cleanupMs: number("VISITOR_CLEANUP_MINUTES", 10, 1, 30) * 60000,
  };
}
export async function configuration() {
  const values = requireBackend("dotenv").parse(await readFile(join(ROOT, ".env.visitors.local")));
  const url = new URL(values.VISITOR_DATABASE_URL || "http://invalid");
  if (
    url.protocol !== "postgresql:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "55435" ||
    url.pathname !== "/pos_visitor_control" ||
    url.username !== "pos_allocator" ||
    !/^[a-f0-9]{64}$/.test(url.password) ||
    url.search ||
    url.hash ||
    url.password !== values.POSTGRES_PASSWORD
  )
    throw new Error("Refusing visitor operation: expected the dedicated local visitor cluster.");
  return { databaseUrl: url.href, ...limits(values) };
}
export async function noSymlink(directory) {
  const relative = directory.slice(ROOT.length + 1);
  if (!directory.startsWith(ROOT + "/") || relative.split("/").some((part) => part === ".."))
    throw new Error("Invalid visitor path.");
  let current = ROOT;
  for (const part of relative.split("/")) {
    current = join(current, part);
    const info = await lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw new Error("Visitor directories must not be symbolic links.");
  }
}
export async function ownedHome() {
  await noSymlink(HOME);
  const info = await lstat(join(HOME, ".owner.json"));
  if (
    !info.isFile() ||
    info.isSymbolicLink() ||
    JSON.parse(await readFile(join(HOME, ".owner.json"), "utf8")).owner !== OWNER
  )
    throw new Error("Visitor root ownership does not match.");
}
export async function atomicJson(file, value) {
  const temporary = `${file}.pending-${token()}`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    await handle.writeFile(JSON.stringify(value));
    await handle.sync();
  } finally {
    await handle.close();
  }
  await rename(temporary, file);
  const parent = await open(dirname(file), "r");
  try {
    await parent.sync();
  } finally {
    await parent.close();
  }
}
export async function setup() {
  const file = join(ROOT, ".env.visitors.local");
  try {
    await lstat(file);
    throw new Error("Visitor configuration exists; refusing overwrite.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await mkdir(join(ROOT, ".local"), { recursive: true, mode: 0o700 });
  await noSymlink(join(ROOT, ".local"));
  await mkdir(HOME, { mode: 0o700 });
  await writeFile(join(HOME, ".owner.json"), JSON.stringify({ owner: OWNER }), {
    flag: "wx",
    mode: 0o600,
  });
  await mkdir(join(HOME, "records"), { mode: 0o700 });
  await mkdir(join(HOME, "workspaces"), { mode: 0o700 });
  const password = token();
  await writeFile(
    file,
    `POSTGRES_PASSWORD=${password}\nVISITOR_DATABASE_URL=postgresql://pos_allocator:${password}@127.0.0.1:55435/pos_visitor_control\nVISITOR_CAPACITY=2\nVISITOR_IDLE_MINUTES=30\nVISITOR_HARD_MINUTES=120\nVISITOR_CLEANUP_MINUTES=10\n`,
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created private visitor configuration and owned local storage. No secrets printed.");
}
