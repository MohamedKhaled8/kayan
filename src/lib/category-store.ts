import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";
import { demoCategories } from "./demo-data";

export interface CategoryItem {
  id: string;
  name: string;
  description?: string;
  icon?: string;
  sort_order?: number;
  createdAt: string;
}

export type ReorderResult = {
  ok: boolean;
  error?: string;
};

export const defaultCategories: CategoryItem[] = demoCategories;

const STORAGE_KEY = "kayan.categories.v4";
const CHANNEL_NAME = "kayan_categories_realtime";
const DEMO_OVERRIDE_KEY = "kayan.demo_override";

// Module-level concurrency & sequencing guards shared across all hook instances
let latestFetchSeq = 0;
let activeMutations = 0;
let lastMutationEndedAt = 0;
let latestOrderVersion = 0;
let isProcessingReorder = false;
let pendingReorder: { version: number; items: CategoryItem[] } | null = null;
let lastConfirmedCategories: CategoryItem[] | null = null;
let activeSavingCount = 0;

function notifySavingListeners(saving: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("kayan:categories-saving", { detail: { saving } })
  );
}

export function sortCategoriesList(list: CategoryItem[]): CategoryItem[] {
  return [...list].sort((a, b) => {
    const orderA = a.sort_order && a.sort_order > 0 ? a.sort_order : 999999;
    const orderB = b.sort_order && b.sort_order > 0 ? b.sort_order : 999999;
    if (orderA !== orderB) return orderA - orderB;
    const timeA = new Date(a.createdAt || 0).getTime();
    const timeB = new Date(b.createdAt || 0).getTime();
    if (timeA !== timeB) return timeA - timeB;
    return a.id.localeCompare(b.id);
  });
}

function isDemoDisabled(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(DEMO_OVERRIDE_KEY) === "hidden";
}

function readCategories(): CategoryItem[] {
  if (typeof window === "undefined") return sortCategoriesList(demoCategories);
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return isDemoDisabled() ? [] : sortCategoriesList(demoCategories);
    const parsed = JSON.parse(raw) as CategoryItem[];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return sortCategoriesList(parsed);
    }
    return isDemoDisabled() ? [] : sortCategoriesList(demoCategories);
  } catch {
    return isDemoDisabled() ? [] : sortCategoriesList(demoCategories);
  }
}

