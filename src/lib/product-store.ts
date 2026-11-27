import { useCallback, useEffect, useState } from "react";
import { type Product } from "./products";
import { supabase } from "./supabase";
import { demoProducts } from "./demo-data";

export type ReorderResult = {
  ok: boolean;
  error?: string;
};

const STORAGE_KEY = "kayan.products.v4";
const CHANNEL_NAME = "kayan_products_realtime";
const DEMO_OVERRIDE_KEY = "kayan.demo_override";

// Module-level concurrency & sequencing guards shared across all hook instances
let latestFetchSeq = 0;
let activeMutations = 0;
let lastMutationEndedAt = 0;
let lastConfirmedProducts: Product[] | null = null;
let activeSavingCount = 0;

// Per-category serialized latest-wins reorder queues
const categoryOrderVersions = new Map<string, number>();
const pendingCategoryReorders = new Map<
  string,
  { version: number; categoryName: string; items: Product[] }
>();
const processingCategoryQueues = new Set<string>();

function notifySavingListeners(saving: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("kayan:products-saving", { detail: { saving } })
  );
}

function isDemoDisabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(DEMO_OVERRIDE_KEY) === "hidden";
}

export function sortProductsList(list: Product[]): Product[] {
  return [...list].sort((a, b) => {
    const orderA = a.sort_order && a.sort_order > 0 ? a.sort_order : 999999;
    const orderB = b.sort_order && b.sort_order > 0 ? b.sort_order : 999999;
    if (orderA !== orderB) return orderA - orderB;
    const timeDiff =
      new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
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
  const serialized = JSON.stringify(sorted);
  if (window.localStorage.getItem(STORAGE_KEY) === serialized) return;
  window.localStorage.setItem(STORAGE_KEY, serialized);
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

function isMissingRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === "PGRST202" ||
    err.code === "42883" ||
    Boolean(err.message && err.message.toLowerCase().includes("could not find the function"))
  );
}

async function persistCategoryProductsOrderToSupabase(
  categoryName: string,
  orderedItems: Product[]
): Promise<void> {
  const orderedIds = orderedItems.map((p) => p.id);
  const { error: rpcError } = await supabase.rpc("reorder_category_products", {
    target_category: categoryName,
    ordered_ids: orderedIds,
  });

  if (!rpcError) return;

  if (!isMissingRpcError(rpcError)) {
    throw new Error(rpcError.message || "فشل حفظ ترتيب الأصناف");
  }

  // Fallback when RPC migration hasn't been applied yet: batch update rows directly
  const now = new Date().toISOString();
  const results = await Promise.all(
    orderedItems.map((p, idx) =>
      supabase
        .from("products")
        .update({ sort_order: idx + 1, updated_at: now })
        .eq("id", p.id)
    )
  );

  const failed = results.find((r) => r.error);
  if (failed?.error) {
    throw new Error(failed.error.message || "فشل تحديث ترتيب الأصناف في قاعدة البيانات");
  }
}

export function useProducts() {
  const [products, setProducts] = useState<Product[]>(read);
  const [isSavingOrder, setIsSavingOrder] = useState(activeSavingCount > 0);

  // 1. Fetch products from Supabase
  const fetchSupabaseProducts = useCallback(async (force = false) => {
    if (!force && (activeMutations > 0 || Date.now() - lastMutationEndedAt < 1500)) {
      return;
    }

    const seq = ++latestFetchSeq;
    try {
      const { data, error } = await supabase
        .from("products")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });

      if (seq !== latestFetchSeq || (!force && activeMutations > 0)) {
        return;
      }

      if (!error && data && data.length > 0) {
        const mapped: Product[] = data.map((item) => ({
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
              : 0,
          created_at: item.created_at || new Date().toISOString(),
          updated_at: item.updated_at || new Date().toISOString(),
        }));

        const sorted = sortProductsList(mapped);
        const nextJson = JSON.stringify(sorted);
        lastConfirmedProducts = sorted;
        setProducts((prev) => (JSON.stringify(prev) === nextJson ? prev : sorted));
        writeLocal(sorted);
      } else if (!error && (!data || data.length === 0)) {
        if (!isDemoDisabled()) {
          const sortedDemo = sortProductsList(demoProducts);
          const nextJson = JSON.stringify(sortedDemo);
          lastConfirmedProducts = sortedDemo;
          setProducts((prev) => (JSON.stringify(prev) === nextJson ? prev : sortedDemo));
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

    const localSync = () => {
      const next = read();
      const nextJson = JSON.stringify(next);
      setProducts((prev) => (JSON.stringify(prev) === nextJson ? prev : next));
    };
    const savingSync = (e: Event) => {
      const detail = (e as CustomEvent<{ saving: boolean }>).detail;
      setIsSavingOrder(Boolean(detail?.saving));
    };

    window.addEventListener("kayan:products", localSync);
    window.addEventListener("storage", localSync);
    window.addEventListener("kayan:products-saving", savingSync);

    const channelName = `products_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "products" },
        () => {
          if (activeMutations > 0 || Date.now() - lastMutationEndedAt < 1500) {
            return;
          }
          fetchSupabaseProducts();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("kayan:products", localSync);
      window.removeEventListener("storage", localSync);
      window.removeEventListener("kayan:products-saving", savingSync);
      supabase.removeChannel(channel);
    };
  }, [fetchSupabaseProducts]);

  // 3. Upsert product (Supabase + Local Optimistic)
  const upsert = useCallback(async (product: Product) => {
    const current = read();
    const existing = current.find((p) => p.id === product.id);
    const categoryItems = current.filter((p) => p.category === product.category);
    const maxCatOrder = categoryItems.reduce(
      (max, p) => Math.max(max, p.sort_order && p.sort_order > 0 ? p.sort_order : 0),
      0
    );

    const assignedOrder =
      product.sort_order !== undefined && product.sort_order > 0
        ? product.sort_order
        : existing && existing.category === product.category && existing.sort_order
        ? existing.sort_order
        : Math.max(maxCatOrder + 1, categoryItems.length + 1);

    const productWithOrder = { ...product, sort_order: assignedOrder };

    const nextProducts = existing
      ? current.map((p) => (p.id === product.id ? productWithOrder : p))
      : [...current, productWithOrder];

    const sorted = sortProductsList(nextProducts);

    activeMutations++;
    try {
      writeLocal(sorted);
      setProducts(sorted);

      const { error } = await supabase.from("products").upsert({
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

      if (error) {
        console.warn("Supabase product upsert error:", error.message);
      } else {
        lastConfirmedProducts = sorted;
      }
    } catch (err) {
      console.warn("Supabase product upsert warning:", err);
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
      lastMutationEndedAt = Date.now();
    }
  }, []);

  // 4. Remove product (Supabase + Local Optimistic)
  const remove = useCallback(async (id: string) => {
    const current = read();
    const nextProducts = current.filter((p) => p.id !== id);

    activeMutations++;
    try {
      writeLocal(nextProducts);
      setProducts(nextProducts);

      const { error } = await supabase.from("products").delete().eq("id", id);
      if (!error) {
        lastConfirmedProducts = nextProducts;
      }
    } catch (err) {
      console.warn("Supabase product delete warning:", err);
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
      lastMutationEndedAt = Date.now();
    }
  }, []);

  // 5. Reorder products within a single category (independent per category, serialized + rollback)
  const reorderProductsInCategory = useCallback(
    async (categoryName: string, orderedItems: Product[]): Promise<ReorderResult> => {
      const current = read();
      if (!lastConfirmedProducts) {
        lastConfirmedProducts = current;
      }

      const indexed: Product[] = orderedItems.map((item, idx) => ({
        ...item,
        category: item.category, // preserve category assignment
        sort_order: idx + 1,
      }));

      const indexedMap = new Map(indexed.map((p) => [p.id, p]));
      const nextFull = sortProductsList(
        current.map((p) => indexedMap.get(p.id) ?? p)
      );

      const nextVersion = (categoryOrderVersions.get(categoryName) ?? 0) + 1;
      categoryOrderVersions.set(categoryName, nextVersion);
      pendingCategoryReorders.set(categoryName, {
        version: nextVersion,
        categoryName,
        items: indexed,
      });

      // Optimistic local update
      writeLocal(nextFull);
      setProducts(nextFull);

      if (processingCategoryQueues.has(categoryName)) {
        return { ok: true };
      }

      processingCategoryQueues.add(categoryName);
      activeSavingCount++;
      notifySavingListeners(true);
      activeMutations++;

      let finalResult: ReorderResult = { ok: true };

      try {
        while (pendingCategoryReorders.has(categoryName)) {
          const job = pendingCategoryReorders.get(categoryName)!;
          pendingCategoryReorders.delete(categoryName);

          try {
            await persistCategoryProductsOrderToSupabase(job.categoryName, job.items);
            // Update lastConfirmedProducts for this category
            const baseConfirmed = lastConfirmedProducts ?? read();
            const jobMap = new Map(job.items.map((p) => [p.id, p]));
            lastConfirmedProducts = sortProductsList(
              baseConfirmed.map((p) => jobMap.get(p.id) ?? p)
            );
            finalResult = { ok: true };
          } catch (err) {
            const message =
              err instanceof Error ? err.message : "فشل حفظ ترتيب الأصناف";
            const latestVer = categoryOrderVersions.get(categoryName) ?? 0;

            // Only roll back if no newer reorder for this category was queued
            if (!pendingCategoryReorders.has(categoryName) && job.version === latestVer) {
              const rollback = lastConfirmedProducts ?? read();
              writeLocal(rollback);
              setProducts(rollback);
              finalResult = { ok: false, error: message };
            }
          }
        }
      } finally {
        processingCategoryQueues.delete(categoryName);
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
        activeSavingCount = Math.max(0, activeSavingCount - 1);
        if (activeSavingCount === 0) {
          notifySavingListeners(false);
        }
      }

      return finalResult;
    },
    []
  );

  // 6. Legacy-compatible batch reorder (groups by category safely)
  const reorderProducts = useCallback(
    async (orderedItems: Product[]): Promise<ReorderResult> => {
      const byCategory = new Map<string, Product[]>();
      for (const item of orderedItems) {
        const list = byCategory.get(item.category) ?? [];
        list.push(item);
        byCategory.set(item.category, list);
      }

      for (const [cat, items] of byCategory.entries()) {
        const res = await reorderProductsInCategory(cat, items);
        if (!res.ok) return res;
      }
      return { ok: true };
    },
    [reorderProductsInCategory]
  );

  // 7. Move product Up or Down within its own category (synchronized with DnD)
  const moveProduct = useCallback(
    async (
      id: string,
      direction: "up" | "down",
      categoryFilter?: string
    ): Promise<ReorderResult> => {
      const current = read();
      const targetProduct = current.find((p) => p.id === id);
      if (!targetProduct) return { ok: false, error: "الصنف غير موجود" };

      const targetCategory =
        categoryFilter && categoryFilter !== "All"
          ? categoryFilter
          : targetProduct.category;

      const relevant = current.filter((p) => p.category === targetCategory);
      const idx = relevant.findIndex((p) => p.id === id);
      if (idx === -1) return { ok: false, error: "الصنف غير موجود في هذا القسم" };

      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= relevant.length) {
        return { ok: true };
      }

      const updatedRelevant = [...relevant];
      const currentItem = updatedRelevant[idx];
      const swapItem = updatedRelevant[targetIdx];
      if (!currentItem || !swapItem) return { ok: false };

      updatedRelevant[idx] = swapItem;
      updatedRelevant[targetIdx] = currentItem;

      return reorderProductsInCategory(targetCategory, updatedRelevant);
    },
    [reorderProductsInCategory]
  );

  // 8. Load Demo Data
  const loadDemoData = useCallback(async (pushToSupabase = false) => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(DEMO_OVERRIDE_KEY);
    }
    const perCatCounter = new Map<string, number>();
    const withOrders = demoProducts.map((p) => {
      const next = (perCatCounter.get(p.category) ?? 0) + 1;
      perCatCounter.set(p.category, next);
      return {
        ...p,
        sort_order: p.sort_order ?? next,
      };
    });
    const sorted = sortProductsList(withOrders);
    writeLocal(sorted);
    setProducts(sorted);

    if (pushToSupabase) {
      activeMutations++;
      try {
        for (const item of sorted) {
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
        }
        lastConfirmedProducts = sorted;
      } catch {
        // ignore
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }
    }
  }, []);

  // 9. Clear All Products
  const clearAllProducts = useCallback(async (removeFromSupabase = false) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DEMO_OVERRIDE_KEY, "hidden");
    }
    writeLocal([]);
    setProducts([]);

    if (removeFromSupabase) {
      activeMutations++;
      try {
        await supabase.from("products").delete().neq("id", "none");
        lastConfirmedProducts = [];
      } catch {
        // ignore
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }
    }
  }, []);

  const reset = useCallback(async () => {
    writeLocal([]);
    setProducts([]);
  }, []);

  return {
    products,
    isSavingOrder,
    upsert,
    remove,
    reset,
    reorderProducts,
    reorderProductsInCategory,
    moveProduct,
    loadDemoData,
    clearAllProducts,
    refetchProducts: () => fetchSupabaseProducts(true),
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
