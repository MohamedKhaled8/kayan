import { useEffect, useState, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ShoppingBag, X, CheckCircle2, ArrowLeft } from "lucide-react";
import { type Product, formatPrice } from "@/lib/products";
import { getOptimizedImageUrl } from "@/lib/cloudinary";
import { useCart } from "@/lib/cart-store";

interface SnackbarItem {
  id: number;
  product: Product;
  quantity: number;
  notes?: string | undefined;
}

export function CartSnackbar() {
  const navigate = useNavigate();
  const { totalItems, totalPrice } = useCart();
  const [current, setCurrent] = useState<SnackbarItem | null>(null);
  const [progress, setProgress] = useState(100);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    const handleItemAdded = (e: Event) => {
      const customEvent = e as CustomEvent<{
        product: Product;
        quantity: number;
        notes?: string;
      }>;

      const detail = customEvent.detail;
      if (!detail || !detail.product) return;

      // Clear existing timers
      if (timerRef.current) clearTimeout(timerRef.current);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);

      setCurrent({
        id: Date.now(),
        product: detail.product,
        quantity: detail.quantity,
        notes: detail.notes,
      });

      // Reset progress
      setProgress(100);
      const duration = 4500;
      const step = 50;
      const decrement = 100 / (duration / step);

      progressIntervalRef.current = setInterval(() => {
        setProgress((prev) => {
          if (prev <= 0) {
            if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
            return 0;
          }
          return Math.max(0, prev - decrement);
        });
      }, step);

      timerRef.current = setTimeout(() => {
        setCurrent(null);
      }, duration);
    };

    window.addEventListener("kayan:item_added_to_cart", handleItemAdded);
    return () => {
      window.removeEventListener("kayan:item_added_to_cart", handleItemAdded);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    };
  }, []);

  const handleClose = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current);
    setCurrent(null);
  };

  const handleOpenCart = () => {
    handleClose();
    navigate({ to: "/cart" });
  };

  if (!current) return null;

  const itemTotal = current.product.price * current.quantity;
  const coverImage =
    current.product.images?.[0] ||
    "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&q=80";

  return (
    <div
      className="fixed bottom-5 right-4 left-4 sm:left-auto sm:right-6 sm:w-[410px] z-50 animate-in slide-in-from-bottom-6 fade-in duration-300 select-none"
      dir="rtl"
    >
      <div className="relative overflow-hidden rounded-2xl border border-[#DFBA73]/40 bg-[#140D09]/95 text-[#F5EFE6] shadow-[0_20px_50px_rgba(0,0,0,0.85)] backdrop-blur-2xl ring-1 ring-[#DFBA73]/25">
        
        {/* Top Header Row */}
        <div className="flex items-center justify-between border-b border-[#DFBA73]/15 px-4 py-2.5 bg-[#0B0705]/60">
          <div className="flex items-center gap-2">
            <span className="flex size-5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
              <CheckCircle2 className="size-3.5" />
            </span>
            <span className="text-xs font-bold text-emerald-400">
              تمت الإضافة إلى سلتك بنجاح!
            </span>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="إغلاق الإشعار"
            className="flex size-6 items-center justify-center rounded-full text-[#BFB096] hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>

        {/* Product Details Row */}
        <div className="p-3.5 sm:p-4">
          <div className="flex items-center gap-3">
            {/* Thumbnail */}
            <div className="relative size-14 shrink-0 overflow-hidden rounded-xl border border-[#DFBA73]/30 bg-[#0B0705]">
              <img
                src={getOptimizedImageUrl(coverImage, 120)}
                alt={current.product.name}
                className="size-full object-cover"
              />
              <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-[#DFBA73] text-[0.62rem] font-black text-[#0B0705] shadow">
                {current.quantity}
              </span>
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0 text-right">
              <div className="flex items-center justify-between gap-1">
                <h4 className="font-display text-sm font-bold text-[#F5EFE6] truncate">
                  {current.product.name}
                </h4>
                <span className="text-[0.65rem] font-bold px-1.5 py-0.5 rounded bg-[#DFBA73]/15 text-[#DFBA73] border border-[#DFBA73]/30 shrink-0">
                  {current.product.category}
                </span>
              </div>

              <div className="mt-1 flex items-center justify-between text-xs">
                <span className="font-display font-black text-[#DFBA73] tabular-nums">
                  {formatPrice(itemTotal)}
                </span>
                <span className="text-[0.7rem] text-[#BFB096]">
                  {current.quantity > 1 ? `${current.quantity} × ${formatPrice(current.product.price)}` : "سعر الوحدة"}
                </span>
              </div>

              {current.notes && (
                <p className="mt-1 text-[0.68rem] text-[#BFB096]/80 truncate">
                  📝 ملاحظات: {current.notes}
                </p>
              )}
            </div>
          </div>

          {/* Quick Action Buttons */}
          <div className="mt-3.5 flex items-center gap-2 pt-2 border-t border-[#DFBA73]/10">
            <button
              type="button"
              onClick={handleOpenCart}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#DFBA73] to-[#cba358] py-2.5 px-3 text-xs font-black text-[#0B0705] shadow-md transition-all hover:brightness-110 active:scale-[0.98] cursor-pointer"
            >
              <ShoppingBag className="size-3.5" />
              <span>عرض السلة والتفاصيل ({totalItems})</span>
              <ArrowLeft className="size-3 mr-auto" />
            </button>

            <button
              type="button"
              onClick={handleClose}
              className="rounded-xl border border-[#DFBA73]/25 bg-[#170F0A] py-2.5 px-3 text-xs font-semibold text-[#BFB096] hover:text-[#F5EFE6] hover:border-[#DFBA73]/50 transition-colors cursor-pointer whitespace-nowrap"
            >
              متابعة
            </button>
          </div>
        </div>

        {/* Progress Bar (Auto dismiss indicator) */}
        <div className="h-1 w-full bg-[#170F0A] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#DFBA73] to-[#F5EFE6] transition-all duration-75 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  );
}