function writeLocal(categories: CategoryItem[]) {
  if (typeof window === "undefined") return;
  const sorted = sortCategoriesList(categories);
  const serialized = JSON.stringify(sorted);
  if (window.localStorage.getItem(STORAGE_KEY) === serialized) return;
  window.localStorage.setItem(STORAGE_KEY, serialized);
  window.dispatchEvent(new Event("kayan:categories"));

  try {
    if ("BroadcastChannel" in window) {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channel.postMessage({ type: "CATEGORIES_UPDATED", payload: sorted });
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

async function persistCategoryOrderToSupabase(ordered: CategoryItem[]): Promise<void> {
  const orderedIds = ordered.map((c) => c.id);
  const { error: rpcError } = await supabase.rpc("reorder_categories", {
    ordered_ids: orderedIds,
  });

  if (!rpcError) return;

  if (!isMissingRpcError(rpcError)) {
    throw new Error(rpcError.message || "فشل حفظ ترتيب الأقسام");
  }

  // Fallback when RPC migration hasn't been applied yet: update rows directly
  const now = new Date().toISOString();
  const results = await Promise.all(
    ordered.map((cat, idx) =>
      supabase
        .from("categories")
        .update({ sort_order: idx + 1, updated_at: now })
        .eq("id", cat.id)
    )
  );

  const failed = results.find((r) => r.error);
  if (failed?.error) {
    throw new Error(failed.error.message || "فشل تحديث ترتيب الأقسام في قاعدة البيانات");
  }
}

export function useCategories() {
  const [categories, setCategories] = useState<CategoryItem[]>(readCategories);
  const [isSavingOrder, setIsSavingOrder] = useState(activeSavingCount > 0);

  // 1. Fetch initial categories from Supabase
  const fetchSupabaseCategories = useCallback(async (force = false) => {
    if (!force && (activeMutations > 0 || Date.now() - lastMutationEndedAt < 1500)) {
      return;
    }

    const seq = ++latestFetchSeq;
    try {
      const { data, error } = await supabase
        .from("categories")
        .select("*")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true });

      // Discard stale response or response that arrived during an active mutation
      if (seq !== latestFetchSeq || (!force && activeMutations > 0)) {
        return;
      }

      if (!error && data && data.length > 0) {
        const mapped: CategoryItem[] = sortCategoriesList(
          data.map((item) => ({
            id: item.id,
            name: item.name,
            description: item.description || "",
            icon: item.icon || "Coffee",
            sort_order:
              item.sort_order !== undefined && item.sort_order !== null
                ? Number(item.sort_order)
                : 0,
            createdAt: item.created_at || new Date().toISOString(),
          }))
        );
        const nextJson = JSON.stringify(mapped);
        lastConfirmedCategories = mapped;
        setCategories((prev) => (JSON.stringify(prev) === nextJson ? prev : mapped));
        writeLocal(mapped);
      } else if (!error && (!data || data.length === 0)) {
        if (!isDemoDisabled()) {
          const sortedDemo = sortCategoriesList(demoCategories);
          const nextJson = JSON.stringify(sortedDemo);
          lastConfirmedCategories = sortedDemo;
          setCategories((prev) => (JSON.stringify(prev) === nextJson ? prev : sortedDemo));
          writeLocal(sortedDemo);
        }
      }
    } catch {
      // fallback to local cache
    }
  }, []);

  // 2. Realtime subscription via Supabase + local events
  useEffect(() => {
    fetchSupabaseCategories();

    const localSync = () => {
      const next = readCategories();
      const nextJson = JSON.stringify(next);
      setCategories((prev) => (JSON.stringify(prev) === nextJson ? prev : next));
    };
    const savingSync = (e: Event) => {
      const detail = (e as CustomEvent<{ saving: boolean }>).detail;
      setIsSavingOrder(Boolean(detail?.saving));
    };

    window.addEventListener("kayan:categories", localSync);
    window.addEventListener("storage", localSync);
    window.addEventListener("kayan:categories-saving", savingSync);

    const channelName = `categories_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "categories" },
        () => {
          if (activeMutations > 0 || Date.now() - lastMutationEndedAt < 1500) {
            return;
          }
          fetchSupabaseCategories();
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("kayan:categories", localSync);
      window.removeEventListener("storage", localSync);
      window.removeEventListener("kayan:categories-saving", savingSync);
      supabase.removeChannel(channel);
    };
  }, [fetchSupabaseCategories]);

  // 3. Add Category (Supabase + Local)
  const addCategory = useCallback(
    async (name: string, description = "", icon = "Coffee") => {
      const trimmed = name.trim();
      if (!trimmed) return null;

      const current = readCategories();
      const id =
        trimmed
          .toLowerCase()
          .replace(/[^\w\u0621-\u064A0-9]+/g, "-")
          .replace(/^-|-$/g, "") || `cat-${Date.now()}`;

      const uniqueId = current.some((c) => c.id === id)
        ? `${id}-${Date.now().toString().slice(-4)}`
        : id;

      const maxOrder = current.reduce(
        (max, c) => Math.max(max, c.sort_order && c.sort_order > 0 ? c.sort_order : 0),
        0
      );
      const nextOrder = Math.max(maxOrder + 1, current.length + 1);

      const newCategory: CategoryItem = {
        id: uniqueId,
        name: trimmed,
        description: description.trim(),
        icon,
        sort_order: nextOrder,
        createdAt: new Date().toISOString(),
      };

      const updated = sortCategoriesList([...current, newCategory]);
      activeMutations++;
      try {
        writeLocal(updated);
        setCategories(updated);

        const { error } = await supabase.from("categories").insert({
          id: uniqueId,
          name: trimmed,
          description: description.trim(),
          icon,
          sort_order: nextOrder,
          created_at: newCategory.createdAt,
          updated_at: newCategory.createdAt,
        });

        if (error) {
          console.warn("Supabase insert category error:", error.message);
        } else {
          lastConfirmedCategories = updated;
        }
      } catch (err) {
        console.warn("Supabase insert category warning:", err);
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }

      return newCategory;
    },
    []
  );

  // 4. Update Category
  const updateCategory = useCallback(
    async (id: string, updates: Partial<Omit<CategoryItem, "id" | "createdAt">>) => {
      const current = readCategories();
      const updated = sortCategoriesList(
        current.map((c) => (c.id === id ? { ...c, ...updates } : c))
      );

      activeMutations++;
      try {
        writeLocal(updated);
        setCategories(updated);

        const payload: Record<string, unknown> = {
          updated_at: new Date().toISOString(),
        };
        if (updates.name !== undefined) payload["name"] = updates.name;
        if (updates.description !== undefined) payload["description"] = updates.description;
        if (updates.icon !== undefined) payload["icon"] = updates.icon;
        if (updates.sort_order !== undefined) payload["sort_order"] = updates.sort_order;

        const { error } = await supabase
          .from("categories")
          .update(payload)
          .eq("id", id);

        if (error) {
          console.warn("Supabase update category error:", error.message);
        } else {
          lastConfirmedCategories = updated;
        }
      } catch (err) {
        console.warn("Supabase update category warning:", err);
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }
    },
    []
  );

  // 5. Remove Category
  const removeCategory = useCallback(async (id: string) => {
    const current = readCategories();
    const updated = current.filter((c) => c.id !== id);

    activeMutations++;
    try {
      writeLocal(updated);
      setCategories(updated);

      const { error } = await supabase.from("categories").delete().eq("id", id);
      if (!error) {
        lastConfirmedCategories = updated;
      }
    } catch (err) {
      console.warn("Supabase delete category warning:", err);
    } finally {
      activeMutations = Math.max(0, activeMutations - 1);
      lastMutationEndedAt = Date.now();
    }
  }, []);

  // 6. Reorder Categories (serialized latest-wins with rollback on failure)
  const reorderCategories = useCallback(
    async (orderedItems: CategoryItem[]): Promise<ReorderResult> => {
      if (!lastConfirmedCategories) {
        lastConfirmedCategories = readCategories();
      }

      const indexed: CategoryItem[] = orderedItems.map((cat, idx) => ({
        ...cat,
        sort_order: idx + 1,
      }));

      const myVersion = ++latestOrderVersion;
      pendingReorder = { version: myVersion, items: indexed };

      // Immediate optimistic update
      writeLocal(indexed);
      setCategories(indexed);

      if (isProcessingReorder) {
        // An active save loop will pick up pendingReorder
        return { ok: true };
      }

      isProcessingReorder = true;
      activeSavingCount++;
      notifySavingListeners(true);
      activeMutations++;

      let finalResult: ReorderResult = { ok: true };

      try {
        while (pendingReorder) {
          const job = pendingReorder;
          pendingReorder = null;

          try {
            await persistCategoryOrderToSupabase(job.items);
            lastConfirmedCategories = job.items;
            finalResult = { ok: true };
          } catch (err) {
            const message =
              err instanceof Error ? err.message : "فشل حفظ ترتيب الأقسام";

            // Only roll back if no newer reorder was queued after this failed job
            if (!pendingReorder && job.version === latestOrderVersion) {
              const rollback = lastConfirmedCategories ?? readCategories();
              writeLocal(rollback);
              setCategories(rollback);
              finalResult = { ok: false, error: message };
            }
          }
        }
      } finally {
        isProcessingReorder = false;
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

  // 7. Move single Category Up or Down (uses identical reorderCategories pipeline)
  const moveCategory = useCallback(
    async (id: string, direction: "up" | "down"): Promise<ReorderResult> => {
      const current = readCategories();
      const idx = current.findIndex((c) => c.id === id);
      if (idx === -1) return { ok: false, error: "القسم غير موجود" };

      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= current.length) {
        return { ok: true };
      }

      const next = [...current];
      const moved = next[idx];
      const target = next[targetIdx];
      if (!moved || !target) return { ok: false };

      next[idx] = target;
      next[targetIdx] = moved;

      return reorderCategories(next);
    },
    [reorderCategories]
  );

  // 8. Load Demo Categories
  const loadDemoCategories = useCallback(async (pushToSupabase = true) => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(DEMO_OVERRIDE_KEY);
    }
    const withOrder = demoCategories.map((c, idx) => ({
      ...c,
      sort_order: idx + 1,
    }));
    writeLocal(withOrder);
    setCategories(withOrder);

    if (pushToSupabase) {
      activeMutations++;
      try {
        for (const cat of withOrder) {
          await supabase.from("categories").upsert({
            id: cat.id,
            name: cat.name,
            description: cat.description || "",
            icon: cat.icon || "Coffee",
            sort_order: cat.sort_order,
            created_at: cat.createdAt,
            updated_at: cat.createdAt,
          });
        }
        lastConfirmedCategories = withOrder;
      } catch {
        // ignore
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }
    }
  }, []);

  // 9. Clear All Categories
  const clearAllCategories = useCallback(async (removeFromSupabase = false) => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(DEMO_OVERRIDE_KEY, "hidden");
    }
    writeLocal([]);
    setCategories([]);

    if (removeFromSupabase) {
      activeMutations++;
      try {
        await supabase.from("categories").delete().neq("id", "none");
        lastConfirmedCategories = [];
      } catch {
        // ignore
      } finally {
        activeMutations = Math.max(0, activeMutations - 1);
        lastMutationEndedAt = Date.now();
      }
    }
  }, []);

  const resetCategories = useCallback(async () => {
    const withOrder = demoCategories.map((c, idx) => ({ ...c, sort_order: idx + 1 }));
    writeLocal(withOrder);
    setCategories(withOrder);
  }, []);

  return {
    categories,
    isSavingOrder,
    addCategory,
    updateCategory,
    removeCategory,
    reorderCategories,
    moveCategory,
    resetCategories,
    loadDemoCategories,
    clearAllCategories,
    refetchCategories: () => fetchSupabaseCategories(true),
  };
}
