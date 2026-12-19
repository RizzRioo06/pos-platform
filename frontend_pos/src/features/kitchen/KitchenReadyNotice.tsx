import { Link, useLocation } from "react-router-dom";
import { useKitchenBoard } from "./useKitchenBoard";

export function KitchenReadyNotice() {
  const { board, available } = useKitchenBoard();
  const location = useLocation();
  const ready =
    board?.active.filter((ticket) => ticket.status === "READY" && !ticket.cancellationPending) ??
    [];
  if (
    !available ||
    board?.mode !== "SCREEN" ||
    !ready.length ||
    location.pathname === "/admin/kitchen"
  )
    return null;
  return (
    <Link
      to="/admin/kitchen"
      className="block border-b border-emerald-300 bg-emerald-50 px-6 py-3 font-semibold text-emerald-950"
      role="status"
    >
      Kitchen: {ready.length} {ready.length === 1 ? "ticket is" : "tickets are"} ready — open to
      confirm handover
    </Link>
  );
}
