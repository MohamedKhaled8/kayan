import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

// ─────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────

export type OrderItem = {
  productId: string;
  productName: string;
  productImage: string;
  unitPrice: number;
  quantity: number;
  notes?: string | undefined;
};

export type OrderStatus = "pending" | "approved" | "preparing" | "done";

export type Order = {
  id: string;
  tableNumber: number;
  items: OrderItem[];
  totalPrice: number;
  status: OrderStatus;
  customerSessionId?: string | undefined;
  createdAt: string;
  updatedAt?: string | undefined;
};

// ─────────────────────────────────────────────
// Storage helpers
// ─────────────────────────────────────────────

const STORAGE_KEY = "kayan.orders.v2";
const LEGACY_STORAGE_KEY = "kayan.orders.v1";
const CHANNEL = "kayan_orders_realtime";

function readOrders(): Order[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Order[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOrders(orders: Order[]) {
  if (typeof window === "undefined") return;
  const serialized = JSON.stringify(orders);
  if (window.localStorage.getItem(STORAGE_KEY) === serialized) return;
  window.localStorage.setItem(STORAGE_KEY, serialized);
  window.dispatchEvent(new Event("kayan:orders"));
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CHANNEL);
      ch.postMessage({ type: "ORDERS_UPDATED", payload: orders });
      ch.close();
    }
  } catch {
    // silently ignore
  }
}

// ─────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────

export function useOrders() {
  const [orders, setOrders] = useState<Order[]>(readOrders);

  // 1. Fetch from Supabase
  const fetchSupabaseOrders = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("orders")
        .select("*")
        .order("created_at", { ascending: false });

      if (!error && data) {
        const mapped: Order[] = data.map((row) => ({
          id: row.id,
          tableNumber: Number(row.table_number ?? row.tableNumber) || 1,
          items: Array.isArray(row.items) ? row.items : [],
          totalPrice: Number(row.total_price ?? row.totalPrice) || 0,
          status: (row.status as OrderStatus) || "pending",
          customerSessionId: row.customer_session_id || row.customerSessionId || undefined,
          createdAt: row.created_at || row.createdAt || new Date().toISOString(),
          updatedAt: row.updated_at || row.updatedAt || undefined,
        }));

        const nextJson = JSON.stringify(mapped);
        setOrders((prev) => (JSON.stringify(prev) === nextJson ? prev : mapped));
        writeOrders(mapped);
      }
    } catch {
      // fallback to local
    }
  }, []);

  // 2. Realtime Subscriptions & Cross-Tab Sync
  useEffect(() => {
    fetchSupabaseOrders();

    const sync = () => {
      const next = readOrders();
      const nextJson = JSON.stringify(next);
      setOrders((prev) => (JSON.stringify(prev) === nextJson ? prev : next));
    };
    window.addEventListener("kayan:orders", sync);
    window.addEventListener("storage", sync);

    let ch: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        ch = new BroadcastChannel(CHANNEL);
        ch.onmessage = (e) => {
          if (e.data?.type === "ORDERS_UPDATED") {
            setOrders(e.data.payload);
          } else if (e.data?.type === "ORDER_STATUS_CHANGED") {
            // Local notification event for active tabs
            window.dispatchEvent(
              new CustomEvent("kayan:order_status_change", {
                detail: e.data.payload,
              })
            );
          }
        };
      }
    } catch {
      // ignore
    }

    // Supabase Realtime channel (unique per hook instance to prevent duplicate channel collision)
    const channelName = `orders_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const supabaseChannel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "orders" },
        (payload) => {
          fetchSupabaseOrders();
          if (payload.eventType === "UPDATE" && payload.new) {
            const updated = payload.new as {
              id?: string;
              table_number?: number;
              status?: OrderStatus;
              total_price?: number;
              items?: OrderItem[];
            };
            window.dispatchEvent(
              new CustomEvent("kayan:order_status_change", {
                detail: {
                  id: updated.id,
                  tableNumber: updated.table_number,
                  status: updated.status,
                  totalPrice: updated.total_price,
                  items: updated.items,
                },
              })
            );
          }
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("kayan:orders", sync);
      window.removeEventListener("storage", sync);
      ch?.close();
      supabase.removeChannel(supabaseChannel);
    };
  }, [fetchSupabaseOrders]);

  // 3. Place new order (Local + Supabase)
  const placeOrder = useCallback(
    async (
      tableNumber: number,
      items: OrderItem[],
      customerSessionId?: string
    ): Promise<Order> => {
      const total = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
      const now = new Date().toISOString();
      const order: Order = {
        id: `order-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        tableNumber,
        items,
        totalPrice: total,
        status: "pending",
        customerSessionId: customerSessionId || undefined,
        createdAt: now,
        updatedAt: now,
      };

      const current = readOrders();
      const updated = [order, ...current];
      writeOrders(updated);
      setOrders(updated);

      // Async write to Supabase
      try {
        await supabase.from("orders").upsert({
          id: order.id,
          table_number: order.tableNumber,
          items: order.items,
          total_price: order.totalPrice,
          status: order.status,
          customer_session_id: order.customerSessionId || null,
          created_at: order.createdAt,
          updated_at: order.createdAt,
        });
      } catch (err) {
        console.warn("Supabase placeOrder warning:", err);
      }

      return order;
    },
    []
  );

  // 4. Update order status (Admin approval / preparation / done)
  const updateStatus = useCallback(async (id: string, status: OrderStatus) => {
    const now = new Date().toISOString();
    const current = readOrders();
    const targetOrder = current.find((o) => o.id === id);
    const updated = current.map((o) =>
      o.id === id ? { ...o, status, updatedAt: now } : o
    );

    writeOrders(updated);
    setOrders(updated);

    // Broadcast status change
    try {
      if ("BroadcastChannel" in window) {
        const ch = new BroadcastChannel(CHANNEL);
        ch.postMessage({
          type: "ORDER_STATUS_CHANGED",
          payload: { id, status, tableNumber: targetOrder?.tableNumber, totalPrice: targetOrder?.totalPrice },
        });
        ch.close();
      }
    } catch {
      // ignore
    }

    // Local custom event
    window.dispatchEvent(
      new CustomEvent("kayan:order_status_change", {
        detail: { id, status, tableNumber: targetOrder?.tableNumber, totalPrice: targetOrder?.totalPrice },
      })
    );

    // Async write to Supabase
    try {
      await supabase
        .from("orders")
        .update({ status, updated_at: now })
        .eq("id", id);
    } catch (err) {
      console.warn("Supabase updateStatus warning:", err);
    }
  }, []);

  // 5. Remove single order
  const removeOrder = useCallback(async (id: string) => {
    const current = readOrders();
    const updated = current.filter((o) => o.id !== id);
    writeOrders(updated);
    setOrders(updated);

    try {
      await supabase.from("orders").delete().eq("id", id);
    } catch (err) {
      console.warn("Supabase removeOrder warning:", err);
    }
  }, []);

  // 6. Clear all orders
  const clearAll = useCallback(async () => {
    writeOrders([]);
    setOrders([]);

    try {
      await supabase.from("orders").delete().neq("id", "none");
    } catch (err) {
      console.warn("Supabase clearAll warning:", err);
    }
  }, []);

  return { orders, placeOrder, updateStatus, removeOrder, clearAll };
}
