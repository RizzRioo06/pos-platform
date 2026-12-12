import { readFileSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

export function readWorkspaceLease() {
  if (!env.DEMO_WORKSPACE_ID) return null;
  try {
    const lease = JSON.parse(readFileSync(env.DEMO_LEASE_FILE, "utf8"));
    const now = Date.now();
    if (
      lease.owner !== "pos-visitor-workspaces-v1" ||
      lease.id !== env.DEMO_WORKSPACE_ID ||
      lease.status !== "active" ||
      lease.gatewayHash !== createHash("sha256").update(env.DEMO_GATEWAY_SECRET).digest("hex") ||
      ![lease.idleExpiresAt, lease.hardExpiresAt, lease.managerUntil].every(
        (v: unknown) => typeof v === "number" && Number.isFinite(v) && v > now,
      )
    )
      return null;
    return {
      id: String(lease.id),
      idleExpiresAt: Number(lease.idleExpiresAt),
      hardExpiresAt: Number(lease.hardExpiresAt),
    };
  } catch {
    return null;
  }
}
export function workspaceActive() {
  return !env.DEMO_WORKSPACE_ID || readWorkspaceLease() !== null;
}
export function workspaceGatewayAllowed(header: unknown) {
  if (!env.DEMO_WORKSPACE_ID) return true;
  if (typeof header !== "string" || !workspaceActive()) return false;
  const actual = Buffer.from(header),
    expected = Buffer.from(env.DEMO_GATEWAY_SECRET);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
