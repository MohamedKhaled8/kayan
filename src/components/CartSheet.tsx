import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock3,
  Minus,
  Plus,
  Receipt,
  ShoppingBag,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
  PlusCircle,
  AlertCircle,
} from "lucide-react";
import { useCart } from "@/lib/cart-store";
import { useOrders, type Order, type OrderItem, type OrderStatus } from "@/lib/order-store";
import { formatPrice } from "@/lib/products";
import { getOptimizedImageUrl } from "@/lib/cloudinary";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const STATUS_BADGES: Record<
  OrderStatus,
  { label: string; bg: string; text: string; border: string; icon: typeof Clock3 }
> = {
  pending: {
    label: "قيد الانتظار",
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
    label: "تم التسليم",
    bg: "bg-white/10",
    text: "text-[#DFBA73]",
    border: "border-[#DFBA73]/30",
    icon: UtensilsCrossed,
  },
};

export function CartSheet() {
  const {
    items,
    totalItems,
    totalPrice,
    tableNumber,
    sessionId,
    isOpen,
    closeCart,
    setTableNumber,
    updateQuantity,
    updateNotes,
    removeFromCart,
    clearCart,
  } = useCart();

  const { orders, placeOrder } = useOrders();

  const [activeTab, setActiveTab] = useState<"cart" | "orders">("cart");
  const [tableInput, setTableInput] = useState<string>(
    tableNumber ? tableNumber.toString() : ""
  );
  const [tableError, setTableError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [tempNote, setTempNote] = useState("");
  const [approvalAlert, setApprovalAlert] = useState<{
    orderId: string;
    tableNumber: number;
    totalPrice: number;
  } | null>(null);

  // Sync tableInput with store
  useEffect(() => {
    if (tableNumber) {
      setTableInput(tableNumber.toString());
    }
  }, [tableNumber]);

  // Real-time listener for Admin Approval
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

      const currentTable = tableNumber || (tableInput ? Number(tableInput) : null);

      // If status changed to approved for this customer's table
      if (
        detail.status === "approved" &&
        (!currentTable || Number(detail.tableNumber) === Number(currentTable))
      ) {
        setApprovalAlert({
          orderId: detail.id,
          tableNumber: detail.tableNumber,
          totalPrice: detail.totalPrice || 0,
        });

        toast.success(
          `🎉 تمت الموافقة على طلب طاولة #${detail.tableNumber} من الإدارة!`,
          {
            duration: 6000,
            description: "طلبك معتمد الآن وجاري إعداده بأعلى عناية.",
          }
        );
      }
    };

    window.addEventListener("kayan:order_status_change", handleStatusChange);
    return () => {
      window.removeEventListener("kayan:order_status_change", handleStatusChange);
    };
  }, [tableNumber, tableInput]);

  // Filter orders related to this table or session
  const tableOrders = useMemo(() => {
    const currentTable = tableNumber || (tableInput ? Number(tableInput) : null);
    if (!currentTable && !sessionId) return [];

    return orders.filter((o) => {
      const matchSession = sessionId && o.customerSessionId === sessionId;
      const matchTable = currentTable && Number(o.tableNumber) === Number(currentTable);
      return matchSession || matchTable;
    });
  }, [orders, tableNumber, tableInput, sessionId]);

  // Listen for open_cart event with requested tab
  useEffect(() => {
    const handleOpen = (e: Event) => {
      const custom = e as CustomEvent<{ tab?: "cart" | "orders" }>;
      if (custom.detail?.tab) {
        setActiveTab(custom.detail.tab);
      } else if (typeof window !== "undefined") {
        const savedTab = window.sessionStorage.getItem("kayan.cart_active_tab") as "cart" | "orders" | null;
        if (savedTab) {
          setActiveTab(savedTab);
          window.sessionStorage.removeItem("kayan.cart_active_tab");
        }
      }
    };
    window.addEventListener("kayan:open_cart", handleOpen);
    return () => window.removeEventListener("kayan:open_cart", handleOpen);
  }, []);

  // Combined grand total of all orders for this table
  const allOrdersGrandTotal = useMemo(() => {
    return tableOrders.reduce((sum, o) => sum + o.totalPrice, 0);
  }, [tableOrders]);

  const approvedOrders = useMemo(() => {
    return tableOrders.filter(
      (o) => o.status === "approved" || o.status === "preparing" || o.status === "done"
    );
  }, [tableOrders]);

  const pendingOrders = useMemo(() => {
    return tableOrders.filter((o) => o.status === "pending");
  }, [tableOrders]);

  // Auto-switch to orders tab if cart is empty and active orders exist
  useEffect(() => {
    if (items.length === 0 && tableOrders.length > 0) {
      setActiveTab("orders");
    } else if (items.length > 0 && activeTab === "orders" && tableOrders.length === 0) {
      setActiveTab("cart");
    }
  }, [items.length, tableOrders.length]);

  if (!isOpen) return null;

  // Submit cart order to database
  const handleCheckout = async () => {
    const parsedTable = Number(tableInput);
    if (!tableInput || isNaN(parsedTable) || parsedTable < 1) {
      setTableError("يرجى تحديد رقم الطاولة بشكل صحيح");
      return;
    }

    if (items.length === 0) {
      toast.error("السلة فارغة، يرجى اختيار أصناف أولاً");
      return;
    }

    setTableError("");
    setIsSubmitting(true);
    setTableNumber(parsedTable);

    try {
      const orderItems: OrderItem[] = items.map((i) => ({
        productId: i.productId,
        productName: i.name,
        productImage: i.image,
        unitPrice: i.price,
        quantity: i.quantity,
        notes: i.notes,
      }));

      await placeOrder(parsedTable, orderItems, sessionId);
      clearCart();
      setActiveTab("orders");
      toast.success("تم إرسال طلبك للإدارة والمطبخ بنجاح!");
    } catch {
      toast.error("حدث خطأ أثناء إرسال الطلب، يرجى المحاولة ثانية");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0B0705]/80 backdrop-blur-sm animate-in fade-in duration-300"
      onClick={closeCart}
      dir="rtl"
    >
      {/* Sliding Sheet Panel */}
      <div
        className="flex h-full w-full max-w-md flex-col border-l border-[#DFBA73]/25 bg-[#0B0705] text-[#F5EFE6] shadow-2xl animate-in slide-in-from-left duration-300 sm:rounded-l-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Sheet Header ── */}
        <div className="flex items-center justify-between border-b border-[#DFBA73]/15 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-[#DFBA73]/15 text-[#DFBA73] border border-[#DFBA73]/30">
              <ShoppingBag className="size-4" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-[#F5EFE6] tracking-wide">
                سلة طلبات كَيان
              </h2>
              <span className="text-[0.68rem] text-[#BFB096]">
                {tableNumber ? `طاولة رقم #${tableNumber}` : "الطلبات والحساب المباشر"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={closeCart}
            className="flex size-8 items-center justify-center rounded-full text-[#BFB096] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            aria-label="إغلاق السلة"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* ── Live Approval Alert Banner ── */}
        {approvalAlert && (
          <div className="border-b border-emerald-500/30 bg-emerald-950/40 px-5 py-3 text-right animate-in slide-in-from-top duration-300">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
                <CheckCircle2 className="size-4 text-emerald-400 shrink-0 animate-bounce" />
                <span>تمت موافقة الإدارة على طلب طاولة #{approvalAlert.tableNumber}!</span>
              </div>
              <button
                onClick={() => setApprovalAlert(null)}
                className="text-emerald-400/60 hover:text-emerald-300 text-xs"
              >
                <X className="size-3.5" />
              </button>
            </div>
            <p className="mt-1 text-[0.7rem] text-emerald-300/80">
              الطلب معتمد وجاري تحضيره في البار والمطبخ الآن.
            </p>
          </div>
        )}

        {/* ── Tabs: New Cart vs Active Table Orders ── */}
        <div className="flex border-b border-[#DFBA73]/15 bg-[#140D09] p-1.5 gap-1 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab("cart")}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-xl py-2 transition-all cursor-pointer",
              activeTab === "cart"
                ? "bg-[#DFBA73] text-[#0B0705] shadow-sm font-black"
                : "text-[#BFB096] hover:text-[#F5EFE6]"
            )}
          >
            <ShoppingBag className="size-3.5" />
            <span>السلة الحالية</span>
            {totalItems > 0 && (
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full text-[0.62rem]",
                  activeTab === "cart"
                    ? "bg-[#0B0705] text-[#DFBA73]"
                    : "bg-[#DFBA73] text-[#0B0705]"
                )}
              >
                {totalItems}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={cn(
              "flex flex-1 items-center justify-center gap-2 rounded-xl py-2 transition-all cursor-pointer",
              activeTab === "orders"
                ? "bg-[#DFBA73] text-[#0B0705] shadow-sm font-black"
                : "text-[#BFB096] hover:text-[#F5EFE6]"
            )}
          >
            <Receipt className="size-3.5" />
            <span>طلبات الطاولة والحساب</span>
            {tableOrders.length > 0 && (
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full text-[0.62rem]",
                  activeTab === "orders"
                    ? "bg-[#0B0705] text-[#DFBA73]"
                    : "bg-emerald-500 text-white"
                )}
              >
                {tableOrders.length}
              </span>
            )}
          </button>
        </div>

        {/* ── Table Number Selector ── */}
        <div className="border-b border-[#DFBA73]/10 bg-[#170F0A]/60 px-5 py-2.5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <span className="text-xs font-bold text-[#F5EFE6] block">رقم الطاولة الحالية:</span>
              <span className="text-[0.62rem] text-[#BFB096]/70">
                {tableInput ? `سيتم تقديم الطلبات لطاولة #${tableInput}` : "حدد رقم طاولتك لتوصيل الطلب إليها"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={99}
                value={tableInput}
                onChange={(e) => {
                  setTableInput(e.target.value);
                  const val = parseInt(e.target.value, 10);
                  if (!isNaN(val) && val > 0) {
                    setTableNumber(val);
                    setTableError("");
                  } else if (e.target.value === "") {
                    setTableNumber("");
                  }
                }}
                placeholder="مثال: 5"
                className={cn(
                  "h-8 w-24 rounded-lg border bg-[#0B0705] px-2.5 text-center font-display text-sm font-bold text-[#F5EFE6] outline-none transition-all placeholder:text-[#BFB096]/30",
                  tableError
                    ? "border-red-500 ring-1 ring-red-500"
                    : "border-[#DFBA73]/30 focus:border-[#DFBA73]"
                )}
                dir="ltr"
              />
            </div>
          </div>
          {tableError && (
            <p className="mt-1 text-right text-[0.68rem] text-red-400 font-semibold animate-in fade-in">
              {tableError}
            </p>
          )}
        </div>

        {/* ── Body: Content depending on Active Tab ── */}
        <div data-lenis-prevent className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-3 no-scrollbar">
          {/* ========== TAB 1: CART ITEMS ========== */}
          {activeTab === "cart" && (
            <>
              {items.length === 0 ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-[#DFBA73]/20 bg-[#170F0A]/40">
                  <ShoppingBag className="size-10 text-[#DFBA73]/40 mb-3" />
                  <p className="font-bold text-sm text-[#F5EFE6]">سلة الطلبات فارغة</p>
                  <p className="mt-1 text-xs text-[#BFB096] max-w-xs">
                    تصفح أصناف كَيان وأضف مشروباتك وحلوياتك المفضلة وسنجهزها لك فوراً.
                  </p>
                  <button
                    type="button"
                    onClick={closeCart}
                    className="mt-5 rounded-full border border-[#DFBA73] bg-[#DFBA73]/10 px-5 py-2 text-xs font-bold text-[#DFBA73] hover:bg-[#DFBA73] hover:text-[#0B0705] transition-colors cursor-pointer"
                  >
                    تصفح المنيو الآن
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {items.map((item) => {
                    const itemSubtotal = item.price * item.quantity;
                    const isEditingNote = editingNotesId === item.productId;

                    return (
                      <div
                        key={item.productId}
                        className="rounded-2xl border border-[#DFBA73]/20 bg-[#170F0A] p-3.5 shadow-sm transition-all hover:border-[#DFBA73]/40 space-y-2.5"
                      >
                        {/* Top: Image, Name, Unit Price & Subtotal */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="size-14 shrink-0 overflow-hidden rounded-xl border border-[#DFBA73]/30 bg-[#0B0705]">
                              {item.image ? (
                                <img
                                  src={getOptimizedImageUrl(item.image, 120)}
                                  alt={item.name}
                                  className="size-full object-cover"
                                />
                              ) : (
                                <div className="flex size-full items-center justify-center text-[#DFBA73]">
                                  <UtensilsCrossed className="size-4" />
                                </div>
                              )}
                            </div>

                            <div className="text-right min-w-0">
                              <h4 className="font-display font-bold text-sm text-[#F5EFE6] truncate">
                                {item.name}
                              </h4>
                              {item.category && (
                                <span className="inline-block text-[0.62rem] text-[#DFBA73]/80 font-medium">
                                  {item.category}
                                </span>
                              )}
                              <p className="mt-0.5 text-xs text-[#BFB096]">
                                سعر الوحدة: {formatPrice(item.price)}
                              </p>
                            </div>
                          </div>

                          {/* Item Subtotal */}
                          <div className="text-left shrink-0">
                            <span className="font-display text-sm sm:text-base font-black text-[#DFBA73] tabular-nums">
                              {formatPrice(itemSubtotal)}
                            </span>
                            {item.quantity > 1 && (
                              <span className="block text-[0.62rem] text-[#BFB096]/70">
                                {item.quantity} × {formatPrice(item.price)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Bottom Row: Stepper + Notes Toggle + Delete */}
                        <div className="flex items-center justify-between gap-2 border-t border-[#DFBA73]/10 pt-2.5">
                          {/* Quantity Stepper */}
                          <div className="flex items-center rounded-xl border border-[#DFBA73]/25 bg-[#0B0705] overflow-hidden h-8">
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.quantity - 1)}
                              className="flex size-8 items-center justify-center text-[#BFB096] hover:text-[#DFBA73] hover:bg-white/5 active:scale-90 transition-all cursor-pointer"
                              aria-label="تقليل الكمية"
                            >
                              <Minus className="size-3" />
                            </button>
                            <span className="w-8 text-center font-display text-xs font-black text-[#F5EFE6] select-none tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                              className="flex size-8 items-center justify-center text-[#BFB096] hover:text-[#DFBA73] hover:bg-white/5 active:scale-90 transition-all cursor-pointer"
                              aria-label="زيادة الكمية"
                            >
                              <Plus className="size-3" />
                            </button>
                          </div>

                          {/* Notes Button or Info */}
                          <div className="flex-1 text-right px-2 min-w-0">
                            {item.notes ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNotesId(item.productId);
                                  setTempNote(item.notes || "");
                                }}
                                className="text-[0.68rem] text-[#DFBA73] hover:underline flex items-center gap-1 truncate cursor-pointer"
                                title="تعديل الملاحظة"
                              >
                                <Sparkles className="size-2.5 shrink-0" />
                                <span className="truncate">ملاحظة: {item.notes}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNotesId(item.productId);
                                  setTempNote("");
                                }}
                                className="text-[0.68rem] text-[#BFB096]/70 hover:text-[#DFBA73] transition-colors cursor-pointer"
                              >
                                + إضافة ملاحظة للصنف
                              </button>
                            )}
                          </div>

                          {/* Delete Item */}
                          <button
                            type="button"
                            onClick={() => removeFromCart(item.productId)}
                            className="flex size-8 items-center justify-center rounded-lg text-red-400/80 hover:text-red-300 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                            title="حذف الصنف من السلة"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>

                        {/* Inline Note Editor if opened */}
                        {isEditingNote && (
                          <div className="pt-2 border-t border-dashed border-[#DFBA73]/20 animate-in fade-in duration-200">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={tempNote}
                                onChange={(e) => setTempNote(e.target.value)}
                                placeholder="اكتب ملاحظتك (مثل: بدون ثلج، سكر خفيف...)"
                                className="h-8 flex-1 rounded-lg border border-[#DFBA73]/30 bg-[#0B0705] px-2.5 text-xs text-[#F5EFE6] outline-none focus:border-[#DFBA73]"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  updateNotes(item.productId, tempNote);
                                  setEditingNotesId(null);
                                }}
                                className="h-8 px-2.5 rounded-lg bg-[#DFBA73] text-[#0B0705] text-xs font-bold hover:brightness-110 cursor-pointer"
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNotesId(null)}
                                className="h-8 px-2 rounded-lg border border-white/10 text-xs text-[#BFB096] hover:text-white cursor-pointer"
                              >
                                إلغاء
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* ========== TAB 2: ACTIVE TABLE ORDERS & BILL ========== */}
          {activeTab === "orders" && (
            <div className="space-y-3.5">
              {tableOrders.length === 0 ? (
                <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center p-6 rounded-2xl border border-dashed border-[#DFBA73]/20 bg-[#170F0A]/40">
                  <Receipt className="size-10 text-[#DFBA73]/40 mb-3" />
                  <p className="font-bold text-sm text-[#F5EFE6]">
                    لا توجد طلبات مسجلة لهذه الطاولة حالياً
                  </p>
                  <p className="mt-1 text-xs text-[#BFB096] max-w-xs">
                    عند تأكيد طلبك من قائمة المنيو ستظهر حالته اللحظية وتحديثات موافقة الإدارة وإجمالي الحساب هنا.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("cart")}
                    className="mt-5 rounded-full border border-[#DFBA73] bg-[#DFBA73] px-5 py-2 text-xs font-black text-[#0B0705] hover:bg-[#F5EFE6] transition-colors cursor-pointer"
                  >
                    الرجوع للسلة
                  </button>
                </div>
              ) : (
                <>
                  {/* ── Table Bill Overview Card (كشف حساب الطاولة بالكامل) ── */}
                  <div className="relative overflow-hidden rounded-2xl border-2 border-[#DFBA73]/50 bg-gradient-to-b from-[#1E130B] via-[#140D09] to-[#0B0705] p-4.5 shadow-2xl text-right">
                    <div className="flex items-center justify-between border-b border-[#DFBA73]/20 pb-3">
                      <div className="flex items-center gap-2">
                        <div className="flex size-7 items-center justify-center rounded-lg bg-[#DFBA73]/15 text-[#DFBA73]">
                          <Receipt className="size-4" />
                        </div>
                        <div>
                          <h3 className="font-display text-sm font-bold text-[#F5EFE6] leading-none">
                            فاتورة حساب طاولة #{tableNumber || tableInput || 1}
                          </h3>
                          <span className="text-[0.65rem] text-[#BFB096]/80">
                            كشف حساب كامل بالطلبات المسجلة
                          </span>
                        </div>
                      </div>

                      {/* Live Badge */}
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[0.65rem] font-bold text-emerald-400">
                        <span className="size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        مباشر
                      </span>
                    </div>

                    {/* Grand Total Row */}
                    <div className="my-3 flex items-baseline justify-between">
                      <div>
                        <span className="text-xs text-[#BFB096] block font-medium">إجمالي الحساب المطلوب:</span>
                        <span className="text-[0.68rem] text-[#BFB096]/60">
                          {approvedOrders.length > 0 ? "يشمل الطلبات المعتمدة من الإدارة" : "في انتظار مراجعة الإدارة"}
                        </span>
                      </div>
                      <span className="font-display text-2xl sm:text-3xl font-black text-[#DFBA73] tabular-nums tracking-tight">
                        {formatPrice(allOrdersGrandTotal)}
                      </span>
                    </div>

                    {/* Summary Badges Breakdown */}
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/5 text-[0.7rem]">
                      <div className="flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-500/25 px-2.5 py-1.5 text-emerald-300">
                        <span className="flex items-center gap-1 font-bold">
                          <CheckCircle2 className="size-3 text-emerald-400" /> معتمد:
                        </span>
                        <span className="font-display font-bold text-emerald-400">
                          {approvedOrders.length} {approvedOrders.length === 1 ? "طلب" : "طلبات"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between rounded-xl bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-amber-300">
                        <span className="flex items-center gap-1 font-bold">
                          <Clock3 className="size-3 text-amber-400" /> قيد المراجعة:
                        </span>
                        <span className="font-display font-bold text-amber-400">
                          {pendingOrders.length} {pendingOrders.length === 1 ? "طلب" : "طلبات"}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Orders Cards List */}
                  <div className="space-y-2.5 pt-1">
                    <span className="text-xs font-bold text-[#BFB096] flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-[#DFBA73]" />
                      تفاصيل الطلبات ({tableOrders.length}):
                    </span>

                    {tableOrders.map((order, orderIdx) => {
                      const cfg = STATUS_BADGES[order.status] || STATUS_BADGES.pending;
                      const StatusIcon = cfg.icon;
                      const isApproved = order.status === "approved" || order.status === "preparing";
                      const timeStr = new Date(order.createdAt).toLocaleTimeString("ar-EG", {
                        hour: "2-digit",
                        minute: "2-digit",
                      });

                      return (
                        <div
                          key={order.id}
                          className={cn(
                            "rounded-2xl border p-3.5 text-right shadow-sm space-y-2.5 transition-all",
                            isApproved
                              ? "border-emerald-500/40 bg-gradient-to-r from-[#0e1a12] to-[#170F0A]"
                              : "border-[#DFBA73]/20 bg-[#170F0A]"
                          )}
                        >
                          {/* Order Header */}
                          <div className="flex items-center justify-between border-b border-white/5 pb-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.68rem] font-black tracking-wide",
                                  cfg.bg,
                                  cfg.text,
                                  cfg.border
                                )}
                              >
                                <StatusIcon className="size-3" />
                                {cfg.label}
                              </span>
                              <span className="text-[0.65rem] text-[#BFB096]">#{orderIdx + 1}</span>
                            </div>

                            <span className="text-[0.68rem] text-[#BFB096] font-mono">
                              {timeStr}
                            </span>
                          </div>

                          {/* Order Items */}
                          <div className="space-y-1.5">
                            {order.items.map((it, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between text-xs py-0.5"
                              >
                                <span className="text-[#F5EFE6]">
                                  {it.productName}{" "}
                                  <span className="text-[#DFBA73] font-bold">× {it.quantity}</span>
                                </span>
                                <span className="font-bold text-[#BFB096] font-display tabular-nums">
                                  {formatPrice(it.unitPrice * it.quantity)}
                                </span>
                              </div>
                            ))}
                          </div>

                          {/* Order Batch Total */}
                          <div className="flex items-center justify-between border-t border-white/5 pt-2 text-xs">
                            <span className="text-[#BFB096] font-medium">مجموع هذا الطلب:</span>
                            <span className="font-display font-bold text-[#DFBA73] tabular-nums">
                              {formatPrice(order.totalPrice)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add More Items Button */}
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab("cart");
                        closeCart();
                      }}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-[#DFBA73]/50 bg-[#DFBA73]/10 py-3 text-xs font-bold text-[#DFBA73] hover:bg-[#DFBA73] hover:text-[#0B0705] transition-all cursor-pointer shadow-sm"
                    >
                      <PlusCircle className="size-4" />
                      تزويد وإضافة طلب جديد من المنيو
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* ── Footer / Actions (When in Cart Tab) ── */}
        {activeTab === "cart" && items.length > 0 && (
          <div className="border-t border-[#DFBA73]/20 bg-[#140D09] p-4 sm:p-5 space-y-3">
            {/* E-Commerce Bill Breakdown */}
            <div className="space-y-1.5 text-xs text-[#BFB096] border-b border-[#DFBA73]/10 pb-3">
              <div className="flex items-center justify-between">
                <span>عدد الأصناف المختارة:</span>
                <span className="font-bold text-[#F5EFE6]">{totalItems} عناصر</span>
              </div>
              <div className="flex items-center justify-between">
                <span>مجموع الأصناف:</span>
                <span className="font-display font-bold text-[#F5EFE6] tabular-nums">
                  {formatPrice(totalPrice)}
                </span>
              </div>
              <div className="flex items-center justify-between text-[0.7rem]">
                <span>خدمة التحضير والتقديم:</span>
                <span className="text-emerald-400 font-bold">مجاناً</span>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-white/5 text-sm">
                <span className="font-bold text-[#F5EFE6]">الإجمالي المطلوب:</span>
                <span className="font-display text-xl font-black text-[#DFBA73] tabular-nums">
                  {formatPrice(totalPrice)}
                </span>
              </div>
            </div>

            {/* Table destination confirmation */}
            <div className="flex items-center justify-between text-[0.72rem] text-[#BFB096] bg-[#0B0705]/50 px-3 py-1.5 rounded-lg border border-white/5">
              <span>طاولة التسليم:</span>
              <span className="font-bold text-[#DFBA73]">
                {tableInput ? `طاولة رقم #${tableInput}` : "يرجى تحديد رقم الطاولة بالأعلى ☝️"}
              </span>
            </div>

            {/* Checkout Button */}
            <button
              type="button"
              onClick={handleCheckout}
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#DFBA73] to-[#cba358] py-3.5 text-sm font-black tracking-wider text-[#0B0705] uppercase transition-all duration-300 hover:brightness-110 hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed shadow-lg cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <span className="size-4 rounded-full border-2 border-[#0B0705] border-t-transparent animate-spin" />
                  جاري إرسال الطلب للمطبخ...
                </>
              ) : (
                <>
                  <ShoppingBag className="size-4" />
                  تأكيد وإرسال الطلب {tableInput ? `(طاولة #${tableInput})` : ""} · {formatPrice(totalPrice)}
                </>
              )}
            </button>

            {/* Clear Cart link */}
            <div className="flex items-center justify-between text-[0.68rem] text-[#BFB096]/70 pt-0.5">
              <button
                type="button"
                onClick={clearCart}
                className="hover:text-red-400 transition-colors cursor-pointer"
              >
                مسح محتويات السلة
              </button>
              <span>الأسعار بالجنيه المصري (EGP)</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
