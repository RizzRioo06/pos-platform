import { api } from "./client";
import type { ApiResponse } from "../types/api";

export interface StaffFilters {
  actorId: string;
  area: string;
  start: string;
  end: string;
}

export interface StaffActivity {
  timeZone: string;
  areas: Record<string, string>;
  accounts: Array<{ id: string; name: string; role: "ADMIN" | "WAITER" }>;
  events: Array<{
    id: string;
    actorId: string | null;
    entityType: string;
    entityId: string;
    action: string;
    itemCount?: number | null;
    adjustment?: { reason: string; from: string; to: string } | null;
    createdAt: string;
  }>;
  nextCursor: string | null;
}

export async function getStaffActivity(
  filters: StaffFilters,
  cursor: string | undefined,
  signal: AbortSignal,
) {
  const params = Object.fromEntries(
    Object.entries({ ...filters, cursor }).filter(([, value]) => !!value),
  );
  const response = await api.get<ApiResponse<StaffActivity>>("/api/v1/staff-activity", {
    params,
    signal,
  });
  return response.data.data;
}
