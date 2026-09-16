import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChefHat,
  Clock3,
  PlusCircle,
  Receipt,
  UtensilsCrossed,
  X,
  Sparkles,
  Coffee,
  Edit3,
} from "lucide-react";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { useCart } from "@/lib/cart-store";
import { useOrders, type Order, type OrderStatus } from "@/lib/order-store";
import { formatPrice } from "@/lib/products";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

export const Route = createFileRoute("/cart")({
  head: () => ({
    meta: [
      { title: "فاتورة الحساب والطلبات — KAYAN CAFÉ" },
      {
        name: "description",
        content: "تابع حالة طلباتك وفاتورة حساب طاولتك في كَيان كافيه ومطعم.",
      },
      { property: "og:title", content: "فاتورة الحساب والطلبات — KAYAN CAFÉ" },
    ],
  }),
  component: CartPage,
});

// ─────────────────────────────────────────────────────────────────────────────
// Status Badges Configuration
// ─────────────────────────────────────────────────────────────────────────────

const STATUS_CONFIG: Record<
  OrderStatus,
  { label: string; bg: string; text: string; border: string; icon: typeof Clock3 }
> = {
  pending: {
    label: "قيد المراجعة",
    bg: "bg-amber-500/10",
    text: "text-amber-400",
    border: "border-amber-500/30",
    icon: Clock3,
  },
  approved: {
    label: "تمت الموافقة ✓",
    bg: "bg-emerald-500/15",
    text: "text-emerald-400",
    border: "border-emerald-500/40",
    icon: CheckCircle2,
  },
  preparing: {
    label: "جاري التحضير",
    bg: "bg-blue-500/15",
    text: "text-blue-400",
    border: "border-blue-500/30",
    icon: ChefHat,
  },
  done: {
    label: "تم التسليم ✓",
    bg: "bg-[#DFBA73]/15",
    text: "text-[#DFBA73]",
    border: "border-[#DFBA73]/35",
    icon: UtensilsCrossed,
  },
};

// 2 Minutes in milliseconds
const TWO_MINUTES_MS = 2 * 60 * 1000;

// ─────────────────────────────────────────────────────────────────────────────
// Main Page: Luxury Table Bill & Order History
// ─────────────────────────────────────────────────────────────────────────────

