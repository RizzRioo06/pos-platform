import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import net from "node:net";
import { readFile, readdir, mkdir, rm, lstat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  HOME,
  BACKEND,
  OWNER,
  resource,
  token,
  hash,
  matches,
  atomicJson,
  ownedHome,
  noSymlink,
  requireBackend,
} from "./config.mjs";
import { launcher, workspaceGateway } from "./web.mjs";

const { Client } = requireBackend("pg");
const CLUSTER_LOCK = 1950448126;
const exists = async (file) => {
  try {
    return await lstat(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};
export const active = (record, now = Date.now()) =>
  record.status === "active" && now < Math.min(record.idleExpiresAt, record.hardExpiresAt);
export class VisitorError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export class VisitorManager {
  constructor(config) {
    // No provider or directory override: this implementation can operate only on its owned local cluster.
    const u = new URL(config.databaseUrl);
    if (
      u.hostname !== "127.0.0.1" ||
      u.port !== "55435" ||
      u.pathname !== "/pos_visitor_control" ||
      u.username !== "pos_allocator" ||
      !/^[a-f0-9]{64}$/.test(u.password) ||
      u.protocol !== "postgresql:" ||
      u.search ||
      u.hash
    )
      throw new Error("Refusing visitor cluster target.");
    if (
      !Number.isInteger(config.capacity) ||
      config.capacity < 1 ||
      config.capacity > 4 ||
      ![config.idleMs, config.hardMs, config.cleanupMs].every((v) => Number.isFinite(v) && v > 0)
    )
      throw new Error("Invalid visitor limits.");
    this.config = config;
    this.records = new Map();
    this.children = new Map();
    this.gateways = new Map();
    this.leaseWrites = new Map();
    this.queue = Promise.resolve();
    this.closing = false;
  }
  serial(action) {
    const result = this.queue.then(action);
    this.queue = result.catch(() => {});
    return result;
  }
  recordPath(id) {
    resource(id);
    return join(HOME, "records", `${id}.json`);
  }
  async save(record) {
    await atomicJson(this.recordPath(record.id), record);
  }
  async writeLease(record) {
    const work = (this.leaseWrites.get(record.id) || Promise.resolve())
      .catch(() => {})
      .then(async () => {
        const file = join(resource(record.id).directory, "lease.json");
        await atomicJson(file, {
          owner: OWNER,
          id: record.id,
          status: record.status,
          gatewayHash: hash(record.gatewaySecret),
          idleExpiresAt: record.idleExpiresAt,
          hardExpiresAt: record.hardExpiresAt,
          managerUntil: Date.now() + 12000,
        });
      });
    this.leaseWrites.set(record.id, work);
    return work;
  }
  validate(record, id) {
    resource(id);
    if (
      record.id !== id ||
      record.owner !== OWNER ||
      !Number.isInteger(record.slot) ||
      record.slot < 0 ||
      record.slot > 3 ||
      ![
        record.nonce,
        record.databasePassword,
        record.jwtSecret,
        record.gatewaySecret,
        record.ownerHash,
      ].every((s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s)) ||
      ![record.createdAt, record.idleExpiresAt, record.hardExpiresAt].every(Number.isFinite)
    )
      throw new Error("Visitor journal requires ownership review.");
  }
  environment(record) {
    this.validate(record, record.id);
    const { database, role, directory } = resource(record.id);
    const origin = `http://127.0.0.1:${5200 + record.slot}`;
    const inherited = Object.fromEntries(
      ["PATH", "HOME", "TMPDIR", "LANG", "TZ"]
        .filter((key) => process.env[key])
        .map((key) => [key, process.env[key]]),
    );
    return {
      ...inherited,
      NODE_ENV: "development",
      DEMO_MODE: "true",
      DEMO_WORKSPACE_ID: record.id,
      DEMO_GATEWAY_SECRET: record.gatewaySecret,
      DEMO_LEASE_FILE: join(directory, "lease.json"),
      DEPLOYMENT_ID: `visitor-${record.id}`,
      HOST: "127.0.0.1",
      PORT: String(4200 + record.slot),
      DATABASE_URL: `postgresql://${role}:${record.databasePassword}@127.0.0.1:55435/${database}`,
      JWT_SECRET: record.jwtSecret,
      PUBLIC_BASE_URL: origin,
      QR_BASE_URL: origin,
      CORS_ORIGIN: origin,
      UPLOAD_DIR: join(directory, "uploads"),
      REDIS_URL: "",
      TRUST_PROXY: "false",
      SHOP_TIME_ZONE: "Asia/Bangkok",
    };
  }
  async command(record, args) {
    const child = spawn(process.execPath, args, {
      cwd: BACKEND,
      env: this.environment(record),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let diagnostic = "";
    const capture = (chunk) => {
      if (diagnostic.length < 16384) diagnostic += chunk;
    };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    this.operation = child;
    try {
      await new Promise((done, reject) => {
        const timeout = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error("Visitor provisioning timed out."));
        }, 90000);
        child.once("error", () => {
          clearTimeout(timeout);
          reject(new Error("Visitor provisioning could not start."));
        });
        child.once("exit", (code) => {
          clearTimeout(timeout);
          code === 0
            ? done()
            : reject(new Error("Visitor provisioning failed.", { cause: new Error(diagnostic) }));
        });
      });
    } finally {
      this.operation = null;
    }
  }
  async start({ timers = true } = {}) {
    await ownedHome();
    await noSymlink(join(HOME, "records"));
    await noSymlink(join(HOME, "workspaces"));
    await readFile(join(HOME, "web/index.html"));
    await readFile(join(BACKEND, "dist/src/server.js"));
    this.db = new Client({ connectionString: this.config.databaseUrl });
    this.db.on("error", () => {
      void this.close();
    });
    await this.db.connect();
    const locked = await this.db.query("SELECT pg_try_advisory_lock($1) AS locked", [CLUSTER_LOCK]);
    if (!locked.rows[0].locked) {
      await this.db.end();
      throw new Error("Another visitor manager is running.");
    }
    try {
      const tables = (
        await this.db.query("SELECT tablename FROM pg_tables WHERE schemaname='public'")
      ).rows;
      if (tables.length === 0) {
        await this.db.query("CREATE TABLE visitor_cluster_owner (owner text PRIMARY KEY)");
        await this.db.query("INSERT INTO visitor_cluster_owner VALUES ($1)", [OWNER]);
      } else if (tables.length !== 1 || tables[0].tablename !== "visitor_cluster_owner")
        throw new Error("Unowned visitor control database.");
      if ((await this.db.query("SELECT owner FROM visitor_cluster_owner")).rows[0]?.owner !== OWNER)
        throw new Error("Unowned visitor cluster.");
      for (const name of ["pos_visitor_control", "postgres", "template1"])
        await this.db.query(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC`);
      for (const file of await readdir(join(HOME, "records"))) {
        if (/^[a-f0-9]{32}\.json\.pending-[a-f0-9]{64}$/.test(file)) {
          const info = await lstat(join(HOME, "records", file));
          if (!info.isFile() || info.isSymbolicLink())
            throw new Error("Invalid visitor journal staging file.");
          await rm(join(HOME, "records", file));
          continue;
        }
        if (!/^[a-f0-9]{32}\.json$/.test(file))
          throw new Error("Unexpected visitor journal file; review before starting.");
        const info = await lstat(join(HOME, "records", file));
        if (!info.isFile() || info.isSymbolicLink())
          throw new Error("Invalid visitor journal file.");
        const record = JSON.parse(await readFile(join(HOME, "records", file), "utf8"));
        this.validate(record, file.slice(0, 32));
        this.records.set(record.id, record);
        record.status = "expired";
        record.reason = "Manager restarted";
        await this.save(record);
        await this.cleanup(record);
      }
      this.server = await launcher(this);
      if (timers) {
        this.timer = setInterval(() => {
          void this.sweep().catch(() => {});
        }, 1000);
        this.heartbeat = setInterval(() => {
          for (const record of this.records.values())
            if (active(record))
              void this.writeLease(record).catch(() => {
                record.status = "failed";
              });
        }, 3000);
      }
    } catch (error) {
      await this.close();
      throw error;
    }
  }
  async provision(record) {
    const { database, role, directory } = resource(record.id);
    await this.save(record); // Journal before any external resource creation.
    await mkdir(directory, { mode: 0o700 });
    await atomicJson(join(directory, ".owner.json"), {
      owner: OWNER,
      id: record.id,
      nonce: record.nonce,
    });
    await this.writeLease(record);
    const marker = JSON.stringify({ owner: OWNER, id: record.id, nonce: record.nonce });
    await this.db.query("BEGIN");
    try {
      await this.db.query(
        `CREATE ROLE ${role} LOGIN PASSWORD '${record.databasePassword}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 12`,
      );
      await this.db.query(`COMMENT ON ROLE ${role} IS '${marker}'`);
      await this.db.query(`ALTER ROLE ${role} SET statement_timeout = '8s'`);
      await this.db.query(`ALTER ROLE ${role} SET idle_in_transaction_session_timeout = '15s'`);
      await this.db.query("COMMIT");
    } catch (error) {
      await this.db.query("ROLLBACK");
      throw error;
    }
    // A crash here is recoverable using the newly owned role and database owner, before its comment exists.
    await this.db.query(`CREATE DATABASE ${database} OWNER ${role}`);
    await this.db.query("BEGIN");
    try {
      await this.db.query(`COMMENT ON DATABASE ${database} IS '${marker}'`);
      await this.db.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
      await this.db.query(`ALTER DATABASE ${database} OWNER TO pos_allocator`);
      await this.db.query(`GRANT CONNECT,TEMPORARY ON DATABASE ${database} TO ${role}`);
      await this.db.query("COMMIT");
    } catch (error) {
      await this.db.query("ROLLBACK");
      throw error;
    }
    const client = new Client({
      connectionString: this.environment(record).DATABASE_URL.replace(
        `${role}:${record.databasePassword}`,
        `pos_allocator:${new URL(this.config.databaseUrl).password}`,
      ),
    });
    await client.connect();
    try {
      await client.query(
        `REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT USAGE,CREATE ON SCHEMA public TO ${role}`,
      );
    } finally {
      await client.end();
    }
    await this.command(record, [
      join(BACKEND, "node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
    ]);
    await this.command(record, [
      "-r",
      "ts-node/register/transpile-only",
      "prisma/demo/cli.ts",
      "seed",
    ]);
  }
  async launch(record) {
    record.status = "active";
    await this.save(record);
    await this.writeLease(record);
    const child = spawn(process.execPath, ["--max-old-space-size=256", "dist/src/server.js"], {
      cwd: BACKEND,
      env: this.environment(record),
      stdio: "ignore",
    });
    this.children.set(record.id, child);
    child.on("error", () => {
      if (record.status === "active") record.status = "failed";
    });
    child.on("exit", () => {
      if (record.status === "active") record.status = "failed";
    });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (child.exitCode !== null || record.status !== "active")
        throw new Error("Workspace API startup failed.");
      try {
        const response = await fetch(`http://127.0.0.1:${4200 + record.slot}/health`, {
          headers: { "x-pos-workspace-gateway": record.gatewaySecret },
          signal: AbortSignal.timeout(500),
        });
        if (response.ok) {
          const runtime = await fetch(`http://127.0.0.1:${4200 + record.slot}/api/v1/runtime`, {
            headers: { "x-pos-workspace-gateway": record.gatewaySecret },
            signal: AbortSignal.timeout(500),
          });
          if (runtime.ok && (await runtime.json()).data?.workspace?.id === record.id) return;
        }
      } catch {
        /* Wait for this child only. */
      }
      await delay(100);
    }
    throw new Error("Workspace API readiness timed out.");
  }
  create() {
    return this.serial(async () => {
      if (this.closing) throw new VisitorError(503, "Visitor service is stopping.");
      if (this.records.size >= this.config.capacity)
        throw new VisitorError(
          429,
          "All temporary workspaces are in use. Try again after one expires.",
        );
      const slot = [0, 1, 2, 3].find((n) => ![...this.records.values()].some((r) => r.slot === n));
      const now = Date.now(),
        secret = token();
      const record = {
        owner: OWNER,
        id: randomBytes(16).toString("hex"),
        slot,
        nonce: token(),
        databasePassword: token(),
        jwtSecret: token(),
        gatewaySecret: token(),
        ownerHash: hash(secret),
        claimed: false,
        claimUntil: 0,
        createdAt: now,
        idleExpiresAt: now + this.config.idleMs,
        hardExpiresAt: now + this.config.hardMs,
        status: "provisioning",
        resets: 0,
        lastReset: 0,
      };
      this.records.set(record.id, record);
      try {
        // Reserve the origin before allocating databases, refusing occupied ports.
        this.gateways.set(record.id, await workspaceGateway(this, record));
        const probe = net.createServer();
        await new Promise((done, reject) => {
          probe.once("error", reject);
          probe.listen(4200 + slot, "127.0.0.1", () => probe.close(done));
        });
        await this.provision(record);
        await this.launch(record);
        record.claimUntil = Date.now() + 60000;
        await this.save(record);
        return { id: record.id, url: `http://127.0.0.1:${5200 + slot}/#access=${secret}` };
      } catch (error) {
        record.status = "failed";
        await this.cleanup(record);
        const failure = new VisitorError(
          503,
          "Workspace creation failed; owned resources were queued for cleanup.",
        );
        failure.cause = error;
        throw failure;
      }
    });
  }
  authorized(record, secret) {
    return active(record) && matches(secret, record.ownerHash);
  }
  claim(record, secret) {
    return this.serial(async () => {
      if (
        !active(record) ||
        record.claimed ||
        Date.now() > record.claimUntil ||
        !matches(secret, record.ownerHash)
      )
        throw new VisitorError(403, "This workspace link is unavailable or already used.");
      record.claimed = true;
      await this.save(record);
    });
  }
  activity(record, secret) {
    return this.serial(async () => {
      if (!this.authorized(record, secret)) throw new VisitorError(410, "Workspace expired.");
      record.idleExpiresAt = Math.min(record.hardExpiresAt, Date.now() + this.config.idleMs);
      await this.save(record);
      await this.writeLease(record);
    });
  }
  reset(record, secret) {
    return this.serial(async () => {
      if (!this.authorized(record, secret))
        throw new VisitorError(403, "Workspace owner session required.");
      if (record.resets >= 6 || Date.now() - record.lastReset < 30000)
        throw new VisitorError(
          429,
          "Reset is limited to six times per workspace, at least 30 seconds apart.",
        );
      record.status = "resetting";
      record.resets++;
      record.lastReset = Date.now();
      await this.save(record);
      await this.writeLease(record);
      this.gateways.get(record.id)?.disconnect();
      await this.stopChild(record);
      try {
        record.jwtSecret = token();
        record.gatewaySecret = token();
        const owner = token();
        record.ownerHash = hash(owner);
        await this.save(record);
        await this.command(record, [
          "-r",
          "ts-node/register/transpile-only",
          "prisma/demo/cli.ts",
          "reset",
          `--confirm=${resource(record.id).database}`,
        ]);
        if (Date.now() >= Math.min(record.idleExpiresAt, record.hardExpiresAt))
          throw new Error("Workspace expired during reset.");
        await this.launch(record);
        return owner;
      } catch {
        record.status = "failed";
        await this.save(record);
        await this.cleanup(record);
        throw new VisitorError(410, "Workspace reset could not finish; create a new workspace.");
      }
    });
  }
  end(record, secret) {
    return this.serial(async () => {
      if (!this.authorized(record, secret))
        throw new VisitorError(403, "Workspace owner session required.");
      return this.cleanup(record);
    });
  }
  async stopChild(record) {
    const child = this.children.get(record.id);
    if (!child || child.exitCode !== null) {
      this.children.delete(record.id);
      return;
    }
    await new Promise((done) => {
      const timer = setTimeout(() => child.kill("SIGKILL"), 4000);
      child.once("exit", () => {
        clearTimeout(timer);
        done();
      });
      child.kill("SIGTERM");
    });
    this.children.delete(record.id);
  }
  async cleanup(record) {
    record.status = "expired";
    try {
      this.validate(record, record.id);
      await ownedHome();
      await this.save(record);
      const { database, role, directory } = resource(record.id);
      const dir = await exists(directory);
      await this.stopChild(record);
      await this.gateways.get(record.id)?.close();
      this.gateways.delete(record.id);
      // Verify ALL existing ownership proofs before deleting any resource.
      if (dir) {
        await noSymlink(directory);
        const markerFile = join(directory, ".owner.json");
        const info = await lstat(markerFile);
        if (!info.isFile() || info.isSymbolicLink()) throw new Error("Unowned upload root.");
        const marker = JSON.parse(await readFile(markerFile, "utf8"));
        if (marker.owner !== OWNER || marker.id !== record.id || marker.nonce !== record.nonce)
          throw new Error("Upload ownership mismatch.");
        await this.writeLease(record);
      }
      const roleRow = (
        await this.db.query(
          "SELECT shobj_description(oid,'pg_authid') AS marker FROM pg_roles WHERE rolname=$1",
          [role],
        )
      ).rows[0];
      const dbRow = (
        await this.db.query(
          "SELECT shobj_description(d.oid,'pg_database') AS marker, r.rolname AS owner FROM pg_database d JOIN pg_roles r ON r.oid=d.datdba WHERE d.datname=$1",
          [database],
        )
      ).rows[0];
      const proof = (raw) => {
        try {
          const m = JSON.parse(raw);
          return m.owner === OWNER && m.id === record.id && m.nonce === record.nonce;
        } catch {
          return false;
        }
      };
      if (roleRow && !proof(roleRow.marker)) throw new Error("Database role ownership mismatch.");
      if (
        dbRow &&
        !(proof(dbRow.marker) && dbRow.owner === "pos_allocator") &&
        !(dbRow.marker === null && dbRow.owner === role && roleRow && proof(roleRow.marker))
      )
        throw new Error("Database ownership mismatch.");
      if (dbRow) {
        await this.db.query(
          "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid <> pg_backend_pid()",
          [database],
        );
        await this.db.query(`DROP DATABASE ${database} WITH (FORCE)`);
      }
      if (roleRow) await this.db.query(`DROP ROLE ${role}`);
      if (dir) await rm(directory, { recursive: true });
      await rm(this.recordPath(record.id), { force: true });
      this.records.delete(record.id);
      this.leaseWrites.delete(record.id);
      return true;
    } catch {
      record.status = "cleanup_failed";
      record.retryAt = Date.now() + this.config.cleanupMs;
      await this.save(record).catch(() => {});
      console.error(
        `Workspace ${record.id}: cleanup retained for ownership/retry review; values withheld.`,
      );
      return false;
    }
  }
  sweep(now = Date.now()) {
    return this.serial(async () => {
      for (const record of [...this.records.values()]) {
        if (active(record, now) && now - (record.usageCheckedAt || 0) >= 30000) {
          record.usageCheckedAt = now;
          try {
            let bytes = 0,
              count = 0;
            const walk = async (directory) => {
              for (const entry of await readdir(directory, { withFileTypes: true })) {
                if (entry.isSymbolicLink()) throw new Error("Unsafe upload entry.");
                const name = join(directory, entry.name);
                if (entry.isDirectory()) await walk(name);
                else {
                  bytes += (await lstat(name)).size;
                  count++;
                }
                if (bytes > 20 * 1024 * 1024 || count > 1000)
                  throw new Error("Upload quota exceeded.");
              }
            };
            await walk(join(resource(record.id).directory, "uploads"));
            const size = (
              await this.db.query("SELECT pg_database_size($1) AS bytes", [
                resource(record.id).database,
              ])
            ).rows[0];
            if (Number(size.bytes) > 64 * 1024 * 1024) throw new Error("Database quota exceeded.");
          } catch {
            record.status = "expired";
            record.reason = "Workspace storage limit or availability";
          }
        }
        if (!active(record, now) && (record.status !== "cleanup_failed" || now >= record.retryAt))
          await this.cleanup(record);
      }
    });
  }
  async close() {
    if (this.closing) return;
    this.closing = true;
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
    await this.serial(async () => {
      for (const record of [...this.records.values()]) await this.cleanup(record);
    });
    if (this.server) await this.server.close();
    if (this.db) await this.db.end().catch(() => {});
  }
}
