export type LanguageCode = "EN" | "TH" | "MM";

export interface DashboardSummary {
  todayRevenue: number;
  todayOrders: number;
  pendingOrders: number;
  lowStockCount: number;
}

export interface DashboardStatistic {
  date: string;
  revenue: number;
  orders: number;
}

export interface RecentOrder {
  id: string;
  customer: string;
  itemsSummary: string;
  amount: number;
  status: string;
  createdAt?: string;
}

export interface Category {
  id: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  description?: string | null;
  isActive?: boolean;
  orderIndex?: number;
}

export interface RestaurantTable {
  id: string;
  name: string;
  isActive: boolean;
  availabilityMode: "AUTO" | "MANUAL_OPEN" | "MANUAL_CLOSED";
  availabilitySource: "AUTO" | "MANUAL";
  schedule?: {
    openHour: number;
    closeHour: number;
    timeZone: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface MenuItem {
  id: string;
  categoryId: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  descriptionEn?: string | null;
  descriptionMy?: string | null;
  descriptionTh?: string | null;
  price: number;
  boxFeeEnabled?: boolean;
  boxFee?: number;
  imageUrl?: string | null;
  isAvailable: boolean;
  isActive?: boolean;
  orderIndex?: number;
  allowAddOns?: boolean;
  allowModifiers?: boolean;
  hasActiveAddOns?: boolean;
  hasActiveModifiers?: boolean;
  category?: Category;
  hasStockTracking?: boolean;
  stock?: number | null;
  initialStock?: number | null;
  isDailyItem?: boolean;
  addOns?: MenuItemAddOnAssignment[];
  modifierGroups?: MenuItemModifierAssignment[];
}

export interface AddOn {
  id: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  price: number;
  isActive?: boolean;
  orderIndex?: number;
}

export interface ModifierOption {
  id: string;
  modifierGroupId: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  extraPrice: number;
  orderIndex?: number;
  isActive?: boolean;
}

export interface ModifierGroup {
  id: string;
  nameEn: string;
  nameMy: string;
  nameTh: string;
  isActive?: boolean;
  orderIndex?: number;
  options?: ModifierOption[];
}

export interface MenuItemAddOnAssignment {
  menuItemId: string;
  addOnId: string;
  addOn: AddOn;
}

export interface MenuItemModifierAssignment {
  menuItemId: string;
  modifierGroupId: string;
  minSelection?: number;
  maxSelection?: number;
  defaultModifierOptionId?: string | null;
  defaultModifierOption?: ModifierOption | null;
  modifierGroup: ModifierGroup;
}

export type OrderStatus = "OPEN" | "PENDING" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED";

export type PaymentStatus = "UNPAID" | "PAID" | "REFUNDED" | "PENDING" | "CONFIRMED" | "FAILED";

export interface OrderItemAddOn {
  id?: string;
  addOnId?: string;
  price?: number;
  addOn?: AddOn;
}

export interface OrderItemModifier {
  id?: string;
  modifierOptionId?: string;
  extraPrice?: number;
  modifierOption?: ModifierOption & {
    modifierGroup?: ModifierGroup;
  };
}

export interface OrderItem {
  id?: string;
  menuItemId?: string;
  menuItem?: MenuItem;
  status?: "ACTIVE" | "CANCELLED" | string;
  manualName?: string | null;
  manualReason?: string | null;
  manualPrintToKitchen?: boolean;
  name?: string;
  nameMy?: string;
  nameTh?: string;
  quantity: number;
  unitPrice?: number;
  addOnTotal?: number;
  modifierTotal?: number;
  boxFeeTotal?: number;
  lineTotal?: number;
  customerNote?: string | null;
  options?: string;
  addOns?: OrderItemAddOn[];
  modifiers?: OrderItemModifier[];
}

export interface Order {
  id: string;
  code?: string;
  orderNumber?: string;
  customerName?: string;
  orderNote?: string | null;
  tableName?: string;
  tableId?: string | null;
  table?: RestaurantTable | null;
  tableNumber?: string;
  deliveryAddress?: string | null;
  deliverySessionId?: string | null;
  deliverySessionCode?: string | null;
  type?: "DINE_IN" | "TAKEAWAY" | string;
  orderType?: "DINE_IN" | "TAKEAWAY" | "DELIVERY" | string;
  items?: OrderItem[];
  totalAmount?: number;
  grandTotal?: number;
  subtotal?: number;
  deliveryFee?: number;
  status?: OrderStatus | string;
  paymentStatus?: PaymentStatus | string;
  paymentMethod?: string;
  receivedAmount?: number | null;
  changeAmount?: number | null;
  paidAt?: string | null;
  createdAt?: string;
}

export interface InventoryItem {
  id: string | number;
  name: string;
  name_mm?: string;
  current_stock: number;
  minimum_stock: number;
  unit: string;
  is_active?: boolean;
  updated_at?: string;
}

export interface DailyUsageItem {
  ingredient_id: number;
  name: string;
  unit: string;
  quantity: number;
}

export interface StaffConsumptionReportRow {
  date: string;
  menuItemId: string;
  menuItem: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface InventoryTransaction {
  id: number;
  ingredient_id: number;
  type: "RESTOCK" | "USED" | "WASTE";
  quantity: number;
  previous_stock: number;
  new_stock: number;
  notes?: string | null;
  created_at: string;
}

export interface InventoryBatch {
  id: number;
  ingredient_id: number;
  ingredient?: {
    name?: string;
    name_mm?: string;
  } | null;
  original_quantity: number;
  remaining_quantity: number;
  unit_cost: number;
  total_cost: number;
  purchased_at: string;
  created_at?: string;
}

export interface InventoryBatchUsage {
  id: number;
  inventory_batch_id: number;
  inventory_transaction_id: number;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  created_at: string;
  inventoryBatch?: InventoryBatch | null;
  inventoryTransaction?: {
    id: number;
    type: "RESTOCK" | "USED" | "WASTE";
    created_at: string;
  } | null;
}

export interface RecipeIngredient {
  ingredientId: number;
  ingredientName: string;
  unit: string;
  quantity: number;
}

export interface RecipeDefinition {
  menuId: string;
  ingredients: RecipeIngredient[];
}

export interface Expense {
  id: string | number;
  title: string;
  amount: number;
  type: "INVENTORY" | "OTHER";
  ingredient_id?: number | null;
  ingredient?: {
    name_mm?: string;
    name?: string;
  } | null;
  inventory_transaction_id?: number | null;
  inventory_batch_id?: number | null;
  inventory_transaction?: {
    quantity: number;
  } | null;
  notes?: string | null;
  expense_date: string;
}

export interface ReportSummary {
  revenue: number;
  cash_sales: number;
  bank_sales: number;
  cash_percentage: number;
  bank_percentage: number;
  expenses: number;
  profit: number;
  total_orders: number;
  avg_order_value: number;
}

export interface TopItemReport {
  rank: number;
  product: string;
  units_sold: number;
  revenue: number;
}

export interface SalesTrendPoint {
  date: string;
  revenue: number;
}

export interface HourlySalesPoint {
  hour: string;
  sales: number;
}

export interface MenuItemDetails extends MenuItem {
  assignedAddOns?: AddOn[];
  assignedModifierGroups?: MenuItemModifierAssignment[];
}

export type DishAdjustmentReason = "STAFF_CONSUMPTION";

export interface DishAdjustment {
  id: string;
  menuItemId: string;
  quantity: number;
  reason: DishAdjustmentReason;
  createdAt: string;
  menuItem: Pick<
    MenuItem,
    "id" | "nameEn" | "nameMy" | "nameTh" | "price" | "hasStockTracking" | "stock"
  >;
}

export interface ExpenseDetailRow {
  date: string;
  name: string;
  amount: number;
}

export interface ExpensesDetail {
  inventory: ExpenseDetailRow[];
  other: ExpenseDetailRow[];
}

export interface DailySalesPoint {
  date: string;
  cash: number;
  bank: number;
  total: number;
}
