import { createContext, useContext } from "react";
import type { OrderingSettings } from "../../../api/settingsApi";

// Staff shortcuts follow operational settings. Public brand choices and access
// checks have independent owners.
export const StaffWorkflowContext = createContext<{
  settings?: OrderingSettings;
  timeZone?: string;
  settingsFailed?: boolean;
  retrySettings?: () => void;
  onSaved: (next: OrderingSettings) => void;
}>({ onSaved: () => {} });

export const useStaffWorkflow = () => useContext(StaffWorkflowContext);

export function registerTerms(
  settings?: Pick<OrderingSettings, "tableOrdering" | "automaticKitchen">,
) {
  if (settings?.tableOrdering === false && settings.automaticKitchen === false) {
    return {
      create: "New sale",
      counter: "Counter sale",
      description: "Sell to a walk-in customer",
    };
  }
  return { create: "New order", counter: "Takeaway", description: "Order for collection" };
}
