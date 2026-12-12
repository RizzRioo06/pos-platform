import { env } from "../config/env";

export const DEMO_LABEL = "DEMO - TEMPORARY DATA";
export const SIMULATED_PAYMENT_LABEL = "SIMULATED PAYMENT - NO MONEY MOVED";
export const demoPaymentNote = (note?: string | null) =>
  env.DEMO_MODE
    ? `${SIMULATED_PAYMENT_LABEL}${note?.trim() ? ` | ${note.trim()}` : ""}`
    : note?.trim() || null;
export const demoPrintPayload = <T extends object>(value: T) =>
  env.DEMO_MODE ? { ...value, demoMode: true } : value;