function CartPage() {
  const navigate = useNavigate();
  const {
    sessionId,
    tableNumber: storeTable,
    setTableNumber: storeSetTable,
    clearCart,
  } = useCart();

  const { orders } = useOrders();

  // Clear any residual unsubmitted cart items so they never linger
  useEffect(() => {
    clearCart();
  }, [clearCart]);

  // Table number state
  const [tableInput, setTableInput] = useState<string>(() => {
    if (storeTable) return String(storeTable);
    if (typeof window !== "undefined") {
      const sess = window.sessionStorage.getItem("kayan.session_table");
      if (sess) return sess;
    }
    return "";
  });

  const [isEditingTable, setIsEditingTable] = useState(false);
  const [tempTable, setTempTable] = useState("");
  const [approvalAlert, setApprovalAlert] = useState<{
    orderId: string;
    tableNumber: number;
    totalPrice: number;
  } | null>(null);

  // Sync table input if storeTable changes
  useEffect(() => {
    if (storeTable && !tableInput) {
      setTableInput(String(storeTable));
    }
  }, [storeTable, tableInput]);

  // Auto-fill table from existing session order
  useEffect(() => {
    if (!tableInput) {
      const existingOrder = orders.find(
        (o: Order) => sessionId && o.customerSessionId === sessionId
      );
      if (existingOrder?.tableNumber) {
        setTableInput(String(existingOrder.tableNumber));
        storeSetTable(existingOrder.tableNumber);
      }
    }
  }, [orders, sessionId, tableInput, storeSetTable]);

  // Real-time approval listener
  useEffect(() => {
    const handleStatusChange = (e: Event) => {
      const customEvent = e as CustomEvent<{
        id: string;
        tableNumber: number;
        status: OrderStatus;
        totalPrice?: number;
      }>;
      const detail = customEvent.detail;
      if (!detail) return;
      const currentTable = tableInput ? Number(tableInput) : null;
      if (
        detail.status === "approved" &&
        (!currentTable || Number(detail.tableNumber) === Number(currentTable))
      ) {
        setApprovalAlert({
          orderId: detail.id,
          tableNumber: detail.tableNumber,
          totalPrice: detail.totalPrice || 0,
        });
        toast.success(`🎉 تمت الموافقة على طلب طاولة #${detail.tableNumber}!`);
      }
    };
    window.addEventListener("kayan:order_status_change", handleStatusChange);
    return () => window.removeEventListener("kayan:order_status_change", handleStatusChange);
  }, [tableInput]);

  // Filter orders for this session / table
  const tableOrders = useMemo(() => {
    const currentTable = tableInput ? Number(tableInput) : null;
    if (!currentTable && !sessionId) return [];
    return orders.filter((o: Order) => {
      const matchSession = sessionId && o.customerSessionId === sessionId;
      const matchTable = currentTable && Number(o.tableNumber) === Number(currentTable);
      return matchSession || matchTable;
    });
  }, [orders, tableInput, sessionId]);

  const ordersTotal = useMemo(
    () => tableOrders.reduce((sum, o) => sum + o.totalPrice, 0),
    [tableOrders]
  );

  const totalItemCount = useMemo(
    () =>
      tableOrders.reduce(
        (sum, o) => sum + o.items.reduce((s, it) => s + it.quantity, 0),
        0
      ),
    [tableOrders]
  );

  // ───────────────────────────────────────────────────────────────────────────
  // Automatic 2-Minute Settlement Logic After All Orders Reach "done" (تم التسليم)
  // ───────────────────────────────────────────────────────────────────────────
  const allOrdersDone = useMemo(() => {
    return tableOrders.length > 0 && tableOrders.every((o) => o.status === "done");
  }, [tableOrders]);

  const doneStorageKey = useMemo(() => {
    return `kayan.table_${tableInput || "active"}_all_done_at`;
  }, [tableInput]);

  const [countdownSeconds, setCountdownSeconds] = useState<number>(0);

  useEffect(() => {
    if (!allOrdersDone) {
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(doneStorageKey);
      }
      setCountdownSeconds(0);
      return;
    }

    if (typeof window !== "undefined") {
      let doneAt = window.localStorage.getItem(doneStorageKey);
      if (!doneAt) {
        doneAt = String(Date.now());
        window.localStorage.setItem(doneStorageKey, doneAt);
      }

      const updateTimer = () => {
        const start = Number(window.localStorage.getItem(doneStorageKey) || Date.now());
        const elapsed = Date.now() - start;
        const remaining = Math.max(0, Math.ceil((TWO_MINUTES_MS - elapsed) / 1000));
        setCountdownSeconds(remaining);
      };

      updateTimer();
      const interval = setInterval(updateTimer, 1000);
      return () => clearInterval(interval);
    }
  }, [allOrdersDone, doneStorageKey]);

  const isSettled = allOrdersDone && countdownSeconds === 0;

  const handleSaveTable = () => {
    const parsed = Number(tempTable);
    if (!tempTable.trim() || isNaN(parsed) || parsed < 1) {
      toast.error("يرجى إدخال رقم طاولة صحيح");
      return;
    }
    setTableInput(String(parsed));
    storeSetTable(parsed);
    setIsEditingTable(false);
    toast.success(`تم تعيين طاولة #${parsed}`);
  };

  return (
    <div className="page-enter min-h-screen bg-[#0B0705] text-[#F5EFE6]" dir="rtl">
      <SiteHeader />

      {/* ── Real-time Approval Alert ── */}
      {approvalAlert && (
        <div className="border-b border-emerald-500/30 bg-emerald-950/60 px-4 py-3 text-right animate-in fade-in">
          <div className="mx-auto max-w-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs sm:text-sm">
              <CheckCircle2 className="size-4 shrink-0 animate-bounce" />
              <span>
                🎉 تمت موافقة الإدارة على طلب طاولة #{approvalAlert.tableNumber}!
              </span>
            </div>
            <button
              onClick={() => setApprovalAlert(null)}
              className="text-emerald-400/60 hover:text-emerald-300 shrink-0 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>
      )}

      {/* ── Main Content: Centered Luxury Guest Bill Folio ── */}
      <main className="mx-auto max-w-2xl px-4 py-6 sm:py-10">

        {/* Top Actions: Back Link & Table Indicator */}
        <div className="flex items-center justify-between gap-4 mb-6">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-bold text-[#DFBA73] hover:underline"
          >
            <ArrowRight className="size-3.5" />
            العودة لقائمة المنيو
          </Link>

          {/* Quick Table Switcher */}
          <div className="flex items-center gap-2">
            {isEditingTable ? (
              <div className="flex items-center gap-1.5 animate-in fade-in">
                <input
                  type="number"
                  min={1}
                  value={tempTable}
                  onChange={(e) => setTempTable(e.target.value)}
                  placeholder="رقم الطاولة"
                  className="w-20 h-8 rounded-lg border border-[#DFBA73]/40 bg-[#140D09] px-2 text-center text-xs text-[#F5EFE6] outline-none"
                  autoFocus
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveTable();
                    if (e.key === "Escape") setIsEditingTable(false);
                  }}
                />
                <button
                  type="button"
                  onClick={handleSaveTable}
                  className="h-8 px-2.5 rounded-lg bg-[#DFBA73] text-[#0B0705] text-xs font-bold hover:brightness-110 cursor-pointer"
                >
                  حفظ
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingTable(false)}
                  className="h-8 px-2 rounded-lg text-xs text-[#BFB096] hover:text-white cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTempTable(tableInput);
                  setIsEditingTable(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#DFBA73]/25 bg-[#140D09] px-3 py-1 text-xs text-[#DFBA73] hover:border-[#DFBA73] transition-colors cursor-pointer"
                title="تعديل رقم الطاولة"
              >
                <span>طاولة #{tableInput || "—"}</span>
                <Edit3 className="size-3 opacity-60" />
              </button>
            )}
          </div>
        </div>

        {tableOrders.length === 0 ? (
          /* Empty State */
          <div className="flex min-h-[360px] flex-col items-center justify-center rounded-3xl border border-dashed border-[#DFBA73]/20 bg-[#140D09]/40 p-8 text-center">
            <div className="flex size-16 items-center justify-center rounded-2xl bg-[#DFBA73]/10 border border-[#DFBA73]/25 mb-4 text-[#DFBA73]">
              <Coffee className="size-8" />
            </div>
            <h2 className="font-display text-lg font-bold text-[#F5EFE6]">
              لا توجد طلبات مسجلة لطاولتك حالياً
            </h2>
            <p className="mt-2 text-xs sm:text-sm text-[#BFB096] max-w-sm">
              اختر أصناف مشروباتك وحلوياتك المفضلة من المنيو واطلبها مباشرة لتظهر فاتورة حسابك وتفاصيل طلباتك هنا.
            </p>
            <Link
              to="/"
              className="mt-6 flex items-center gap-2 rounded-xl bg-[#DFBA73] px-6 py-2.5 text-xs sm:text-sm font-black text-[#0B0705] hover:brightness-110 transition-all shadow-md cursor-pointer"
            >
              <ArrowRight className="size-4" />
              تصفح قائمة المنيو واطلب الآن
            </Link>
          </div>
        ) : (
          /* ── The Luxury Guest Check Folio ── */
          <div className="relative overflow-hidden rounded-3xl border border-[#DFBA73]/30 bg-gradient-to-b from-[#180F0A] via-[#140D09] to-[#0E0906] p-6 sm:p-8 shadow-[0_20px_60px_rgba(0,0,0,0.8)] space-y-6">

            {/* Folio Brand Header with Animated Golden Shimmer */}
            <div className="text-center border-b border-[#DFBA73]/20 pb-5 space-y-1.5">
              <p className="kayan-animated-logo text-xs sm:text-sm font-black tracking-[0.25em] uppercase">
                KAYAN CAFÉ & RESTAURANT
              </p>
              <h2 className="font-display text-2xl font-bold text-[#F5EFE6]">
                فاتورة حساب الطاولة
              </h2>
              <div className="flex items-center justify-center gap-2 text-xs text-[#BFB096] pt-1">
                <span className="font-bold text-[#DFBA73]">طاولة #{tableInput}</span>
                <span>·</span>
                <span>{tableOrders.length} طلبات مسجلة</span>
                <span>·</span>
                <span>{totalItemCount} أصناف</span>
              </div>
            </div>

            {/* Orders Feed */}
            <div className="space-y-3.5">
              {tableOrders.map((order, orderIdx) => {
                const cfg = STATUS_CONFIG[order.status] ?? STATUS_CONFIG.pending;
                const StatusIcon = cfg.icon;
                const timeStr = new Date(order.createdAt).toLocaleTimeString("ar-EG", {
                  hour: "2-digit",
                  minute: "2-digit",
                });

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-white/5 bg-[#0B0705]/60 p-4 space-y-2.5 transition-all hover:border-[#DFBA73]/25"
                  >
                    {/* Order Meta Header */}
                    <div className="flex items-center justify-between text-xs border-b border-white/5 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#F5EFE6]">
                          الطلب #{orderIdx + 1}
                        </span>
                        <span className="text-[0.7rem] text-[#BFB096] font-mono">
                          ({timeStr})
                        </span>
                      </div>

                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.68rem] font-bold",
                          cfg.bg,
                          cfg.text,
                          cfg.border
                        )}
                      >
                        <StatusIcon className="size-3" />
                        {cfg.label}
                      </span>
                    </div>

                    {/* Order Items */}
                    <div className="space-y-2 pt-1">
                      {order.items.map((it, idx) => (
                        <div
                          key={idx}
                          className="flex items-start justify-between text-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#F5EFE6]">
                                {it.productName}
                              </span>
                              <span className="text-[0.68rem] font-bold text-[#DFBA73] bg-[#DFBA73]/10 border border-[#DFBA73]/20 px-1.5 py-0.5 rounded">
                                × {it.quantity}
                              </span>
                            </div>

                            {/* Note as a compact pill directly under the name */}
                            {it.notes && (
                              <div className="inline-flex items-center gap-1 text-[0.68rem] text-[#DFBA73] bg-[#DFBA73]/10 border border-[#DFBA73]/20 rounded px-2 py-0.5">
                                <Sparkles className="size-2.5 shrink-0" />
                                <span>ملاحظة: {it.notes}</span>
                              </div>
                            )}
                          </div>

                          <span className="font-display font-bold text-sm text-[#DFBA73] tabular-nums shrink-0">
                            {formatPrice(it.unitPrice * it.quantity)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Order Total (Only if more than 1 item) */}
                    {order.items.length > 1 && (
                      <div className="flex items-center justify-between border-t border-white/5 pt-2 text-xs text-[#BFB096]">
                        <span>مجموع هذا الطلب:</span>
                        <span className="font-display font-bold text-[#DFBA73] tabular-nums">
                          {formatPrice(order.totalPrice)}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 2-Minute Settlement Indicator (When all delivered but 2 min haven't passed yet) */}
            {allOrdersDone && !isSettled && (
              <div className="flex items-center justify-between rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-2.5 text-xs text-amber-300 animate-in fade-in">
                <span className="flex items-center gap-2 font-bold">
                  <Clock3 className="size-3.5 text-amber-400 animate-spin" />
                  تم تسليم جميع طلباتك · جاري تأكيد تسوية الحساب تلقائياً
                </span>
                <span className="font-mono font-bold text-amber-400 tabular-nums">
                  {Math.floor(countdownSeconds / 60)}:{String(countdownSeconds % 60).padStart(2, "0")}
                </span>
              </div>
            )}

            {/* Success Celebration Box when Settled (After 2 Minutes) */}
            {isSettled && (
              <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-r from-emerald-950/60 via-[#140D09] to-emerald-950/60 p-4 text-center space-y-1.5 animate-in fade-in zoom-in-95 shadow-lg shadow-emerald-500/10">
                <div className="inline-flex size-10 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400 mb-1 border border-emerald-500/30">
                  <CheckCircle2 className="size-6" />
                </div>
                <h3 className="font-display font-bold text-base text-emerald-400">
                  تم سداد الحساب بنجاح ✓
                </h3>
                <p className="text-xs text-emerald-200/80">
                  شكراً لزيارتكم كَيان كافيه ومطعم، نتمنى لكم يوماً رائعاً ونسعد دائماً بخدمتكم!
                </p>
              </div>
            )}

            {/* Grand Total Receipt Summary */}
            <div className="border-t-2 border-dashed border-[#DFBA73]/25 pt-5 space-y-3">
              <div className="flex items-center justify-between text-xs text-[#BFB096]">
                <span>عدد الأصناف الإجمالية:</span>
                <span className="font-bold text-[#F5EFE6]">{totalItemCount} صنف</span>
              </div>

              <div className="flex items-center justify-between text-xs text-[#BFB096]">
                <span>عدد الطلبات المسجلة:</span>
                <span className="font-bold text-[#F5EFE6]">{tableOrders.length} طلبات</span>
              </div>

              {/* Amount Row — Dynamically switches to "تم بنجاح" after 2 minutes */}
              {isSettled ? (
                <div className="flex items-center justify-between pt-3 border-t border-emerald-500/30">
                  <div>
                    <span className="font-display text-sm sm:text-base font-bold text-emerald-400 block">
                      المبلغ المدفوع:
                    </span>
                    <span className="text-[0.68rem] text-emerald-300/70">
                      تم سداد وإغلاق الفاتورة
                    </span>
                  </div>
                  <div className="text-left flex items-center gap-2.5">
                    <span className="font-display text-2xl sm:text-3xl font-black text-emerald-400 tabular-nums tracking-tight">
                      {formatPrice(ordersTotal)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[0.72rem] font-black text-emerald-300 bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 rounded-full shadow-sm">
                      <CheckCircle2 className="size-3.5 text-emerald-400" />
                      تم بنجاح ✓
                    </span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between pt-3 border-t border-white/10">
                  <span className="font-display text-base font-bold text-[#F5EFE6]">
                    الإجمالي المطلوب:
                  </span>
                  <span className="font-display text-3xl font-black text-[#DFBA73] tabular-nums tracking-tight">
                    {formatPrice(ordersTotal)}
                  </span>
                </div>
              )}
            </div>

            {/* Action Button: Order more from menu */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate({ to: "/" })}
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#DFBA73] to-[#cba358] py-4 text-sm font-black text-[#0B0705] tracking-wide shadow-lg shadow-[#DFBA73]/20 hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer"
              >
                <PlusCircle className="size-4" />
                طلب صنف جديد من المنيو
              </button>
            </div>

            <p className="text-center text-[0.7rem] text-[#BFB096]/60 pt-1">
              كَيان كافيه ومطعم · نسعد دائماً بخدمتكم
            </p>
          </div>
        )}

      </main>

      <SiteFooter />
    </div>
  );
}
