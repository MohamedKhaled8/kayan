import { ShoppingBag, Receipt, CheckCircle2, Clock3 } from "lucide-react";
import { useCart } from "@/lib/cart-store";
import { useOrders } from "@/lib/order-store";
import { formatPrice } from "@/lib/products";
import { useMemo, useState, useEffect } from "react";
import { cn } from "@/lib/utils";
import { useNavigate } from "@tanstack/react-router";

export function CartFloatingButton() {
  const [cartBump, setCartBump] = useState(false);
  const { totalItems, totalPrice, tableNumber } = useCart();
  const { orders } = useOrders();
  const navigate = useNavigate();

  useEffect(() => {
    const handleBump = () => {
      setCartBump(true);
      setTimeout(() => setCartBump(false), 500);
    };
    window.addEventListener("kayan:cart_bump", handleBump);
    return () => window.removeEventListener("kayan:cart_bump", handleBump);
  }, []);

  const activeTableOrders = useMemo(() => {
    if (!tableNumber) return [];
    return orders.filter(
      (o) => Number(o.tableNumber) === Number(tableNumber) && o.status !== "done"
    );
  }, [orders, tableNumber]);

  // Grand total of active orders for this table
  const activeOrdersTotal = useMemo(() => {
    return activeTableOrders.reduce((sum, o) => sum + o.totalPrice, 0);
  }, [activeTableOrders]);

  const hasApprovedOrder = activeTableOrders.some((o) => o.status === "approved");
  const hasPendingOrder = activeTableOrders.some((o) => o.status === "pending");

  // Dynamic notification badge count: cart items + active orders
  const totalBadgeCount = totalItems + activeTableOrders.length;

  // Show if either cart has items or table has active orders
  const shouldShow = totalItems > 0 || activeTableOrders.length > 0;
  if (!shouldShow) return null;

  const handleClick = () => {
    navigate({ to: "/cart" });
  };

  return (
    <div className="fixed bottom-5 left-5 z-40 animate-in fade-in slide-in-from-bottom-5 duration-300">
      <button
        type="button"
        data-cart-target="floating"
        onClick={handleClick}
        className={cn(
          "group relative flex items-center gap-3.5 rounded-2xl px-4 py-3 shadow-[0_12px_35px_rgba(0,0,0,0.6)] backdrop-blur-xl transition-all duration-300 hover:scale-105 active:scale-95 cursor-pointer border",
          cartBump && "animate-cart-bounce ring-2 ring-[#DFBA73] scale-110",
          hasApprovedOrder
            ? "bg-gradient-to-r from-[#0d1f14] via-[#0B0705] to-[#140D09] border-emerald-500/60 shadow-emerald-950/40 text-white"
            : "bg-gradient-to-r from-[#170F0A] via-[#0B0705] to-[#140D09] border-[#DFBA73]/50 text-[#F5EFE6] shadow-[#DFBA73]/15"
        )}
      >
        {/* Glowing pulse ring if approved or pending */}
        {hasApprovedOrder && (
          <span className="absolute -top-1 -right-1 flex size-3">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex size-3 rounded-full bg-emerald-500" />
          </span>
        )}

        {/* Icon with Dynamic Counter Badge */}
        <div className="relative flex size-10 items-center justify-center rounded-xl bg-gradient-to-br from-[#DFBA73] to-[#cba358] text-[#0B0705] shadow-md transition-transform group-hover:scale-110">
          {totalItems > 0 ? (
            <ShoppingBag className="size-5" />
          ) : (
            <Receipt className="size-5" />
          )}

          {/* Dynamic badge that increases/decreases */}
          {totalBadgeCount > 0 && (
            <span
              className={cn(
                "absolute -top-2 -right-2 flex min-w-[20px] h-5 items-center justify-center rounded-full px-1 text-[0.68rem] font-black text-white shadow-lg transition-all duration-300",
                hasApprovedOrder
                  ? "bg-emerald-600 border border-emerald-300 animate-pulse"
                  : "bg-gradient-to-r from-red-600 to-amber-600 border border-red-400"
              )}
            >
              {totalBadgeCount}
            </span>
          )}
        </div>

        {/* Text & Bill Information */}
        <div className="text-right flex flex-col items-start pr-0.5">
          {totalItems > 0 ? (
            <>
              <div className="flex items-center gap-1.5">
                <span className="text-[0.68rem] text-[#BFB096] font-medium leading-none">
                  السلة {tableNumber ? `(طاولة #${tableNumber})` : ""}
                </span>
                {activeTableOrders.length > 0 && (
                  <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.2 text-[0.6rem] font-bold text-emerald-400">
                    +{activeTableOrders.length} طلب نشط
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1">
                <span className="font-display text-sm sm:text-base font-black text-[#DFBA73] leading-none tabular-nums">
                  {formatPrice(totalPrice)}
                </span>
                {activeOrdersTotal > 0 && (
                  <span className="text-[0.68rem] text-[#BFB096]/70 leading-none">
                    (حساب الطاولة: {formatPrice(activeOrdersTotal + totalPrice)})
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1 text-[0.68rem] font-bold leading-none">
                {hasApprovedOrder ? (
                  <span className="flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="size-3 shrink-0" />
                    تمت موافقة الإدارة ✓
                  </span>
                ) : hasPendingOrder ? (
                  <span className="flex items-center gap-1 text-amber-400">
                    <Clock3 className="size-3 shrink-0 animate-spin" />
                    قيد انتظار الموافقة
                  </span>
                ) : (
                  <span className="text-[#BFB096]">متابعة الحساب والطلبات</span>
                )}
              </div>

              <div className="flex items-center gap-2 mt-1">
                <span className="font-display text-sm sm:text-base font-black text-[#DFBA73] leading-none tabular-nums">
                  {formatPrice(activeOrdersTotal)}
                </span>
                <span className="text-[0.68rem] text-[#F5EFE6]/80 leading-none">
                  طاولة #{tableNumber}
                </span>
              </div>
            </>
          )}
        </div>
      </button>
    </div>
  );
}
