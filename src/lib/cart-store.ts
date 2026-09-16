import { useCallback, useEffect, useState } from "react";
import { type Product } from "./products";

export interface CartItem {
  id: string; // unique cart item id or product id
  productId: string;
  name: string;
  price: number;
  image: string;
  quantity: number;
  category?: string | undefined;
  notes?: string | undefined;
}

const CART_STORAGE_KEY = "kayan.cart.v1";
const TABLE_STORAGE_KEY = "kayan.customer_table";
const SESSION_STORAGE_KEY = "kayan.customer_session";
const CART_CHANNEL = "kayan_cart_channel";

function getInitialSessionId(): string {
  if (typeof window === "undefined") return "guest";
  let session = window.localStorage.getItem(SESSION_STORAGE_KEY);
  if (!session) {
    session = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    window.localStorage.setItem(SESSION_STORAGE_KEY, session);
  }
  return session;
}

let memoryTableNumber: number | "" = "";

function getInitialTableNumber(): number | "" {
  if (memoryTableNumber) return memoryTableNumber;
  if (typeof window !== "undefined") {
    try {
      const stored = window.sessionStorage.getItem("kayan.session_table");
      if (stored && !isNaN(Number(stored)) && Number(stored) > 0) {
        memoryTableNumber = Number(stored);
        return memoryTableNumber;
      }
    } catch {
      // ignore
    }
  }
  return "";
}

function readCart(): CartItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CartItem[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeCart(items: CartItem[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event("kayan:cart"));
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CART_CHANNEL);
      ch.postMessage({ type: "CART_UPDATED", payload: items });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export function useCart() {
  const [items, setItems] = useState<CartItem[]>(readCart);
  const [tableNumber, setTableNumberState] = useState<number | "">(getInitialTableNumber);
  const [sessionId] = useState<string>(getInitialSessionId);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const sync = () => {
      setItems(readCart());
    };
    const handleTableChange = (e: Event) => {
      const custom = e as CustomEvent<{ table: number | "" }>;
      if (custom.detail !== undefined) {
        setTableNumberState(custom.detail.table);
      }
    };
    window.addEventListener("kayan:cart", sync);
    window.addEventListener("storage", sync);
    window.addEventListener("kayan:table_change", handleTableChange);

    let ch: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        ch = new BroadcastChannel(CART_CHANNEL);
        ch.onmessage = (e) => {
          if (e.data?.type === "CART_UPDATED") setItems(e.data.payload);
        };
      }
    } catch {
      // ignore
    }

    // Also listen for custom open cart event with optional tab
    const handleOpen = (e: Event) => {
      const custom = e as CustomEvent<{ tab?: "cart" | "orders" }>;
      if (custom.detail?.tab && typeof window !== "undefined") {
        window.sessionStorage.setItem("kayan.cart_active_tab", custom.detail.tab);
      }
      setIsOpen(true);
    };
    const handleToggle = () => setIsOpen((prev) => !prev);
    window.addEventListener("kayan:open_cart", handleOpen);
    window.addEventListener("kayan:toggle_cart", handleToggle);

    return () => {
      window.removeEventListener("kayan:cart", sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("kayan:table_change", handleTableChange);
      window.removeEventListener("kayan:open_cart", handleOpen);
      window.removeEventListener("kayan:toggle_cart", handleToggle);
      ch?.close();
    };
  }, []);

  const setTableNumber = useCallback((table: number | "") => {
    memoryTableNumber = table;
    setTableNumberState(table);
    if (typeof window !== "undefined") {
      try {
        if (table && Number(table) > 0) {
          window.sessionStorage.setItem("kayan.session_table", String(table));
        } else {
          window.sessionStorage.removeItem("kayan.session_table");
        }
        window.dispatchEvent(new CustomEvent("kayan:table_change", { detail: { table } }));
      } catch {
        // ignore
      }
    }
  }, []);

  const addToCart = useCallback(
    (
      product: Product,
      quantity = 1,
      notes?: string,
      originRect?: { x: number; y: number; width?: number; height?: number } | null
    ) => {
      const current = readCart();
      const existingIdx = current.findIndex((item) => item.productId === product.id);

      let next: CartItem[];
      if (existingIdx > -1) {
        next = current.map((item, idx) =>
          idx === existingIdx
            ? { ...item, quantity: item.quantity + quantity, notes: notes || item.notes }
            : item
        );
      } else {
        const newItem: CartItem = {
          id: `cart-${product.id}-${Date.now()}`,
          productId: product.id,
          name: product.name,
          price: product.price,
          image: product.images?.[0] || "",
          quantity,
          category: product.category,
          notes: notes || undefined,
        };
        next = [...current, newItem];
      }

      writeCart(next);
      setItems(next);

      // Dispatch visual event for E-Commerce Snackbar and Flying effect
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("kayan:item_added_to_cart", {
            detail: {
              product,
              quantity,
              notes,
              originRect,
            },
          })
        );
      }
    },
    []
  );

  const updateQuantity = useCallback((productId: string, quantity: number) => {
    const current = readCart();
    if (quantity <= 0) {
      const next = current.filter((item) => item.productId !== productId);
      writeCart(next);
      setItems(next);
      return;
    }

    const next = current.map((item) =>
      item.productId === productId ? { ...item, quantity } : item
    );
    writeCart(next);
    setItems(next);
  }, []);

  const updateNotes = useCallback((productId: string, notes: string) => {
    const current = readCart();
    const next = current.map((item) =>
      item.productId === productId ? { ...item, notes: notes.trim() || undefined } : item
    );
    writeCart(next);
    setItems(next);
  }, []);

  const removeFromCart = useCallback((productId: string) => {
    const current = readCart();
    const next = current.filter((item) => item.productId !== productId);
    writeCart(next);
    setItems(next);
  }, []);

  const clearCart = useCallback(() => {
    writeCart([]);
    setItems([]);
  }, []);

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);
  const totalPrice = items.reduce((sum, i) => sum + i.price * i.quantity, 0);

  const openCart = useCallback((tab?: "cart" | "orders") => {
    if (typeof window !== "undefined") {
      if (tab) window.sessionStorage.setItem("kayan.cart_active_tab", tab);
      window.dispatchEvent(new CustomEvent("kayan:open_cart", { detail: { tab } }));
    }
    setIsOpen(true);
  }, []);
  const closeCart = useCallback(() => setIsOpen(false), []);
  const toggleCart = useCallback(() => setIsOpen((prev) => !prev), []);

  return {
    items,
    totalItems,
    totalPrice,
    tableNumber,
    sessionId,
    isOpen,
    setIsOpen,
    openCart,
    closeCart,
    toggleCart,
    setTableNumber,
    addToCart,
    updateQuantity,
    updateNotes,
    removeFromCart,
    clearCart,
  };
}

export function triggerOpenCart(tab?: "cart" | "orders") {
  if (typeof window !== "undefined") {
    if (tab) window.sessionStorage.setItem("kayan.cart_active_tab", tab);
    window.dispatchEvent(new CustomEvent("kayan:open_cart", { detail: { tab } }));
  }
}

export function triggerToggleCart() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("kayan:toggle_cart"));
  }
}
