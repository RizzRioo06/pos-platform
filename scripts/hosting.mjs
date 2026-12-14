import { randomBytes, createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  openSync,
  closeSync,
  statSync,
  copyFileSync,
  chmodSync,
  realpathSync,
  unlinkSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const directory = resolve(root, ".local/hosting");
const envFile = resolve(directory, "compose.env");
const require = createRequire(resolve(root, "backend_pos/package.json"));
const { parse } = require("dotenv");
const ID = "pos-platform-hosted-demo";
const DATABASE = "pos_platform_hosted_demo";
const keys = [
  "DEMO_HOSTNAME",
  "DEMO_HTTP_PORT",
  "RELEASE_TAG",
  "DEMO_DB_PASSWORD",
  "DEMO_DB_OWNER_PASSWORD",
  "DEMO_JWT_SECRET",
  "DEMO_ACCESS_PASSWORD",
  "DEMO_COOKIE_SECRET",
];
export function hostname(value) {
  if (
    typeof value !== "string" ||
    value.length > 253 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value) ||
    /(?:^|\.)(?:example\.(?:com|org|net)|invalid|test|localhost)$/.test(value)
  )
    throw new Error("Supply your actual lowercase demo hostname, without scheme, port or path.");
  return value;
}
export function configuration(host, port = "5188") {
  hostname(host);
  if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535)
    throw new Error("Choose a host port from 1024 to 65535.");
  return {
    DEMO_HOSTNAME: host,
    DEMO_HTTP_PORT: port,
    RELEASE_TAG: `demo-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${randomBytes(3).toString("hex")}`,
    DEMO_DB_PASSWORD: randomBytes(32).toString("hex"),
    DEMO_DB_OWNER_PASSWORD: randomBytes(32).toString("hex"),
    DEMO_JWT_SECRET: randomBytes(32).toString("hex"),
    DEMO_COOKIE_SECRET: randomBytes(32).toString("hex"),
    DEMO_ACCESS_PASSWORD: randomBytes(24).toString("hex"),
  };
}
export function validate(values) {
  if (Object.keys(values).sort().join() !== [...keys].sort().join())
    throw new Error("Unexpected or missing hosted configuration keys.");
  hostname(values.DEMO_HOSTNAME);
  if (
    !/^\d+$/.test(values.DEMO_HTTP_PORT) ||
    Number(values.DEMO_HTTP_PORT) < 1024 ||
    Number(values.DEMO_HTTP_PORT) > 65535
  )
    throw new Error("Invalid demo listener port.");
  if (!/^[a-z0-9][a-z0-9_.-]{1,90}$/.test(values.RELEASE_TAG))
    throw new Error("Invalid release tag.");
  for (const key of keys.filter((key) => /PASSWORD|SECRET/.test(key)))
    if (!new RegExp(`^[a-f0-9]{${key === "DEMO_ACCESS_PASSWORD" ? 48 : 64}}$`).test(values[key]))
      throw new Error("Invalid generated secret; values withheld.");
  if (new Set(keys.filter((k) => /PASSWORD|SECRET/.test(k)).map((k) => values[k])).size !== 5)
    throw new Error("Hosted secrets must be independent.");
  return values;
}
export function nginxConfig(values, tls) {
  validate(values);
  const host = values.DEMO_HOSTNAME,
    port = values.DEMO_HTTP_PORT;
  const proxy = `  client_max_body_size 6m;
  add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
  location / {
    proxy_pass http://127.0.0.1:${port};
    proxy_http_version 1.1;
    proxy_set_header Host ${host};
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $pos_demo_connection;
    proxy_read_timeout 75s;
    proxy_send_timeout 30s;
    proxy_buffering off;
  }`;
  if (!tls)
    return `# Bootstrap only: serves ACME while the demo gateway still requires HTTPS.
server {
  listen 80;
  server_name ${host};
  location ^~ /.well-known/acme-challenge/ { root /var/lib/pos-demo-acme; }
  location / { return 503; }
}
`;
  return `# Generated for the demo only. Keep existing production server blocks.
map $http_upgrade $pos_demo_connection { default upgrade; '' close; }
server {
  listen 80;
  server_name ${host};
  location ^~ /.well-known/acme-challenge/ { root /var/lib/pos-demo-acme; }
  location / { return 301 https://${host}$request_uri; }
}
server {
  listen 443 ssl;
  server_name ${host};
  ssl_certificate /etc/letsencrypt/live/${host}/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/${host}/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
${proxy}
}
`;
}
function load() {
  if ((statSync(envFile).mode & 0o077) !== 0)
    throw new Error(
      "Private configuration permissions required: chmod 600 .local/hosting/compose.env",
    );
  return validate(parse(readFileSync(envFile)));
}
function run(args, { input, output, quiet = false } = {}) {
  const result = spawnSync("docker", args, {
    cwd: root,
    env: dockerEnv,
    stdio: [input ?? "inherit", output ?? (quiet ? "pipe" : "inherit"), quiet ? "pipe" : "inherit"],
    ...(quiet ? { encoding: "utf8" } : {}),
  });
  if (result.status !== 0)
    throw new Error(
      "Docker operation failed; demo remains stopped if maintenance was in progress.",
    );
  return result.stdout;
}
let dockerEnv;
function localDocker() {
  dockerEnv = { ...process.env };
  for (const key of Object.keys(dockerEnv))
    if (keys.includes(key) || key.startsWith("COMPOSE_")) delete dockerEnv[key];
  if (dockerEnv.DOCKER_HOST && !dockerEnv.DOCKER_HOST.startsWith("unix://"))
    throw new Error("Remote Docker endpoints are not supported.");
  const context = JSON.parse(run(["context", "inspect"], { quiet: true }));
  if (context.length !== 1 || !context[0].Endpoints?.docker?.Host?.startsWith("unix://"))
    throw new Error("Select a local Docker context.");
  run(["info", "--format", "{{.ServerVersion}}"], { quiet: true });
}
const composeArgs = [
  "compose",
  "--project-directory",
  root,
  "--env-file",
  envFile,
  "-p",
  ID,
  "-f",
  resolve(root, "compose.hosted.yml"),
];
function compose(args, options) {
  return run([...composeArgs, ...args], options);
}
function stopped() {
  compose(["stop", "gateway", "api"]);
}
function started() {
  compose(["up", "-d", "--no-build", "--wait", "--wait-timeout", "90", "api", "gateway"]);
  copyFileSync(envFile, resolve(directory, "deployed.env"));
  chmodSync(resolve(directory, "deployed.env"), 0o600);
}
function fileOperation(file, args, input = false) {
  const fd = openSync(file, input ? "r" : "wx", 0o600);
  try {
    compose(args, input ? { input: fd } : { output: fd });
  } finally {
    closeSync(fd);
  }
}
const checksum = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
function snapshot(values) {
  const id =
    new Date().toISOString().replace(/[-:.TZ]/g, "") + "-" + randomBytes(3).toString("hex");
  const dir = resolve(directory, "backups", id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  fileOperation(resolve(dir, "database.dump"), [
    "exec",
    "-T",
    "demo-db",
    "pg_dump",
    "-U",
    "pos_demo_owner",
    "-d",
    DATABASE,
    "-Fc",
  ]);
  fileOperation(resolve(dir, "uploads.tar.gz"), [
    "run",
    "--rm",
    "-T",
    "--no-deps",
    "--entrypoint",
    "node",
    "tools",
    "scripts/hosting/files.mjs",
    "backup",
  ]);
  const deployedFile = resolve(directory, "deployed.env");
  const source = existsSync(deployedFile) ? deployedFile : envFile;
  const deployed = validate(parse(readFileSync(source)));
  copyFileSync(source, resolve(dir, "compose.env"));
  chmodSync(resolve(dir, "compose.env"), 0o600);
  writeFileSync(
    resolve(dir, "manifest.json"),
    JSON.stringify(
      {
        owner: ID,
        database: DATABASE,
        release: deployed.RELEASE_TAG,
        files: Object.fromEntries(
          ["database.dump", "uploads.tar.gz", "compose.env"].map((name) => [
            name,
            checksum(resolve(dir, name)),
          ]),
        ),
      },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  console.log(`Demo-only backup: .local/hosting/backups/${id}`);
  return id;
}
function backupManifest(id) {
  if (!/^[0-9]{14,20}-[a-f0-9]{6}$/.test(id || ""))
    throw new Error("Use the generated backup folder name.");
  const dir = resolve(directory, "backups", id);
  const manifest = JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8"));
  if (manifest.owner !== ID || manifest.database !== DATABASE)
    throw new Error("Backup ownership mismatch.");
  for (const name of ["database.dump", "uploads.tar.gz", "compose.env"])
    if (manifest.files[name] !== checksum(resolve(dir, name)))
      throw new Error("Backup checksum mismatch.");
  return { dir, values: validate(parse(readFileSync(resolve(dir, "compose.env")))) };
}
export async function main(args = process.argv.slice(2)) {
  const [action, ...rest] = args;
  const option = (key) => rest.find((arg) => arg.startsWith(`--${key}=`))?.slice(key.length + 3);
  if (action === "setup") {
    const values = configuration(option("hostname"), option("port") || "5188");
    validate(values);
    if (existsSync(envFile))
      throw new Error("Hosted configuration exists; refusing to overwrite credentials.");
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(
      envFile,
      Object.entries(values)
        .map(([k, v]) => `${k}=${v}\n`)
        .join(""),
      { flag: "wx", mode: 0o600 },
    );
    for (const tls of [false, true])
      writeFileSync(
        resolve(directory, tls ? "nginx-https.conf" : "nginx-bootstrap.conf"),
        nginxConfig(values, tls),
        { flag: "wx", mode: 0o600 },
      );
    writeFileSync(
      resolve(directory, "access.txt"),
      `Demo URL: https://${values.DEMO_HOSTNAME}\nAccess password: ${values.DEMO_ACCESS_PASSWORD}\nShared fictional shop; POS sample accounts are shown after this gate.\n`,
      { flag: "wx", mode: 0o600 },
    );
    console.log(
      "Generated private hosted configuration, access.txt and Nginx bootstrap/HTTPS files under .local/hosting. No credentials printed.",
    );
    return;
  }
  const values = load();
  if (action === "check") {
    console.log(
      `Hosted target verified: https://${values.DEMO_HOSTNAME}; project ${ID}; dedicated database ${DATABASE}; loopback port ${values.DEMO_HTTP_PORT}.`,
    );
    return;
  }
  if (
    !["build", "up", "update", "stop", "status", "logs", "backup", "reset", "restore"].includes(
      action,
    )
  )
    throw new Error(
      "Choose setup, check, build, up, update, stop, status, logs, backup, reset or restore.",
    );
  if (["reset", "restore"].includes(action) && option("confirm") !== DATABASE)
    throw new Error(`Requires --confirm=${DATABASE}`);
  const deployedFile = resolve(directory, "deployed.env");
  const deployed = existsSync(deployedFile) ? validate(parse(readFileSync(deployedFile))) : null;
  if (
    ["up", "backup", "reset"].includes(action) &&
    deployed &&
    deployed.RELEASE_TAG !== values.RELEASE_TAG
  )
    throw new Error(
      "A new release is built but not deployed. Use hosting:update before backup/reset/restart.",
    );
  const restore = action === "restore" ? backupManifest(option("backup")) : null;
  if (
    restore &&
    ["DEMO_HOSTNAME", "DEMO_DB_PASSWORD", "DEMO_DB_OWNER_PASSWORD"].some(
      (key) => restore.values[key] !== values[key],
    )
  )
    throw new Error("Restore requires the original demo hostname and database credentials.");
  const lockPath = resolve(directory, "operation.lock");
  let lock;
  try {
    lock = openSync(lockPath, "wx", 0o600);
  } catch {
    throw new Error(
      "Another hosting operation or a stale operation.lock exists. Check the recorded PID before recovery.",
    );
  }
  writeFileSync(lock, String(process.pid));
  try {
    localDocker();
    // Validate Compose without rendering its interpolated secrets to the terminal.
    compose(["config", "--quiet"]);
    if (action === "build") {
      const release = `demo-${new Date().toISOString().replace(/[-:.TZ]/g, "")}-${randomBytes(3).toString("hex")}`;
      const next = { ...values, RELEASE_TAG: release };
      writeFileSync(
        envFile,
        Object.entries(next)
          .map(([k, v]) => `${k}=${v}\n`)
          .join(""),
        { mode: 0o600 },
      );
      compose([
        "--profile",
        "maintenance",
        "build",
        "--pull",
        "--no-cache",
        "demo-db",
        "api",
        "gateway",
        "tools",
      ]);
      return;
    }
    if (action === "stop") return stopped();
    if (action === "status") return compose(["ps"]);
    if (action === "logs") return compose(["logs", "--tail", "80", "api", "gateway"]);
    if (action === "up") {
      const running = compose(["ps", "--status", "running", "--services"], { quiet: true });
      if (/^(api|gateway)$/m.test(running))
        throw new Error("Demo is running. Use update, or stop before up.");
    }
    if (["up", "update"].includes(action)) {
      if (action === "update") {
        stopped();
        snapshot(values);
      }
      compose(["up", "-d", "--wait", "--wait-timeout", "90", "demo-db"]);
      compose(["run", "--rm", "-T", "--no-deps", "tools", "init"]);
      return started();
    }
    stopped();
    if (action === "backup") {
      snapshot(values);
      return started();
    }
    if (action === "reset") {
      snapshot(values);
      compose(["run", "--rm", "-T", "--no-deps", "tools", "reset", `--confirm=${DATABASE}`]);
      return started();
    }
    if (action === "restore") {
      snapshot(values);
      // Old release tools must still be retained. Never downgrade a schema by just changing images.
      fileOperation(
        resolve(restore.dir, "database.dump"),
        [
          "exec",
          "-T",
          "demo-db",
          "pg_restore",
          "--exit-on-error",
          "--clean",
          "--if-exists",
          "-U",
          "pos_demo_owner",
          "-d",
          DATABASE,
        ],
        true,
      );
      fileOperation(
        resolve(restore.dir, "uploads.tar.gz"),
        [
          "run",
          "--rm",
          "-T",
          "--no-deps",
          "--entrypoint",
          "node",
          "tools",
          "scripts/hosting/files.mjs",
          "restore",
        ],
        true,
      );
      copyFileSync(resolve(restore.dir, "compose.env"), envFile);
      chmodSync(envFile, 0o600);
      return started();
    }
  } finally {
    closeSync(lock);
    unlinkSync(lockPath);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href)
  main().catch((error) => {
    console.error(
      error instanceof Error ? error.message : "Hosting command failed; details withheld.",
    );
    process.exitCode = 1;
  });
