"use client";

import React, { useState, useCallback, useEffect, useRef } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Heart, Images } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatPrice, type Product } from "@/lib/products";
import { getOptimizedImageUrl } from "@/lib/cloudinary";

// ─── Generic slide mode (original API, unchanged) ───────────────────────────
export interface SlideItem {
  src: string;
  alt: string;
  title: string;
  subtitle: string;
  meta?: { label: string; value: string }[];
}

// ═════════════════════════════════════════════════════════════════════════════
//  ProductCoverflowCarousel
// ═════════════════════════════════════════════════════════════════════════════
interface ProductCoverflowProps {
  products: Product[];
  className?: string;
}

const GAP            = 190;
const VISIBLE        = 2;
const AUTOPLAY_MS    = 3500;
const DRAG_THRESHOLD = 40;
const LAST_VIEWED_KEY = "kayan.last_coverflow_product_id";

export function ProductCoverflowCarousel({ products, className }: ProductCoverflowProps) {
  const [current, setCurrent] = useState<number>(() => {
    if (typeof window !== "undefined") {
      const savedId = window.sessionStorage.getItem(LAST_VIEWED_KEY);
      if (savedId && products.length > 0) {
        const found = products.findIndex((p) => p.id === savedId);
        if (found !== -1) return found;
      }
    }
    return 0;
  });

  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [isInteracting, setIsInteracting] = useState(false);
  const [autoplayActive, setAutoplayActive] = useState(false);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navigate = useNavigate();

  const total = products.length;

  // Drag state — plain refs, no pointer capture
  const dragStartX = useRef<number | null>(null);
  const didDrag    = useRef(false);

  // Sync current index when products array updates or reloads
  useEffect(() => {
    if (typeof window !== "undefined" && products.length > 0) {
      const savedId = window.sessionStorage.getItem(LAST_VIEWED_KEY);
      if (savedId) {
        const found = products.findIndex((p) => p.id === savedId);
        if (found !== -1) {
          setCurrent(found);
          return;
        }
      }
    }
    setCurrent((prev) => (products.length > 0 ? Math.min(prev, products.length - 1) : 0));
  }, [products]);

  // Persist current active product ID so Back button always restores exact card
  useEffect(() => {
    if (products[current]?.id && typeof window !== "undefined") {
      window.sessionStorage.setItem(LAST_VIEWED_KEY, products[current].id);
    }
  }, [current, products]);

  // Give a 5s grace period on initial load / return before autoplay starts
  useEffect(() => {
    const initTimer = setTimeout(() => {
      setAutoplayActive(true);
    }, 5000);
    return () => clearTimeout(initTimer);
  }, []);

  const pauseAutoplayTemporarily = useCallback((ms = 6000) => {
    setAutoplayActive(false);
    if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    pauseTimerRef.current = setTimeout(() => {
      setAutoplayActive(true);
    }, ms);
  }, []);

  // ── Navigation ────────────────────────────────────────────────────────────
  const go = useCallback(
    (dir: 1 | -1) => {
      if (total === 0) return;
      setCurrent((i) => (i + dir + total) % total);
      pauseAutoplayTemporarily();
    },
    [total, pauseAutoplayTemporarily]
  );

  // ── Autoplay timer (only runs when autoplayActive and not dragging) ────────
  useEffect(() => {
    if (!autoplayActive || isInteracting || total <= 1) return;

    const timer = setInterval(() => {
      setCurrent((i) => (i + 1) % total);
    }, AUTOPLAY_MS);

    return () => clearInterval(timer);
  }, [autoplayActive, isInteracting, total]);

  // ── Drag handlers — no setPointerCapture ────────────────────────────────
  const stageOnMouseDown  = (e: React.MouseEvent)  => {
    setIsInteracting(true);
    pauseAutoplayTemporarily(8000);
    dragStartX.current = e.clientX;
    didDrag.current = false;
  };
  const stageOnMouseMove  = (e: React.MouseEvent)  => {
    if (dragStartX.current === null) return;
    if (Math.abs(e.clientX - dragStartX.current) > 8) didDrag.current = true;
  };
  const stageOnMouseUp    = (e: React.MouseEvent)  => {
    if (dragStartX.current !== null) {
      const delta = e.clientX - dragStartX.current;
      if (Math.abs(delta) >= DRAG_THRESHOLD) go(delta < 0 ? 1 : -1);
      dragStartX.current = null;
    }
    setIsInteracting(false);
  };
  const stageOnTouchStart = (e: React.TouchEvent) => {
    setIsInteracting(true);
    pauseAutoplayTemporarily(8000);
    dragStartX.current = e.touches[0]?.clientX ?? 0;
    didDrag.current = false;
  };
  const stageOnTouchMove  = (e: React.TouchEvent) => {
    if (dragStartX.current === null) return;
    const cx = e.touches[0]?.clientX;
    if (cx !== undefined && Math.abs(cx - dragStartX.current) > 8) didDrag.current = true;
  };
  const stageOnTouchEnd   = (e: React.TouchEvent) => {
    if (dragStartX.current !== null) {
      const cx = e.changedTouches[0]?.clientX ?? dragStartX.current;
      const delta = cx - dragStartX.current;
      if (Math.abs(delta) >= DRAG_THRESHOLD) go(delta < 0 ? 1 : -1);
      dragStartX.current = null;
    }
    setIsInteracting(false);
  };

  // ── Like ─────────────────────────────────────────────────────────────────
  const toggleLike = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setLiked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const active = products[current];

  return (
    <div className={cn("relative w-full select-none", className)}>

      {/* ── 3-D Stage ──────────────────────────────────────────────────────── */}
      <div
        className="relative mx-auto flex h-[480px] items-center justify-center overflow-visible cursor-grab active:cursor-grabbing"
        style={{ perspective: "1400px", perspectiveOrigin: "50% 38%" }}
        onMouseDown={stageOnMouseDown}
        onMouseMove={stageOnMouseMove}
        onMouseUp={stageOnMouseUp}
        onMouseLeave={() => {
          dragStartX.current = null;
          setIsInteracting(false);
        }}
        onTouchStart={stageOnTouchStart}
        onTouchMove={stageOnTouchMove}
        onTouchEnd={stageOnTouchEnd}
      >
        {products.map((product, idx) => {
          const offset  = idx - current;
          const half    = Math.floor(total / 2);
          const wrapped =
            offset > half  ? offset - total :
            offset < -half ? offset + total  : offset;
          const abs      = Math.abs(wrapped);
          const isActive = wrapped === 0;
          if (abs > VISIBLE) return null;

          const validImages = (product.images || []).filter(
            (s): s is string => typeof s === "string" && s.trim().length > 0
          );
          const coverImage =
            validImages[0] ??
            "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&q=80";
          const isLiked = liked.has(product.id);

          return (
            <motion.div
              key={product.id}
              className="absolute"
              style={{
                zIndex: 40 - abs * 10,
                transformStyle: "preserve-3d",
                width: isActive ? 255 : 215,
              }}
              animate={{
                x:       wrapped * GAP,
                scale:   isActive ? 1 : Math.max(0.68, 0.82 - abs * 0.07),
                rotateY: isActive ? 0 : wrapped < 0 ? 42 : -42,
                opacity: isActive ? 1 : Math.max(0.2, 0.7 - abs * 0.22),
              }}
              transition={{ type: "spring", stiffness: 320, damping: 32, mass: 0.85 }}
            >
              {/* ── Card — full-bleed image with overlay info ───────────── */}
              <div
                className={cn(
                  "relative overflow-hidden rounded-3xl bg-[#120C08] transition-shadow duration-500",
                  isActive
                    ? "shadow-[0_12px_70px_rgba(223,186,115,0.25)] border border-[#DFBA73]/45"
                    : "shadow-xl border border-[#DFBA73]/10"
                )}
                onClick={() => {
                  if (didDrag.current) return;
                  if (!isActive) {
                    setCurrent(idx);
                    pauseAutoplayTemporarily(6000);
                    return;
                  }
                  // Active card click → remember this product and navigate
                  if (typeof window !== "undefined") {
                    window.sessionStorage.setItem(LAST_VIEWED_KEY, product.id);
                  }
                  navigate({ to: "/menu/$productId", params: { productId: product.id } });
                }}
                style={{ cursor: isActive ? "pointer" : "pointer" }}
              >
                {/* Full-bleed image */}
                <div
                  className="relative overflow-hidden bg-gradient-to-br from-[#170F0A] via-[#241710] to-[#170F0A]"
                  style={{ height: isActive ? 370 : 310 }}
                >
                  <img
                    src={getOptimizedImageUrl(coverImage, 500)}
                    alt={product.name}
                    loading={abs <= 1 ? "eager" : "lazy"}
                    fetchPriority={isActive ? "high" : "auto"}
                    decoding="async"
                    onError={(e) => {
                      e.currentTarget.src =
                        "https://images.unsplash.com/photo-1509042239860-f550ce710b93?w=800&q=80";
                    }}
                    className="size-full object-cover transition-transform duration-700 ease-out"
                    draggable={false}
                    style={{ pointerEvents: "none" }}
                  />

                  {/* Top-to-bottom light scrim */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0a0603] via-[#0a0603]/10 to-transparent" />

                  {/* Active card: brighter gold border glow */}
                  {isActive && (
                    <div className="pointer-events-none absolute inset-0 rounded-3xl ring-1 ring-inset ring-[#DFBA73]/30" />
                  )}

                  {/* ── TOP badges ─────────────────────────────────────── */}
                  {/* Category */}
                  <span className="absolute right-3 top-3 rounded-full border border-[#DFBA73]/30 bg-[#0B0705]/85 px-2.5 py-0.5 text-[0.6rem] font-bold tracking-wide text-[#DFBA73] backdrop-blur-sm">
                    {product.category}
                  </span>

                  {/* Heart */}
                  <button
                    type="button"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => toggleLike(product.id, e)}
                    aria-label="حفظ في المفضلة"
                    className={cn(
                      "absolute left-3 top-3 z-20 flex size-8 items-center justify-center rounded-full border shadow-sm transition-all duration-300",
                      isLiked
                        ? "scale-110 border-[#DFBA73] bg-[#DFBA73] text-[#0B0705]"
                        : "border-white/15 bg-[#0B0705]/80 text-[#F5EFE6] hover:border-[#DFBA73]/50 hover:bg-[#DFBA73]/20 hover:text-[#DFBA73]"
                    )}
                  >
                    <Heart className={cn("size-3.5", isLiked && "fill-current")} />
                  </button>

                  {/* Photo count */}
                  {product.images && product.images.length > 1 && (
                    <span className="absolute bottom-[88px] left-3 flex items-center gap-1 rounded-full border border-white/10 bg-[#0B0705]/85 px-2 py-0.5 text-[0.58rem] font-medium text-[#BFB096] backdrop-blur-sm">
                      <Images className="size-2.5 text-[#DFBA73]" />
                      {product.images.length}
                    </span>
                  )}

                  {/* ── BOTTOM overlay — name, desc, price ─────────────── */}
                  <div className="absolute bottom-0 inset-x-0 px-4 pb-4 pt-16 text-right">
                    {/* Price pill — top right of info area */}
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <span className={cn(
                        "font-display font-normal text-[#DFBA73] leading-none",
                        isActive ? "text-xl" : "text-base"
                      )}>
                        {formatPrice(product.price)}
                      </span>
                      {/* Tap hint (active only) */}
                      {isActive && (
                        <span className="rounded-full border border-[#DFBA73]/30 bg-[#DFBA73]/10 px-2.5 py-1 text-[0.58rem] font-semibold tracking-wide text-[#DFBA73]">
                          اضغط للطلب
                        </span>
                      )}
                    </div>

                    <h3 className={cn(
                      "font-display font-semibold leading-snug text-[#F5EFE6] line-clamp-1",
                      isActive ? "text-[1.05rem]" : "text-[0.88rem]"
                    )}>
                      {product.name}
                    </h3>

                    {product.description && (
                      <p className="mt-0.5 line-clamp-1 text-[0.65rem] text-[#BFB096]/75 leading-relaxed">
                        {product.description}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* ── Controls ─────────────────────────────────────────────────────── */}
      <div className="mt-5 flex items-center justify-center gap-5">
        <button
          onClick={() => go(1)}
          aria-label="التالي"
          className="flex size-10 items-center justify-center rounded-full border border-[#DFBA73]/30 bg-[#170F0A] text-[#DFBA73] shadow-md transition-all hover:scale-105 hover:bg-[#DFBA73] hover:text-[#0B0705] active:scale-95"
        >
          <ChevronRight className="size-5" />
        </button>

        <div className="flex items-center gap-1.5">
          {products.map((_, i) => (
            <button
              key={i}
              onClick={() => {
                setCurrent(i);
                pauseAutoplayTemporarily(6000);
              }}
              aria-label={`المنتج ${i + 1}`}
              className={cn(
                "rounded-full transition-all duration-300",
                i === current
                  ? "h-1.5 w-6 bg-[#DFBA73]"
                  : "size-1.5 bg-[#DFBA73]/25 hover:bg-[#DFBA73]/50"
              )}
            />
          ))}
        </div>

        <button
          onClick={() => go(-1)}
          aria-label="السابق"
          className="flex size-10 items-center justify-center rounded-full border border-[#DFBA73]/30 bg-[#170F0A] text-[#DFBA73] shadow-md transition-all hover:scale-105 hover:bg-[#DFBA73] hover:text-[#0B0705] active:scale-95"
        >
          <ChevronLeft className="size-5" />
        </button>
      </div>

      {/* ── Counter ──────────────────────────────────────────────────────── */}
      <motion.p
        key={current}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="mt-3 text-center text-[0.65rem] tracking-[0.3em] uppercase text-[#DFBA73]/40"
      >
        {current + 1} / {total}
      </motion.p>
    </div>
  );
}

// ─── Generic slide mode (original API, unchanged) ───────────────────────────
interface CoverflowCarouselProps {
  slides: SlideItem[];
  showCaption?: boolean;
  className?: string;
}

export function CoverflowCarousel({ slides, showCaption = false, className }: CoverflowCarouselProps) {
  const [current, setCurrent] = useState(0);
  const prev = useCallback(() => setCurrent((i) => (i === 0 ? slides.length - 1 : i - 1)), [slides.length]);
  const next = useCallback(() => setCurrent((i) => (i + 1) % slides.length), [slides.length]);

  return (
    <div className={cn("relative w-full select-none", className)}>
      <div className="relative mx-auto flex h-[420px] items-center justify-center" style={{ perspective: "1200px" }}>
        {slides.map((slide, idx) => {
          const offset  = idx - current;
          const half    = Math.floor(slides.length / 2);
          const wrapped = offset > half ? offset - slides.length : offset < -half ? offset + slides.length : offset;
          const abs     = Math.abs(wrapped);
          const isActive = wrapped === 0;
          if (abs > 3) return null;
          return (
            <motion.div
              key={idx}
              className="absolute w-[220px] cursor-pointer overflow-hidden rounded-2xl bg-neutral-900 shadow-2xl"
              style={{ transformStyle: "preserve-3d" }}
              onClick={() => setCurrent(idx)}
              animate={{ x: wrapped * 160, scale: isActive ? 1 : Math.max(0.7, 0.88 - abs * 0.06), rotateY: isActive ? 0 : wrapped < 0 ? 40 : -40, opacity: isActive ? 1 : Math.max(0, 1 - abs * 0.25), zIndex: 100 - abs * 10 }}
              transition={{ type: "spring", stiffness: 280, damping: 28, mass: 0.8 }}
            >
              <div className="relative h-[300px] w-full overflow-hidden">
                <img src={slide.src} alt={slide.alt} className="h-full w-full object-cover" draggable={false} />
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
              </div>
              {showCaption && (
                <div className="p-3 text-white">
                  <p className="truncate text-sm font-semibold">{slide.title}</p>
                  <p className="truncate text-xs text-neutral-400">{slide.subtitle}</p>
                </div>
              )}
            </motion.div>
          );
        })}
      </div>
      <div className="mt-6 flex items-center justify-center gap-4">
        <button onClick={prev} className="rounded-full bg-neutral-800/80 p-2 text-white backdrop-blur-sm transition hover:bg-neutral-700" aria-label="Previous"><ChevronLeft className="h-5 w-5" /></button>
        <div className="flex gap-1.5">
          {slides.map((_, i) => (
            <button key={i} onClick={() => setCurrent(i)} className={cn("h-1.5 rounded-full transition-all", i === current ? "w-5 bg-white" : "w-1.5 bg-neutral-600 hover:bg-neutral-500")} />
          ))}
        </div>
        <button onClick={next} className="rounded-full bg-neutral-800/80 p-2 text-white backdrop-blur-sm transition hover:bg-neutral-700" aria-label="Next"><ChevronRight className="h-5 w-5" /></button>
      </div>
    </div>
  );
}
