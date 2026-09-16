import { useCallback, useEffect, useState } from "react";
import { type Product } from "./products";
import { supabase } from "./supabase";
import { demoProducts } from "./demo-data";

const STORAGE_KEY = "kayan.products.v4";
const CHANNEL_NAME = "kayan_products_realtime";
const DEMO_OVERRIDE_KEY = "kayan.demo_override";

function isDemoDisabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(DEMO_OVERRIDE_KEY) === "hidden";
}

export function sortProductsList(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    const orderA = a.sort_order ?? 999999;
    const orderB = b.sort_order ?? 999999;
    if (orderA !== orderB) return orderA - orderB;
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });
}

function read(): Product[] {
  if (typeof window === "undefined") return sortProductsList(demoProducts);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return isDemoDisabled() ? [] : sortProductsList(demoProducts);
    }
    const parsed = JSON.parse(raw) as Product[];
    if (Array.isArray(parsed) && parsed.length > 0) return sortProductsList(parsed);
    return isDemoDisabled() ? [] : sortProductsList(demoProducts);
  } catch {
    return isDemoDisabled() ? [] : sortProductsList(demoProducts);
  }
}

function writeLocal(products: Product[]) {
  if (typeof window === "undefined") return;
  const sorted = sortProductsList(products);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sorted));
  window.dispatchEvent(new Event("kayan:products"));

  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage({ type: "PRODUCTS_UPDATED", payload: sorted });
      channel.close();
    }
  } catch {
    // ignore
  }
}

