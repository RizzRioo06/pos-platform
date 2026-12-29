// Settlement currency in provider format. Receipts display its ISO code.
export const SETTLEMENT_CURRENCY = "thb";

// Shop defaults are independent of the software product's identity.
export const DEFAULT_SHOP_PROFILE = {
  id: "shop",
  name: "Your shop",
  logoUrl: null,
  storefrontPreset: "SHOP",
  brandColor: null,
  accentColor: null,
  heroImageUrl: null,
  heroTitle: null,
  heroSubtitle: null,
  heroDescription: null,
  heroButtonLabel: null,
  address: null,
  phone: null,
  email: null,
  websiteUrl: null,
  taxId: null,
  wifiSsid: null,
  wifiPassword: null,
  mapLink: null,
  facebookLink: null,
  lineId: null,
  receiptHeader: null,
  receiptFooter: null,
  publishGuestWifi: false,
  showPublicPrices: true,
};

// Presets seed editable values. They never hide features or change existing menu items.
export const DEFAULT_WORKFLOW_PREFERENCES = {
  stockedProductDefault: false,
  tableOrdering: true,
  automaticKitchen: true,
  printReceiptByDefault: true,
  acceptCash: true,
  acceptPromptPay: true,
} as const;
const standardHours = { opensAt: "05:00", closesAt: "21:00" } as const;
export const ORDERING_PRESETS = {
  tableService: {
    ...DEFAULT_WORKFLOW_PREFERENCES,
    defaultOrderType: "DINE_IN",
    defaultDeliveryFee: 10,
    defaultBoxFee: 5,
    ...standardHours,
  },
  counterService: {
    ...DEFAULT_WORKFLOW_PREFERENCES,
    stockedProductDefault: true,
    tableOrdering: false,
    automaticKitchen: false,
    printReceiptByDefault: false,
    defaultOrderType: "TAKEAWAY",
    defaultDeliveryFee: 0,
    defaultBoxFee: 0,
    ...standardHours,
  },
} as const;
export const DEFAULT_ORDERING = ORDERING_PRESETS.tableService;

// A suggestion changes only how a new sale and a new catalog draft start.
// Opening hours, fees, receipt preference and accepted tenders stay with the operator.
const counter = {
  defaultOrderType: "TAKEAWAY",
  tableOrdering: false,
  automaticKitchen: true,
  stockedProductDefault: false,
} as const;
export const WORKFLOW_SUGGESTIONS = {
  restaurant: { ...counter, defaultOrderType: "DINE_IN", tableOrdering: true },
  cafe: counter,
  retail: { ...counter, automaticKitchen: false, stockedProductDefault: true },
  mixed: { ...counter, tableOrdering: true },
} as const;
