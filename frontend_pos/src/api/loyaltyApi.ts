import type { ApiResponse } from "../types/api";
import { api } from "./client";

export type PointRule = { name: string; points: number };
export type LoyaltyProgram = {
  enabled: boolean;
  version: number;
  spendPerPoint: number;
  tiers: PointRule[];
  rewards: PointRule[];
};
export type LoyaltyEntry = {
  id: number;
  action: "EARN" | "REFUND" | "RESTORE" | "LINK" | "UNLINK" | "REDEEM" | "UNDO";
  points: number;
  createdAt: string;
  orderNumber: string | null;
  reward: string | null;
  reversed: boolean;
};
export type LoyaltyHistory = {
  program: LoyaltyProgram;
  profileActive: boolean;
  profileVersion: number;
  member: null | {
    active: boolean;
    version: number;
    joinedAt: string;
    earned: number;
    balance: number;
    tier: PointRule;
    nextTier: PointRule | null;
  };
  entries: LoyaltyEntry[];
  nextCursor: number | null;
};
export type LoyaltyAction =
  | { action: "ENROLL" | "PAUSE" | "RESUME" }
  | { action: "REDEEM"; reward: string }
  | { action: "UNDO"; entryId: number };
const base = "/api/v1/loyalty";
export async function readProgram() {
  return (await api.get<ApiResponse<LoyaltyProgram>>(base + "/program")).data.data;
}
export async function saveProgram(program: LoyaltyProgram) {
  return (await api.put<ApiResponse<LoyaltyProgram>>(base + "/program", program)).data.data;
}
export async function getLoyalty(id: string, before?: number) {
  return (
    await api.get<ApiResponse<LoyaltyHistory>>(base + "/members/" + id, { params: { before } })
  ).data.data;
}
export async function changeLoyalty(id: string, history: LoyaltyHistory, action: LoyaltyAction) {
  const body = {
    ...action,
    programVersion: history.program.version,
    memberVersion: history.member?.version ?? 0,
    profileVersion: history.profileVersion,
  };
  return (await api.post<ApiResponse<LoyaltyHistory>>(base + "/members/" + id, body)).data.data;
}
