import { Outlet } from "react-router-dom";
import { presentationStyle } from "../../shared/presentation";
import { ORDERING_SHOP } from "./publicMenu";
import { OrderingShopContext, usePublicShop } from "./usePublicShop";

// QR checkout always belongs to this deployment, even after browsing another catalog.
export function OrderingLayout() {
  const shop = usePublicShop(ORDERING_SHOP);
  return (
    <OrderingShopContext.Provider value={shop}>
      <div className="contents" style={presentationStyle(shop)}>
        <Outlet />
      </div>
    </OrderingShopContext.Provider>
  );
}
