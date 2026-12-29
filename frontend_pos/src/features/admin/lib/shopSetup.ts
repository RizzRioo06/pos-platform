import type { ShopSetup } from "../../../api/settingsApi";
import { formatCurrency } from "../../../utils/format";
import { openOrdersPath } from "./orderSessions";
import { workflowLabels } from "./workflowLabels";

export interface SetupStep {
  title: string;
  detail: string;
  to: string;
  action: string;
  passed?: boolean;
}

const ordering = "/admin/settings?section=ordering";
const menu = "/admin/menu";

export function setupSteps(setup: ShopSetup) {
  const { catalog, ordering: settings, tables, kitchen, handoff } = setup;
  const existing: SetupStep[] = [];
  if (handoff?.unpaidDineIn)
    existing.push({
      title: "Unpaid table orders · " + handoff.unpaidDineIn,
      detail: "Table ordering is off. Review open orders from all shop days before collecting.",
      action: "Review table orders",
      to: openOrdersPath("table"),
    });
  if (handoff?.kitchenTickets)
    existing.push({
      title: "Kitchen screen · " + handoff.kitchenTickets,
      detail: "Finish active tickets and acknowledge outstanding cancellations.",
      action: "Review tickets",
      to: "/admin/kitchen",
    });
  if (handoff?.kitchenPrints)
    existing.push({
      title: "Unresolved kitchen prints · " + handoff.kitchenPrints,
      detail: "Check pending and accepted jobs against the printer before retrying.",
      action: "Review print queue",
      to: ordering + "&review=kitchen",
    });
  const methods = [settings.acceptCash && "Cash", settings.acceptPromptPay && "PromptPay"].filter(
    Boolean,
  );
  const hours =
    settings.opensAt === "00:00" && settings.closesAt === "00:00"
      ? "All day"
      : settings.opensAt +
        "–" +
        settings.closesAt +
        (settings.opensAt > settings.closesAt ? " overnight" : "");
  const orderType = { DINE_IN: "Dine-in", TAKEAWAY: "Counter / takeaway", DELIVERY: "Delivery" };
  const workflow = setup.workflow ? workflowLabels[setup.workflow] : "Custom";
  const checks: SetupStep[] = [
    {
      title: "Shop name",
      passed: !setup.usesDefaultName,
      detail: setup.usesDefaultName
        ? "Replace the default name on receipts and staff screens."
        : setup.name,
      to: "/admin/settings?section=profile",
      action: "Edit profile",
    },
    {
      title: "Workflow and hours",
      passed: setup.validOrdering,
      detail: setup.validOrdering
        ? [workflow, orderType[settings.defaultOrderType], hours, setup.timeZone].join(" · ")
        : "Review the opening hours, fees and default order type. Dine-in requires table ordering.",
      to: ordering,
      action: "Review defaults",
    },
    {
      title: "Staff payments",
      passed: methods.length > 0,
      detail: methods.length
        ? methods.join(" and ") +
          " · Delivery fee " +
          formatCurrency(settings.defaultDeliveryFee) +
          " · Box fee when packaging is enabled " +
          formatCurrency(settings.defaultBoxFee)
        : "Enable at least one payment method for the register.",
      to: ordering,
      action: "Review payments",
    },
    {
      title: "Catalog",
      passed: catalog.available > 0,
      detail: !catalog.categories
        ? "Create a category before adding items."
        : !catalog.active
          ? "Add items individually or import a catalog CSV."
          : catalog.available +
            " of " +
            catalog.active +
            " active items ready today. New items start as " +
            (settings.stockedProductDefault ? "stocked products." : "prepared items."),
      to: catalog.categories ? menu : "/admin/categories",
      action: !catalog.categories
        ? "Create category"
        : !catalog.active
          ? "Add items"
          : "Review items",
    },
  ];
  if (tables) {
    const configured = tables.total > tables.manualClosed;
    checks.push({
      title: "Table ordering",
      passed: configured,
      detail: !tables.total
        ? "Create a dining table for dine-in orders. Delivery links are separate."
        : !configured
          ? "All dining tables are closed manually. Open one or use automatic hours."
          : tables.openNow +
            " of " +
            tables.total +
            " dining tables open now." +
            (!tables.openNow ? " Automatic tables open during shop hours." : ""),
      to: "/admin/tables",
      action: "Manage tables",
    });
  }

  const review: SetupStep[] = [];
  function note(count: number, title: string, detail: string, action: string, to = menu) {
    if (count > 0) review.push({ title: title + " · " + count, detail, action, to });
  }
  note(
    catalog.soldOut,
    "Out of stock",
    "Check quantities before taking orders.",
    "Review stock",
    "/admin/product-stock",
  );
  note(catalog.paused, "Unavailable", "Enable items when they are ready for sale.", "Review items");
  note(catalog.missingPrice, "Missing price", "Confirm a positive selling price.", "Edit prices");
  note(
    catalog.blockedChoices,
    "Required choices unavailable",
    "Check minimum selections and active options for " + catalog.choiceExamples.join(", ") + ".",
    "Review choices",
    "/admin/customizations",
  );
  note(
    catalog.hidden,
    "Archived category",
    "Move items to an active category to sell them.",
    "Review items",
  );
  note(
    catalog.offSchedule,
    "Outside today's schedule",
    "Check the assigned days for scheduled items.",
    "Review schedule",
    "/admin/daily-specials",
  );
  note(
    catalog.limitedReturns,
    "Limited retail returns",
    "Stock tracking and a SKU are required at sale time for merchandise returns.",
    "Review tracking",
  );
  if (settings.stockedProductDefault && !settings.automaticKitchen)
    note(
      catalog.prepared,
      "Prepared items",
      "These items are still classified as prepared. They are ineligible for merchandise returns even with tickets off. Review their type before selling.",
      "Review item types",
    );
  if (kitchen && catalog.available && !catalog.prepared) {
    review.push({
      title: "Kitchen routing",
      detail:
        "Automatic tickets are on, but none of today's available items are marked for preparation.",
      action: "Review routing",
      to: ordering,
    });
  }
  const manual: SetupStep[] = [
    {
      title: "Staff access",
      detail: "Check the administrator login and create separate staff accounts if needed.",
      to: "/admin/settings?section=accounts",
      action: "Open accounts",
    },
    {
      title: "Receipts and devices",
      detail:
        (settings.printReceiptByDefault
          ? "Receipt printing is selected by default."
          : "Receipt printing is optional at payment.") +
        " Check language and print a sample on the intended device.",
      to: "/admin/settings?section=devices",
      action: "Check devices",
    },
  ];
  if (tables)
    manual.push({
      title: "Table QR codes",
      detail: "Scan a table code on a phone and verify the exact table before ordering.",
      to: "/admin/tables",
      action: "View QR codes",
    });
  if (kitchen)
    manual.push({
      title: "Kitchen handoff",
      detail:
        kitchen === "SCREEN"
          ? "Verify a prepared item reaches the kitchen screen once."
          : "Verify a prepared item prints once at the kitchen printer.",
      to: kitchen === "SCREEN" ? "/admin/kitchen" : "/admin/settings?section=devices",
      action: kitchen === "SCREEN" ? "Kitchen screen" : "Check printer",
    });
  return { checks, existing, review, manual };
}