export function useProducts() {
  const [products, setProducts] = useState<Product[]>(read);

  // 1. Fetch products from Supabase
  const fetchSupabaseProducts = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from("products")
        .select("*");

      if (!error && data && data.length > 0) {
        const mapped: Product[] = data.map((item, idx) => ({
          id: item.id,
          name: item.name,
          description: item.description || "",
          price: Number(item.price) || 0,
          category: item.category || "Hot Drinks",
          images: Array.isArray(item.images) ? item.images : [],
          featured: Boolean(item.featured),
          preparation_time: item.preparation_time || "",
          calories: item.calories ? Number(item.calories) : undefined,
          sort_order:
            item.sort_order !== undefined && item.sort_order !== null
              ? Number(item.sort_order)
              : idx + 1,
          created_at: item.created_at || new Date().toISOString(),
          updated_at: item.updated_at || new Date().toISOString(),
        }));

        const sorted = sortProductsList(mapped);
        setProducts(sorted);
        writeLocal(sorted);
      } else if (!error && (!data || data.length === 0)) {
        if (!isDemoDisabled()) {
          const sortedDemo = sortProductsList(demoProducts);
          setProducts(sortedDemo);
          writeLocal(sortedDemo);
        }
      }
    } catch {
      // fallback to local
    }
  }, []);

  // 2. Setup Realtime subscription via Supabase
  useEffect(() => {
    fetchSupabaseProducts();

    const localSync = () => setProducts(read());
    window.addEventListener("kayan:products", localSync);
    window.addEventListener("storage", localSync);

    // Supabase Realtime channel (unique per instance)
    const channelName = `products_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          fetchSupabaseProducts();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("kayan:products", localSync);
      window.removeEventListener("storage", localSync);
      supabase.removeChannel(channel);
    };
  }, [fetchSupabaseProducts]);

  // 3. Upsert product (Supabase + Local Optimistic)
  const upsert = useCallback(
    async (product: Product) => {
      const current = read();
      const exists = current.some((p) => p.id === product.id);
      const assignedOrder =
        product.sort_order !== undefined
          ? product.sort_order
          : exists
          ? current.find((p) => p.id === product.id)?.sort_order ?? current.length + 1
          : current.length + 1;

      const productWithOrder = { ...product, sort_order: assignedOrder };

      const nextProducts = exists
        ? current.map((p) => (p.id === product.id ? productWithOrder : p))
        : [{ ...productWithOrder }, ...current];

      const sorted = sortProductsList(nextProducts);

      // Optimistic update
      writeLocal(sorted);
      setProducts(sorted);

      // Async save to Supabase
      try {
        await supabase.from("products").upsert({
          id: productWithOrder.id,
          name: productWithOrder.name,
          description: productWithOrder.description || "",
          price: Number(productWithOrder.price) || 0,
          category: productWithOrder.category,
          images: productWithOrder.images || [],
          featured: Boolean(productWithOrder.featured),
          preparation_time: productWithOrder.preparation_time || "",
          calories: productWithOrder.calories || 0,
          sort_order: productWithOrder.sort_order ?? 0,
          updated_at: new Date().toISOString(),
        });
      } catch (err) {
        // Fallback without sort_order if column not yet in remote table
        try {
          await supabase.from("products").upsert({
            id: product.id,
            name: product.name,
            description: product.description || "",
            price: Number(product.price) || 0,
            category: product.category,
            images: product.images || [],
            featured: Boolean(product.featured),
            preparation_time: product.preparation_time || "",
            calories: product.calories || 0,
            updated_at: new Date().toISOString(),
          });
        } catch {
          console.warn("Supabase product upsert warning:", err);
        }
      }
    },
    []
  );

  // 4. Remove product (Supabase + Local Optimistic)
  const remove = useCallback(
    async (id: string) => {
      const current = read();
      const nextProducts = current.filter((p) => p.id !== id);
      writeLocal(nextProducts);
      setProducts(nextProducts);

      try {
        await supabase.from("products").delete().eq("id", id);
      } catch (err) {
        console.warn("Supabase product delete warning:", err);
      }
    },
    []
  );

  // 5. Reorder products in batch
  const reorderProducts = useCallback(
    async (orderedItems: Product[]) => {
      const indexed = orderedItems.map((item, idx) => ({
        ...item,
        sort_order: idx + 1,
      }));

      // Combine with any items not in the orderedItems list
      const current = read();
      const orderedIds = new Set(indexed.map((p) => p.id));
      const remaining = current
        .filter((p) => !orderedIds.has(p.id))
        .map((p, idx) => ({ ...p, sort_order: indexed.length + idx + 1 }));

      const fullList = sortProductsList([...indexed, ...remaining]);
      writeLocal(fullList);
      setProducts(fullList);

      // Async update in Supabase
      for (const p of indexed) {
        try {
          await supabase.from("products").update({
            sort_order: p.sort_order,
            updated_at: new Date().toISOString(),
          }).eq("id", p.id);
        } catch {
          // ignore
        }
      }
    },
    []
  );

  // 6. Move product Up or Down within its category or list
  const moveProduct = useCallback(
    async (id: string, direction: "up" | "down", categoryFilter?: string) => {
      const current = read();
      const relevant = categoryFilter && categoryFilter !== "All"
        ? current.filter((p) => p.category === categoryFilter)
        : current;

      const idx = relevant.findIndex((p) => p.id === id);
      if (idx === -1) return;

      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= relevant.length) return;

      // Swap
      const updatedRelevant = [...relevant];
      const currentItem = updatedRelevant[idx];
      const targetItem = updatedRelevant[targetIdx];
      if (!currentItem || !targetItem) return;

      updatedRelevant[idx] = targetItem;
      updatedRelevant[targetIdx] = currentItem;

      // Assign sequential sort_orders
      updatedRelevant.forEach((item, index) => {
        item.sort_order = index + 1;
      });

      // Merge back
      const idMap = new Map(updatedRelevant.map((p) => [p.id, p]));
      const nextFull = current.map((p) => idMap.get(p.id) || p);
      const sorted = sortProductsList(nextFull);

      writeLocal(sorted);
      setProducts(sorted);

      // Sync the two swapped items with Supabase
      try {
        await Promise.all([
          supabase.from("products").update({ sort_order: currentItem.sort_order }).eq("id", currentItem.id),
          supabase.from("products").update({ sort_order: targetItem.sort_order }).eq("id", targetItem.id),
        ]);
      } catch {
        // ignore
      }
    },
    []
  );

  // 7. Load Demo Data
  const loadDemoData = useCallback(async (pushToSupabase = false) => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(DEMO_OVERRIDE_KEY);
    }
    const withOrders = demoProducts.map((p, idx) => ({
      ...p,
      sort_order: p.sort_order ?? idx + 1,
    }));
    const sorted = sortProductsList(withOrders);
    writeLocal(sorted);
    setProducts(sorted);

    if (pushToSupabase) {
      for (const item of sorted) {
        try {
          await supabase.from("products").upsert({
            id: item.id,
            name: item.name,
            description: item.description || "",
            price: Number(item.price) || 0,
            category: item.category,
            images: item.images || [],
            featured: Boolean(item.featured),
            preparation_time: item.preparation_time || "",
            calories: item.calories || 0,
            sort_order: item.sort_order ?? 0,
            updated_at: new Date().toISOString(),
          });
        } catch {
          // ignore
        }
      }
    }
  }, []);

  // 8. Clear All Products
  const clearAllProducts = useCallback(async (removeFromSupabase = false) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DEMO_OVERRIDE_KEY, "hidden");
    }
    writeLocal([]);
    setProducts([]);

    if (removeFromSupabase) {
      try {
        await supabase.from("products").delete().neq("id", "none");
      } catch {
        // ignore
      }
    }
  }, []);

  const reset = useCallback(async () => {
    writeLocal([]);
    setProducts([]);
  }, []);

  return { 
    products, 
    upsert, 
    remove, 
    reset,
    reorderProducts,
    moveProduct,
    loadDemoData,
    clearAllProducts
  };
}

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^\w\u0621-\u064A0-9]+/g, "-")
      .replace(/^-|-$/g, "") || `product-${Date.now()}`
  );
}
