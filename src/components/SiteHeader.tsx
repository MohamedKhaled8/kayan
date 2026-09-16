import { Link, useNavigate } from "@tanstack/react-router";
import { Lock, Menu, ShoppingBag, X } from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import logoSymbol from "@/assets/logo-symbol.png";
import { useCart } from "@/lib/cart-store";
import { useOrders } from "@/lib/order-store";
import { cn } from "@/lib/utils";

export function SiteHeader() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const { totalItems, tableNumber } = useCart();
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

  const totalBadgeCount = totalItems + activeTableOrders.length;
  const hasApprovedOrder = activeTableOrders.some((o) => o.status === "approved");

  const handleNavClick = (sectionId: string) => {
    setMobileMenuOpen(false);
    if (typeof window !== "undefined") {
      if (window.location.pathname === "/") {
        const element = document.getElementById(sectionId);
        if (element) {
          element.scrollIntoView({ behavior: "smooth" });
        }
      } else {
        navigate({ to: "/" }).then(() => {
          setTimeout(() => {
            const element = document.getElementById(sectionId);
            if (element) {
              element.scrollIntoView({ behavior: "smooth" });
            }
          }, 120);
        });
      }
    }
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b border-[#DFBA73]/20 bg-[#0B0705]/95 backdrop-blur-md" dir="ltr">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-8">
        
        {/* Left: Brand Logo (Always visible & crisp) */}
        <div className="flex items-center justify-start shrink-0">
          <Link to="/" className="group flex items-center gap-2.5 sm:gap-3 shrink-0">
            <img 
              src={logoSymbol} 
              alt="Kayan Logo" 
              className="h-7 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-105" 
            />
            <span className="kayan-animated-logo font-display text-base sm:text-lg md:text-xl font-black tracking-[0.2em] uppercase whitespace-nowrap">
              KAYAN CAFÉ
            </span>
          </Link>
        </div>

        {/* Center: Desktop Nav Links (Hidden on mobile < md to prevent any overlap) */}
        <nav className="hidden md:flex items-center justify-center gap-6 lg:gap-9 text-xs font-bold tracking-[0.18em] text-[#BFB096] uppercase shrink-0">
          <Link
            to="/"
            activeOptions={{ exact: true }}
            activeProps={{ className: "text-[#DFBA73] after:absolute after:bottom-0 after:left-0 after:h-[1.5px] after:w-full after:bg-[#DFBA73]" }}
            onClick={() => {
              if (typeof window !== "undefined" && window.location.pathname === "/") {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            className="relative py-1 transition-colors hover:text-[#DFBA73]"
          >
            HOME
          </Link>

          <button
            type="button"
            onClick={() => handleNavClick("menu")}
            className="relative py-1 transition-colors hover:text-[#DFBA73] cursor-pointer"
          >
            MENU
          </button>

          <Link
            to="/menu"
            activeOptions={{ exact: true }}
            activeProps={{ className: "text-[#DFBA73] after:absolute after:bottom-0 after:left-0 after:h-[1.5px] after:w-full after:bg-[#DFBA73]" }}
            className="relative py-1 transition-colors hover:text-[#DFBA73]"
          >
            CLASSIC MENU
          </Link>

          <button
            type="button"
            onClick={() => handleNavClick("visit")}
            className="relative py-1 transition-colors hover:text-[#DFBA73] cursor-pointer"
          >
            LOCATIONS
          </button>
        </nav>

        {/* Right Side: Cart Button + Admin Lock + Mobile Hamburger Toggle */}
        <div className="flex items-center justify-end gap-2 shrink-0">
          {/* Cart Trigger — navigates to /cart page */}
          <Link
            to="/cart"
            title="سلة الطلبات والحساب"
            aria-label="سلة الطلبات والحساب"
            data-cart-target="header"
            className={cn(
              "relative flex size-9 items-center justify-center rounded-xl border border-[#DFBA73]/30 bg-[#170F0A] text-[#DFBA73] transition-all hover:bg-[#DFBA73] hover:text-[#0B0705] cursor-pointer shadow-sm",
              cartBump && "animate-cart-bounce ring-2 ring-[#DFBA73] bg-[#DFBA73] text-[#0B0705] shadow-[0_0_25px_rgba(223,186,115,0.7)]"
            )}
          >
            <ShoppingBag className="size-4" />
            {totalBadgeCount > 0 && (
              <span
                className={cn(
                  "absolute -top-1.5 -right-1.5 flex min-w-[18px] h-4.5 items-center justify-center rounded-full px-1 text-[0.62rem] font-black text-white shadow-md",
                  hasApprovedOrder
                    ? "bg-emerald-600 border border-emerald-300 animate-pulse"
                    : "bg-red-600"
                )}
              >
                {totalBadgeCount}
              </span>
            )}
          </Link>

          <Link
            to="/admin"
            title="لوحة الإدارة"
            aria-label="لوحة الإدارة"
            className="flex size-8 items-center justify-center rounded-full text-[#BFB096]/40 transition-all duration-300 hover:text-[#DFBA73] hover:bg-white/5 hover:scale-105"
          >
            <Lock className="size-3.5" />
          </Link>

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? "إغلاق القائمة" : "فتح القائمة"}
            className="flex md:hidden size-9 items-center justify-center rounded-xl border border-[#DFBA73]/30 bg-[#170F0A] text-[#DFBA73] transition-all hover:bg-[#DFBA73] hover:text-[#0B0705] cursor-pointer"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>

      </div>

      {/* Mobile Slide-down Navigation Sheet */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[#DFBA73]/20 bg-[#0B0705]/98 px-6 py-5 backdrop-blur-xl animate-in slide-in-from-top-3 duration-200">
          <nav className="flex flex-col gap-4 text-sm font-bold tracking-[0.2em] text-[#BFB096] uppercase text-center">
            <Link
              to="/"
              activeOptions={{ exact: true }}
              activeProps={{ className: "text-[#DFBA73] font-black" }}
              onClick={() => {
                setMobileMenuOpen(false);
                if (typeof window !== "undefined" && window.location.pathname === "/") {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }
              }}
              className="py-2.5 rounded-xl border border-transparent hover:border-[#DFBA73]/20 hover:bg-[#170F0A] transition-colors"
            >
              HOME
            </Link>

            <button
              type="button"
              onClick={() => handleNavClick("menu")}
              className="py-2.5 rounded-xl border border-transparent hover:border-[#DFBA73]/20 hover:bg-[#170F0A] transition-colors cursor-pointer"
            >
              MENU
            </button>

            <Link
              to="/menu"
              activeOptions={{ exact: true }}
              activeProps={{ className: "text-[#DFBA73] font-black" }}
              onClick={() => setMobileMenuOpen(false)}
              className="py-2.5 rounded-xl border border-transparent hover:border-[#DFBA73]/20 hover:bg-[#170F0A] transition-colors"
            >
              CLASSIC MENU
            </Link>

            <button
              type="button"
              onClick={() => handleNavClick("visit")}
              className="py-2.5 rounded-xl border border-transparent hover:border-[#DFBA73]/20 hover:bg-[#170F0A] transition-colors cursor-pointer"
            >
              LOCATIONS
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
