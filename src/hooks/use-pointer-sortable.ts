import { useCallback, useEffect, useRef, useState } from "react";

export type DropPosition = "before" | "after";

export interface UsePointerSortableOptions<T extends { id: string }> {
  items: T[];
  disabled?: boolean;
  onReorder: (nextItems: T[]) => void | Promise<unknown>;
}

/**
 * Lightweight, RTL-safe pointer-events drag-and-drop hook for vertical lists.
 * Works identically on mouse and touch, supports auto-scroll near viewport edges,
 * and restricts drag initiation strictly to the dedicated drag handle.
 */
export function usePointerSortable<T extends { id: string }>({
  items,
  disabled = false,
  onReorder,
}: UsePointerSortableOptions<T>) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<DropPosition>("before");
  const [dragOffsetY, setDragOffsetY] = useState(0);

  const itemRefs = useRef<Map<string, HTMLElement>>(new Map());
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const dragStateRef = useRef<{
    activeId: string;
    startY: number;
    currentY: number;
    overId: string | null;
    dropPosition: DropPosition;
    rafId: number | null;
  } | null>(null);

  const registerItem = useCallback((id: string) => {
    return (el: HTMLElement | null) => {
      if (el) {
        itemRefs.current.set(id, el);
      } else {
        itemRefs.current.delete(id);
      }
    };
  }, []);

  const computeDropTarget = useCallback((clientY: number, draggedId: string) => {
    const currentItems = itemsRef.current;
    let bestId: string | null = null;
    let bestPos: DropPosition = "before";
    let minDistance = Infinity;

    for (const item of currentItems) {
      if (item.id === draggedId) continue;
      const el = itemRefs.current.get(item.id);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.height === 0) continue;

      const midY = rect.top + rect.height / 2;
      const dist = Math.abs(clientY - midY);

      if (clientY >= rect.top && clientY <= rect.bottom) {
        return {
          overId: item.id,
          dropPosition: clientY < midY ? ("before" as const) : ("after" as const),
        };
      }

      if (dist < minDistance) {
        minDistance = dist;
        bestId = item.id;
        bestPos = clientY < midY ? "before" : "after";
      }
    }

    return { overId: bestId, dropPosition: bestPos };
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (dragStateRef.current?.rafId != null) {
      cancelAnimationFrame(dragStateRef.current.rafId);
      dragStateRef.current.rafId = null;
    }
  }, []);

  const cleanupDrag = useCallback(() => {
    stopAutoScroll();
    dragStateRef.current = null;
    setActiveId(null);
    setOverId(null);
    setDragOffsetY(0);
    if (typeof document !== "undefined") {
      document.body.style.userSelect = "";
    }
  }, [stopAutoScroll]);

  useEffect(() => {
    if (!activeId) return;

    const runAutoScroll = () => {
      const state = dragStateRef.current;
      if (!state) return;

      const edgeThreshold = 84;
      const maxSpeed = 14;
      const vh = window.innerHeight;
      let delta = 0;

      if (state.currentY < edgeThreshold) {
        const ratio = (edgeThreshold - state.currentY) / edgeThreshold;
        delta = -Math.ceil(ratio * maxSpeed);
      } else if (state.currentY > vh - edgeThreshold) {
        const ratio = (state.currentY - (vh - edgeThreshold)) / edgeThreshold;
        delta = Math.ceil(ratio * maxSpeed);
      }

      if (delta !== 0) {
        window.scrollBy(0, delta);
        const target = computeDropTarget(state.currentY, state.activeId);
        state.overId = target.overId;
        state.dropPosition = target.dropPosition;
        setOverId(target.overId);
        setDropPosition(target.dropPosition);
      }

      state.rafId = requestAnimationFrame(runAutoScroll);
    };

    if (dragStateRef.current) {
      dragStateRef.current.rafId = requestAnimationFrame(runAutoScroll);
    }

    const handlePointerMove = (e: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      state.currentY = e.clientY;
      setDragOffsetY(e.clientY - state.startY);

      const target = computeDropTarget(e.clientY, state.activeId);
      state.overId = target.overId;
      state.dropPosition = target.dropPosition;
      setOverId(target.overId);
      setDropPosition(target.dropPosition);
    };

    const handlePointerUp = () => {
      const state = dragStateRef.current;
      if (!state) {
        cleanupDrag();
        return;
      }

      const { activeId: draggedId, overId: targetId, dropPosition: pos } = state;
      cleanupDrag();

      if (!targetId || draggedId === targetId) return;

      const currentItems = [...itemsRef.current];
      const fromIndex = currentItems.findIndex((i) => i.id === draggedId);
      const toIndexRaw = currentItems.findIndex((i) => i.id === targetId);
      if (fromIndex === -1 || toIndexRaw === -1) return;

      const [moved] = currentItems.splice(fromIndex, 1);
      if (!moved) return;

      const newTargetIndex = currentItems.findIndex((i) => i.id === targetId);
      const insertIndex = pos === "after" ? newTargetIndex + 1 : newTargetIndex;
      currentItems.splice(insertIndex, 0, moved);

      void onReorderRef.current(currentItems);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cleanupDrag();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", cleanupDrag);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      stopAutoScroll();
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", cleanupDrag);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeId, cleanupDrag, computeDropTarget, stopAutoScroll]);

  const getHandleProps = useCallback(
    (id: string) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (disabled) return;
        if (e.button !== 0 && e.pointerType === "mouse") return;
        e.preventDefault();
        e.stopPropagation();

        if (typeof document !== "undefined") {
          document.body.style.userSelect = "none";
        }

        dragStateRef.current = {
          activeId: id,
          startY: e.clientY,
          currentY: e.clientY,
          overId: id,
          dropPosition: "before",
          rafId: null,
        };

        setActiveId(id);
        setOverId(id);
        setDropPosition("before");
        setDragOffsetY(0);
      },
      style: { touchAction: "none" as const },
    }),
    [disabled]
  );

  return {
    activeId,
    overId,
    dropPosition,
    dragOffsetY,
    registerItem,
    getHandleProps,
  };
}
