import { useEffect, type ReactNode } from "react";
import { ReactLenis, useLenis } from "lenis/react";
import { useRouterState } from "@tanstack/react-router";

interface SmoothScrollProps {
  children: ReactNode;
}

function RouteScrollSync() {
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const lenis = useLenis();

  useEffect(() => {
    if (lenis) {
      if (typeof window !== "undefined") {
        (window as unknown as { lenis?: typeof lenis }).lenis = lenis;
      }
      const id = requestAnimationFrame(() => {
        lenis.scrollTo(0, { immediate: true });
      });
      return () => cancelAnimationFrame(id);
    }
  }, [pathname, lenis]);

  return null;
}

export function SmoothScroll({ children }: SmoothScrollProps) {
  return (
    <ReactLenis
      root
      options={{
        duration: 1.2,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: "vertical",
        gestureOrientation: "vertical",
        smoothWheel: true,
        wheelMultiplier: 1,
        touchMultiplier: 1.5,
        infinite: false,
      }}
    >
      <RouteScrollSync />
      {children}
    </ReactLenis>
  );
}

export { useLenis };
