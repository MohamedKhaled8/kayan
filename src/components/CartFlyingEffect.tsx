import { useEffect, useState } from "react";
import { type Product } from "@/lib/products";
import { getOptimizedImageUrl } from "@/lib/cloudinary";

interface FlyingParticle {
  id: number;
  imageUrl: string;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
}

export function CartFlyingEffect() {
  const [particles, setParticles] = useState<FlyingParticle[]>([]);

  useEffect(() => {
    const handleItemAdded = (e: Event) => {
      const customEvent = e as CustomEvent<{
        product: Product;
        quantity: number;
        originRect?: { x: number; y: number; width?: number; height?: number } | null;
      }>;

      const detail = customEvent.detail;
      if (!detail || !detail.product) return;

      const img = detail.product.images?.[0] || "";

      // 1. Determine start coordinates
      let startX = window.innerWidth / 2 - 25;
      let startY = window.innerHeight / 2 - 25;

      if (detail.originRect) {
        startX = detail.originRect.x + (detail.originRect.width || 50) / 2 - 25;
        startY = detail.originRect.y + (detail.originRect.height || 50) / 2 - 25;
      }

      // 2. Find best target (Floating cart button or Header cart button)
      let targetEl = document.querySelector('[data-cart-target="floating"]');
      if (!targetEl || targetEl.getBoundingClientRect().width === 0) {
        targetEl = document.querySelector('[data-cart-target="header"]');
      }

      let targetX = window.innerWidth - 65;
      let targetY = 25;

      if (targetEl) {
        const rect = targetEl.getBoundingClientRect();
        targetX = rect.left + rect.width / 2 - 20;
        targetY = rect.top + rect.height / 2 - 20;
      }

      const id = Date.now() + Math.random();
      const newParticle: FlyingParticle = {
        id,
        imageUrl: img,
        startX,
        startY,
        targetX,
        targetY,
      };

      setParticles((prev) => [...prev, newParticle]);

      // Remove particle after animation completes and trigger cart bump
      setTimeout(() => {
        setParticles((prev) => prev.filter((p) => p.id !== id));
        window.dispatchEvent(new Event("kayan:cart_bump"));
      }, 650);
    };

    window.addEventListener("kayan:item_added_to_cart", handleItemAdded);
    return () => {
      window.removeEventListener("kayan:item_added_to_cart", handleItemAdded);
    };
  }, []);

  if (particles.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[9999] overflow-hidden">
      {particles.map((p) => (
        <FlyingItem key={p.id} particle={p} />
      ))}
    </div>
  );
}

function FlyingItem({ particle }: { particle: FlyingParticle }) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    // Trigger transition on next animation frame
    const frame = requestAnimationFrame(() => {
      setActive(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const deltaX = particle.targetX - particle.startX;
  const deltaY = particle.targetY - particle.startY;

  return (
    <div
      style={{
        left: `${particle.startX}px`,
        top: `${particle.startY}px`,
        transform: active
          ? `translate3d(${deltaX}px, ${deltaY}px, 0) scale(0.2) rotate(360deg)`
          : "translate3d(0, 0, 0) scale(1) rotate(0deg)",
        opacity: active ? 0.3 : 1,
        transition: "transform 0.62s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.62s ease-in",
      }}
      className="fixed size-12 overflow-hidden rounded-2xl border-2 border-[#DFBA73] bg-[#0B0705] shadow-[0_10px_30px_rgba(223,186,115,0.7)] will-change-transform"
    >
      {particle.imageUrl ? (
        <img
          src={getOptimizedImageUrl(particle.imageUrl, 100)}
          alt=""
          className="size-full object-cover"
        />
      ) : (
        <div className="size-full bg-gradient-to-br from-[#DFBA73] to-[#99742a]" />
      )}
    </div>
  );
}
