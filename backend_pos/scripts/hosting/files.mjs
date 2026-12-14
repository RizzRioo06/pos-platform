import { lstat, readdir, readFile, rename, rm, mkdtemp } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { readDeployment } = require("../../dist/src/config/deployment.js");
const { assertDemoTarget, DEMO_OWNER } = require("../../dist/src/demo/target.js");
const config = readDeployment(process.env);
const { database } = assertDemoTarget(config);
if (!config.DEMO_HOSTED) throw new Error("Hosted target required.");
async function validate(root) {
  if (!(await lstat(root)).isDirectory() || (await lstat(root)).isSymbolicLink())
    throw new Error("Invalid upload root.");
  const marker = JSON.parse(await readFile(join(root, ".demo-owner.json"), "utf8"));
  if (marker.owner !== DEMO_OWNER || marker.database !== database)
    throw new Error("Upload ownership mismatch.");
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || (!entry.isFile() && !entry.isDirectory()))
        throw new Error("Unsupported upload entry.");
      if (entry.isDirectory()) await walk(join(dir, entry.name));
    }
  }
  await walk(root);
}
function tar(args) {
  return new Promise((done, reject) => {
    const child = spawn("tar", args, { stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? done() : reject(new Error("Upload archive failed."))));
  });
}
try {
  if (process.argv[2] === "backup") {
    await validate(config.UPLOAD_DIR);
    await tar(["-czf", "-", "-C", "/app/demo", "uploads"]);
  } else if (process.argv[2] === "restore") {
    // Only the operator's checksum-verified, privately held backup is accepted by the host script.
    await validate(config.UPLOAD_DIR);
    const stage = await mkdtemp("/app/demo/.restore-");
    await tar(["-xzf", "-", "--no-same-owner", "-C", stage]);
    await validate(join(stage, "uploads"));
    const old = `/app/demo/.before-restore-${Date.now()}`;
    await rename(config.UPLOAD_DIR, old);
    await rename(join(stage, "uploads"), config.UPLOAD_DIR);
    await rm(stage, { recursive: true });
    await rm(old, { recursive: true });
  } else throw new Error("Unknown file action.");
} catch {
  console.error(
    "Hosted upload backup/restore refused. Verify ownership and archive; details withheld.",
  );
  process.exitCode = 1;
}
