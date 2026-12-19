import type {
  KitchenName,
  KitchenTicket,
  KitchenStatus,
  KitchenAction,
} from "../../api/kitchenApi";
export type KitchenLanguage = "EN" | "MM" | "TH";
export const kitchenName = (name: KitchenName, language: KitchenLanguage) =>
  (language === "MM" ? name.nameMy : language === "TH" ? name.nameTh : name.nameEn) || name.nameEn;
export const elapsedLabel = (createdAt: string, now: number) => {
  const minutes = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 60000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};
export const ticketActions = (
  ticket: Pick<KitchenTicket, "status" | "cancellationPending">,
): { action: KitchenAction; label: string; secondary?: boolean }[] => {
  if (ticket.cancellationPending)
    return [{ action: "ACKNOWLEDGE", label: "Acknowledge cancellation" }];
  const actions: Record<
    KitchenStatus,
    { action: KitchenAction; label: string; secondary?: boolean }[]
  > = {
    NEW: [{ action: "PREPARING", label: "Start preparing" }],
    PREPARING: [
      { action: "READY", label: "Mark ready" },
      { action: "NEW", label: "Back to new", secondary: true },
    ],
    READY: [
      { action: "SERVED", label: "Handed over" },
      { action: "PREPARING", label: "Back to preparing", secondary: true },
    ],
    SERVED: [{ action: "READY", label: "Recall to ready", secondary: true }],
    CANCELLED: [],
  };
  return actions[ticket.status];
};
