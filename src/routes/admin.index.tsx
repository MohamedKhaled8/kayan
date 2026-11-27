import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import {
  Coffee,
  Grid,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
  BookOpen,
  ArrowUp,
  ArrowDown,
  GripVertical,
  CheckCircle2,
  ChevronsDownUp,
  ChevronsUpDown,
} from "lucide-react";
import { toast } from "sonner";
import { useProducts } from "@/lib/product-store";
import { useCategories, type ReorderResult } from "@/lib/category-store";
import { useClassicMenu, type ClassicMenuItem } from "@/lib/classic-menu-store";
import { formatPrice, type Product } from "@/lib/products";
import { getOptimizedImageUrl, uploadImageToCloudinary } from "@/lib/cloudinary";
import { usePointerSortable } from "@/hooks/use-pointer-sortable";
import { CategoryMenuGroup } from "@/components/admin/CategoryMenuGroup";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({
  head: () => ({
    meta: [
      { title: "لوحة الإدارة — KAYAN CAFÉ" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminDashboard,
});

type DraftProduct = {
  id: string | null;
  name: string;
  price: string;
  category: string;
  description: string;
  preparation_time: string;
  calories: string;
  sort_order: string;
  featured: boolean;
  images: string[];
};

const ADMIN_LAST_CATEGORY_KEY = "kayan.admin_last_category";

const emptyProductDraft = (defaultCategory: string, defaultOrder = 1): DraftProduct => {
  let initialCategory = defaultCategory;
  if (typeof window !== "undefined") {
    const saved = window.localStorage.getItem(ADMIN_LAST_CATEGORY_KEY);
    if (saved) initialCategory = saved;
  }
  return {
    id: null,
    name: "",
    price: "",
    category: initialCategory || "قهوة مختصة وساخنة",
    description: "",
    preparation_time: "",
    calories: "",
    sort_order: defaultOrder.toString(),
    featured: false,
    images: [],
  };
};

type DraftCategory = {
  id: string | null;
  name: string;
  description: string;
  icon: string;
};

const emptyCategoryDraft: DraftCategory = {
  id: null,
  name: "",
  description: "",
  icon: "Coffee",
};

type DraftClassicItem = {
  id: string | null;
  name: string;
  description: string;
  price: string;
  sort_order: string;
};

const emptyClassicDraft: DraftClassicItem = {
  id: null,
  name: "",
  description: "",
  price: "",
  sort_order: "0",
};

function AdminDashboard() {
  const {
    products,
    isSavingOrder: isSavingProductsOrder,
    upsert,
    remove,
    reorderProductsInCategory,
    moveProduct,
    loadDemoData,
    clearAllProducts,
  } = useProducts();
  const {
    categories,
    isSavingOrder: isSavingCategoriesOrder,
    addCategory,
    updateCategory,
    removeCategory,
    reorderCategories,
    moveCategory,
    loadDemoCategories,
    clearAllCategories,
  } = useCategories();
  const { items: classicItems, upsertItem: saveClassicItem, removeItem: removeClassicItem, loadDefaults: loadClassicDefaults, clearAll: clearAllClassic } = useClassicMenu();

  // Navigation tab
  const [activeTab, setActiveTab] = useState<"products" | "categories" | "classic">("products");

  // Product filters & expanded categories
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("All");
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(
    () => new Set()
  );
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);

  const isSavingOrder = isSavingProductsOrder || isSavingCategoriesOrder;

  const handleOrderFeedback = useCallback(
    (res: ReorderResult, successMessage: string) => {
      if (res.ok) {
        setLastSavedAt(Date.now());
        toast.success(successMessage);
      } else {
        toast.error(
          res.error || "فشل حفظ الترتيب، تم استعادة الترتيب المؤكد السابق"
        );
      }
    },
    []
  );

  // Modals
  const [productDraft, setProductDraft] = useState<DraftProduct | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<DraftCategory | null>(null);
  const [classicDraft, setClassicDraft] = useState<DraftClassicItem | null>(null);

  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [deletingClassicId, setDeletingClassicId] = useState<string | null>(null);

  // Upload state
  const [isUploading, setIsUploading] = useState(false);
  const [manualImageUrl, setManualImageUrl] = useState("");

  // Filtered Products
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      const matchesCat =
        selectedCategoryFilter === "All" || p.category === selectedCategoryFilter;
      return matchesSearch && matchesCat;
    });
  }, [products, searchQuery, selectedCategoryFilter]);

  const productsByCategory = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of filteredProducts) {
      const list = map.get(p.category) ?? [];
      list.push(p);
      map.set(p.category, list);
    }
    return map;
  }, [filteredProducts]);

  const visibleCategories = useMemo(() => {
    const hasSearch = searchQuery.trim().length > 0;
    return categories.filter((c) => {
      if (selectedCategoryFilter !== "All" && c.name !== selectedCategoryFilter) {
        return false;
      }
      if (hasSearch) {
        return (productsByCategory.get(c.name)?.length ?? 0) > 0;
      }
      return true;
    });
  }, [categories, selectedCategoryFilter, searchQuery, productsByCategory]);

  const orphanedProducts = useMemo(() => {
    const knownNames = new Set(categories.map((c) => c.name));
    return filteredProducts.filter((p) => !knownNames.has(p.category));
  }, [categories, filteredProducts]);

  const isCategoryDragDisabled =
    selectedCategoryFilter !== "All" || searchQuery.trim().length > 0;
  const isProductDragDisabled = searchQuery.trim().length > 0;

  const {
    activeId: activeCategoryId,
    overId: overCategoryId,
    dropPosition: categoryDropPosition,
    dragOffsetY: categoryDragOffsetY,
    registerItem: registerCategoryRef,
    getHandleProps: getCategoryHandleProps,
  } = usePointerSortable({
    items: categories,
    disabled: isCategoryDragDisabled,
    onReorder: async (nextCategories) => {
      const res = await reorderCategories(nextCategories);
      handleOrderFeedback(res, "تم حفظ ترتيب الأقسام بنجاح");
    },
  });

  const {
    activeId: activeTabCategoryId,
    overId: overTabCategoryId,
    dropPosition: tabCategoryDropPosition,
    dragOffsetY: tabCategoryDragOffsetY,
    registerItem: registerTabCategoryRef,
    getHandleProps: getTabCategoryHandleProps,
  } = usePointerSortable({
    items: categories,
    onReorder: async (nextCategories) => {
      const res = await reorderCategories(nextCategories);
      handleOrderFeedback(res, "تم حفظ ترتيب الأقسام بنجاح");
    },
  });

  const toggleCategoryExpand = useCallback((categoryId: string) => {
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) {
        next.delete(categoryId);
      } else {
        next.add(categoryId);
      }
      return next;
    });
  }, []);

  const allExpanded =
    visibleCategories.length > 0 &&
    visibleCategories.every((c) => expandedCategoryIds.has(c.id));

  const toggleExpandAll = useCallback(() => {
    if (allExpanded) {
      setExpandedCategoryIds(new Set());
    } else {
      setExpandedCategoryIds(new Set(visibleCategories.map((c) => c.id)));
    }
  }, [allExpanded, visibleCategories]);

  // Handle Product Save
  const saveProduct = () => {
    if (!productDraft) return;
    if (!productDraft.name.trim()) {
      toast.error("يرجى إدخال اسم الصنف");
      return;
    }
    const price = parseFloat(productDraft.price);
    if (isNaN(price) || price < 0) {
      toast.error("يرجى إدخال سعر صحيح للصنف");
      return;
    }

    const sortOrderVal = parseInt(productDraft.sort_order, 10);
    const assignedOrder = isNaN(sortOrderVal) ? products.length + 1 : sortOrderVal;

    const now = new Date().toISOString();
    const productData: Product = {
      id:
        productDraft.id ||
        `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: productDraft.name.trim(),
      price,
      category: productDraft.category,
      description: productDraft.description.trim(),
      preparation_time: productDraft.preparation_time.trim(),
      calories: productDraft.calories ? parseInt(productDraft.calories, 10) : undefined,
      sort_order: assignedOrder,
      featured: productDraft.featured,
      images: productDraft.images,
      created_at: now,
      updated_at: now,
    };

    // Save last chosen category in localStorage for convenience
    if (typeof window !== "undefined") {
      window.localStorage.setItem(ADMIN_LAST_CATEGORY_KEY, productDraft.category);
    }

    upsert(productData);
    toast.success(
      productDraft.id ? "تم تحديث الصنف بنجاح" : "تمت إضافة الصنف بنجاح"
    );
    setProductDraft(null);
  };

  // Handle Category Save
  const saveCategory = async () => {
    if (!categoryDraft) return;
    if (!categoryDraft.name.trim()) {
      toast.error("يرجى إدخال اسم القسم");
      return;
    }

    if (categoryDraft.id) {
      await updateCategory(categoryDraft.id, {
        name: categoryDraft.name.trim(),
        description: categoryDraft.description.trim(),
        icon: categoryDraft.icon,
      });
      toast.success("تم تحديث القسم بنجاح");
    } else {
      await addCategory(
        categoryDraft.name.trim(),
        categoryDraft.description.trim(),
        categoryDraft.icon
      );
      toast.success("تمت إضافة القسم بنجاح");
    }

    setCategoryDraft(null);
  };

  // Handle Classic Menu Save
  const handleSaveClassic = async () => {
    if (!classicDraft) return;
    if (!classicDraft.name.trim()) {
      toast.error("يرجى إدخال اسم الصنف الكلاسيكي");
      return;
    }
    const price = parseFloat(classicDraft.price);
    if (isNaN(price) || price < 0) {
      toast.error("يرجى إدخال سعر صحيح");
      return;
    }

    const item: ClassicMenuItem = {
      id: classicDraft.id || `classic-${Date.now()}`,
      name: classicDraft.name.trim(),
      description: classicDraft.description.trim(),
      price,
      sort_order: parseInt(classicDraft.sort_order, 10) || 0,
      created_at: new Date().toISOString(),
    };

    await saveClassicItem(item);
    toast.success(classicDraft.id ? "تم تحديث صنف المنيو الكلاسيكي" : "تمت إضافة الصنف للمنيو الكلاسيكي");
    setClassicDraft(null);
  };

  // Handle Files Upload
  const handleFilesUpload = async (files: FileList | null) => {
    if (!files || files.length === 0 || !productDraft) return;
    setIsUploading(true);

    try {
      const fileArray = Array.from(files);
      const uploadedUrls: string[] = [];
      for (const file of fileArray) {
        const url = await uploadImageToCloudinary(file);
        uploadedUrls.push(url);
      }

      if (uploadedUrls.length > 0) {
        setProductDraft((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            images: [...prev.images, ...uploadedUrls],
          };
        });
        toast.success(`تم رفع ${uploadedUrls.length} صورة بنجاح`);
      }
    } catch {
      toast.error("فشل في رفع بعض الصور، يرجى المحاولة مرة أخرى");
    } finally {
      setIsUploading(false);
    }
  };

  // Add Manual Image Link
  const addManualImage = () => {
    if (!manualImageUrl.trim() || !productDraft) return;
    setProductDraft((prev) => {
      if (!prev) return null;
      return {
        ...prev,
        images: [...prev.images, manualImageUrl.trim()],
      };
    });
    setManualImageUrl("");
    toast.success("تمت إضافة رابط الصورة");
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 font-sans text-right">
      {/* Header & Tabs */}
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-bold text-blue-600 uppercase tracking-wider">لوحة الإدارة</span>
            {isSavingOrder ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                <Loader2 className="size-3 animate-spin" />
                جاري حفظ الترتيب...
              </span>
            ) : lastSavedAt ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-bold text-emerald-700">
                <CheckCircle2 className="size-3" />
                الترتيب محفوظ
              </span>
            ) : null}
          </div>
          <h1 className="mt-1 text-2xl sm:text-3xl font-black text-slate-900">
            إدارة المنيو والأقسام
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            اسحب الأقسام والأصناف من مقبض السحب لترتيب المنيو بحرية، مع حفظ تلقائي فوري.
          </p>
        </div>

        {/* Tab Controls */}
        <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-slate-200/80 p-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("products")}
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer",
              activeTab === "products"
                ? "bg-white text-blue-600 shadow-sm"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            <Grid className="size-4" />
            الأصناف ({products.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("categories")}
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer",
              activeTab === "categories"
                ? "bg-white text-blue-600 shadow-sm"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            <Layers className="size-4" />
            الأقسام ({categories.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("classic")}
            className={cn(
              "flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer",
              activeTab === "classic"
                ? "bg-white text-blue-600 shadow-sm"
                : "text-slate-600 hover:text-slate-900",
            )}
          >
            <BookOpen className="size-4" />
            المنيو الكلاسيكي ({classicItems.length})
          </button>
        </div>
      </header>

      {/* ================= PRODUCTS TAB ================= */}
      {activeTab === "products" && (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            {/* Search & Category Filter */}
            <div className="flex flex-1 flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] max-w-sm flex-1">
                <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث عن صنف..."
                  className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-4 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-blue-600"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>

              <select
                value={selectedCategoryFilter}
                onChange={(e) => setSelectedCategoryFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none transition-colors focus:border-blue-600"
              >
                <option value="All">كل الأقسام ({products.length})</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name} ({products.filter((p) => p.category === c.name).length})
                  </option>
                ))}
              </select>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={toggleExpandAll}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
              >
                {allExpanded ? (
                  <>
                    <ChevronsDownUp className="size-3.5" /> طي الكل
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="size-3.5" /> فتح الكل
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={async () => {
                  await loadDemoData(true);
                  toast.success("تم توليد الأصناف التجريبية بنجاح");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
              >
                <span>توليد أصناف تجريبية</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (confirm("هل أنت متأكد من مسح جميع الأصناف والبدء من الصفر؟")) {
                    await clearAllProducts(true);
                    toast.success("تم مسح جميع الأصناف");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 hover:border-red-200 cursor-pointer"
              >
                <RotateCcw className="size-3.5" /> مسح الكل
              </button>

              <button
                type="button"
                onClick={() =>
                  setProductDraft(emptyProductDraft(categories[0]?.name || "", products.length + 1))
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-bold text-white transition-all hover:bg-blue-700 shadow-sm cursor-pointer"
              >
                <Plus className="size-4" /> إضافة صنف جديد
              </button>
            </div>
          </div>

          {/* Grouped Categories + Products Drag-and-Drop List */}
          <div className="space-y-3">
            {visibleCategories.length > 0 ? (
              visibleCategories.map((cat, catIdx) => {
                const catProducts = productsByCategory.get(cat.name) ?? [];
                const isExpanded =
                  selectedCategoryFilter !== "All" ||
                  searchQuery.trim().length > 0 ||
                  expandedCategoryIds.has(cat.id);

                return (
                  <CategoryMenuGroup
                    key={cat.id}
                    category={cat}
                    categoryIndex={catIdx}
                    totalCategories={visibleCategories.length}
                    products={catProducts}
                    isExpanded={isExpanded}
                    isCategoryDragDisabled={isCategoryDragDisabled}
                    isProductDragDisabled={isProductDragDisabled}
                    isCategoryDragging={activeCategoryId === cat.id}
                    isCategoryOver={overCategoryId === cat.id}
                    categoryDropPosition={categoryDropPosition}
                    categoryDragOffsetY={categoryDragOffsetY}
                    registerCategoryRef={registerCategoryRef(cat.id)}
                    categoryHandleProps={getCategoryHandleProps(cat.id)}
                    onToggleExpand={() => toggleCategoryExpand(cat.id)}
                    onMoveCategory={async (dir) => {
                      const res = await moveCategory(cat.id, dir);
                      handleOrderFeedback(
                        res,
                        dir === "up"
                          ? `تم رفع قسم "${cat.name}" للأعلى`
                          : `تم خفض قسم "${cat.name}" للأسفل`
                      );
                    }}
                    onEditCategory={() =>
                      setCategoryDraft({
                        id: cat.id,
                        name: cat.name,
                        description: cat.description || "",
                        icon: cat.icon || "Coffee",
                      })
                    }
                    onDeleteCategory={() => setDeletingCategoryId(cat.id)}
                    onAddProductInCategory={() => {
                      if (typeof window !== "undefined") {
                        window.localStorage.setItem(ADMIN_LAST_CATEGORY_KEY, cat.name);
                      }
                      setProductDraft({
                        ...emptyProductDraft(cat.name, catProducts.length + 1),
                        category: cat.name,
                        sort_order: String(catProducts.length + 1),
                      });
                    }}
                    onReorderProducts={async (nextProducts) => {
                      const res = await reorderProductsInCategory(cat.name, nextProducts);
                      handleOrderFeedback(
                        res,
                        `تم حفظ ترتيب أصناف "${cat.name}"`
                      );
                    }}
                    onMoveProduct={async (productId, dir) => {
                      const res = await moveProduct(productId, dir, cat.name);
                      handleOrderFeedback(
                        res,
                        dir === "up"
                          ? "تم رفع ترتيب الصنف للأعلى"
                          : "تم خفض ترتيب الصنف للأسفل"
                      );
                    }}
                    onEditProduct={(p, idx) =>
                      setProductDraft({
                        id: p.id,
                        name: p.name,
                        price: p.price.toString(),
                        category: p.category,
                        description: p.description,
                        preparation_time: p.preparation_time || "",
                        calories: p.calories ? p.calories.toString() : "",
                        sort_order: (p.sort_order ?? idx + 1).toString(),
                        featured: Boolean(p.featured),
                        images: p.images || [],
                      })
                    }
                    onDeleteProduct={(productId) => setDeletingProductId(productId)}
                  />
                );
              })
            ) : (
              <div className="rounded-2xl border border-slate-200 bg-white py-12 text-center text-sm text-slate-400 shadow-sm">
                لا توجد أقسام أو أصناف تطابق البحث حالياً.
              </div>
            )}

            {/* Fallback for products whose category was deleted or renamed */}
            {orphanedProducts.length > 0 && (
              <div className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-sm">
                <div className="border-b border-amber-100 bg-amber-50/70 px-4 py-3 text-sm font-bold text-amber-900">
                  أصناف بأقسام غير مدرجة ({orphanedProducts.length})
                </div>
                <div className="divide-y divide-slate-100">
                  {orphanedProducts.map((p, idx) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900">{p.name}</p>
                        <p className="text-xs text-slate-500">{p.category}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-slate-900">
                          {formatPrice(p.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setProductDraft({
                              id: p.id,
                              name: p.name,
                              price: p.price.toString(),
                              category: p.category,
                              description: p.description,
                              preparation_time: p.preparation_time || "",
                              calories: p.calories ? p.calories.toString() : "",
                              sort_order: (p.sort_order ?? idx + 1).toString(),
                              featured: Boolean(p.featured),
                              images: p.images || [],
                            })
                          }
                          className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                          title="تعديل الصنف"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingProductId(p.id)}
                          className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="حذف الصنف"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ================= CATEGORIES TAB ================= */}
      {activeTab === "categories" && (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-500">
              إدارة الأقسام التي تظهر في شريط المنيو الرئيسي.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await loadDemoCategories(true);
                  toast.success("تم توليد الأقسام التجريبية بنجاح");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
              >
                <span>توليد أقسام تجريبية</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (confirm("هل تريد مسح جميع الأقسام والبدء من الصفر؟")) {
                    await clearAllCategories(true);
                    toast.success("تم مسح جميع الأقسام");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 hover:border-red-200 cursor-pointer"
              >
                <RotateCcw className="size-3.5" /> مسح الكل
              </button>

              <button
                type="button"
                onClick={() => setCategoryDraft(emptyCategoryDraft)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-bold text-white transition-all hover:bg-blue-700 shadow-sm cursor-pointer"
              >
                <Plus className="size-4" /> إضافة قسم جديد
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {categories.map((c, idx) => {
              const count = products.filter((p) => p.category === c.name).length;
              const isDragging = activeTabCategoryId === c.id;
              const isOver = overTabCategoryId === c.id && !isDragging;
              const showTop = isOver && tabCategoryDropPosition === "before";
              const showBottom = isOver && tabCategoryDropPosition === "after";

              return (
                <div key={c.id} className="relative">
                  {showTop && (
                    <div className="mb-2 h-1.5 w-full rounded-full bg-blue-500 transition-all" />
                  )}

                  <div
                    ref={registerTabCategoryRef(c.id)}
                    style={
                      isDragging
                        ? {
                            transform: `translateY(${tabCategoryDragOffsetY}px) scale(1.01)`,
                            zIndex: 40,
                          }
                        : undefined
                    }
                    className={cn(
                      "flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 rounded-2xl border bg-white p-4 shadow-sm transition-all",
                      isDragging
                        ? "relative border-blue-500 shadow-xl ring-2 ring-blue-500/20 opacity-95"
                        : "border-slate-200 hover:border-blue-400"
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        {...getTabCategoryHandleProps(c.id)}
                        className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-slate-50 text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 cursor-grab active:cursor-grabbing"
                        title="اسحب لتغيير ترتيب القسم"
                        aria-label={`سحب قسم ${c.name}`}
                      >
                        <GripVertical className="size-4" />
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={async () => {
                            const res = await moveCategory(c.id, "up");
                            handleOrderFeedback(res, `تم رفع قسم "${c.name}" للأعلى`);
                          }}
                          className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          title="رفع القسم للأعلى"
                        >
                          <ArrowUp className="size-3.5" />
                        </button>
                        <span className="min-w-[1.5rem] text-center font-mono text-xs font-bold text-slate-700 tabular-nums">
                          {c.sort_order && c.sort_order > 0 ? c.sort_order : idx + 1}
                        </span>
                        <button
                          type="button"
                          disabled={idx === categories.length - 1}
                          onClick={async () => {
                            const res = await moveCategory(c.id, "down");
                            handleOrderFeedback(res, `تم خفض قسم "${c.name}" للأسفل`);
                          }}
                          className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          title="خفض القسم للأسفل"
                        >
                          <ArrowDown className="size-3.5" />
                        </button>
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-base text-slate-900">
                            {c.name}
                          </span>
                          <span className="rounded-full bg-blue-50 border border-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-700">
                            {count} أصناف
                          </span>
                        </div>
                        {c.description && (
                          <p className="mt-1 text-xs text-slate-500 leading-relaxed line-clamp-1">
                            {c.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setCategoryDraft({
                            id: c.id,
                            name: c.name,
                            description: c.description || "",
                            icon: c.icon || "Coffee",
                          })
                        }
                        className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                        title="تعديل القسم"
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingCategoryId(c.id)}
                        className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="حذف القسم"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  {showBottom && (
                    <div className="mt-2 h-1.5 w-full rounded-full bg-blue-500 transition-all" />
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ================= CLASSIC MENU TAB ================= */}
      {activeTab === "classic" && (
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-slate-500">
              إدارة أصناف ورقة المنيو الكلاسيكي (Classic Menu) المعروضة في صفحة /menu.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await loadClassicDefaults();
                  toast.success("تمت استعادة أصناف المنيو الكلاسيكي الافتراضية");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 cursor-pointer"
              >
                <span>استعادة الافتراضي</span>
              </button>

              <button
                type="button"
                onClick={async () => {
                  if (confirm("هل تريد مسح جميع أصناف المنيو الكلاسيكي؟")) {
                    await clearAllClassic();
                    toast.success("تم مسح أصناف المنيو الكلاسيكي");
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 hover:border-red-200 cursor-pointer"
              >
                <RotateCcw className="size-3.5" /> مسح الكل
              </button>

              <button
                type="button"
                onClick={() => setClassicDraft(emptyClassicDraft)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs sm:text-sm font-bold text-white transition-all hover:bg-blue-700 shadow-sm cursor-pointer"
              >
                <Plus className="size-4" /> إضافة صنف كلاسيكي
              </button>
            </div>
          </div>

          {/* Classic Menu Table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="overflow-x-auto w-full">
              <table className="w-full min-w-[560px] text-right text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/75 text-xs font-bold text-slate-500">
                  <tr>
                    <th className="px-4 py-3.5 text-center w-16">#</th>
                    <th className="px-5 py-3.5 text-right">اسم الصنف والوصف</th>
                    <th className="px-4 py-3.5 text-right">السعر (جنيه)</th>
                    <th className="px-4 py-3.5 text-center">التحكم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classicItems.length > 0 ? (
                    classicItems.map((item, idx) => (
                      <tr key={item.id || idx} className="hover:bg-slate-50/50 transition-colors">
                        <td className="px-4 py-3.5 text-center font-mono font-bold text-slate-400">
                          {String(idx + 1).padStart(2, "0")}
                        </td>

                        <td className="px-5 py-3.5">
                          <p className="font-bold text-slate-900 uppercase font-mono">{item.name}</p>
                          {item.description && (
                            <p className="text-xs text-slate-500 italic mt-0.5">
                              {item.description}
                            </p>
                          )}
                        </td>

                        <td className="px-4 py-3.5 font-bold text-slate-900 font-mono">
                          {Number(item.price).toLocaleString("en-US")}
                        </td>

                        <td className="px-4 py-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setClassicDraft({
                                  id: item.id,
                                  name: item.name,
                                  description: item.description,
                                  price: item.price.toString(),
                                  sort_order: (item.sort_order || idx + 1).toString(),
                                })
                              }
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                              title="تعديل"
                            >
                              <Pencil className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingClassicId(item.id)}
                              className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              title="حذف"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={4} className="py-12 text-center text-slate-400">
                        لا توجد أصناف في المنيو الكلاسيكي حالياً. اضغط "إضافة صنف كلاسيكي" أو "استعادة الافتراضي".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* ================= PRODUCT MODAL ================= */}
      {productDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setProductDraft(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8 text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-4">
              <button
                type="button"
                onClick={() => setProductDraft(null)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
              <h2 className="text-xl font-bold text-slate-900">
                {productDraft.id ? "تعديل الصنف" : "إضافة صنف جديد"}
              </h2>
            </div>

            <div className="mt-6 space-y-4 text-right">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  اسم الصنف *
                </label>
                <input
                  type="text"
                  value={productDraft.name}
                  onChange={(e) =>
                    setProductDraft({ ...productDraft, name: e.target.value })
                  }
                  placeholder="مثال: سبانش لاتيه، كيك تشيز، إلخ..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    السعر (EGP) *
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={productDraft.price}
                    onChange={(e) =>
                      setProductDraft({ ...productDraft, price: e.target.value })
                    }
                    placeholder="مثال: 75"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white text-left font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    القسم التابع له *
                  </label>
                  <select
                    value={productDraft.category}
                    onChange={(e) => {
                      const newCat = e.target.value;
                      setProductDraft({ ...productDraft, category: newCat });
                      if (typeof window !== "undefined") {
                        window.localStorage.setItem(ADMIN_LAST_CATEGORY_KEY, newCat);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    ترتيب المنيو (الرقم)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={productDraft.sort_order}
                    onChange={(e) =>
                      setProductDraft({ ...productDraft, sort_order: e.target.value })
                    }
                    placeholder="مثال: 1"
                    className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white text-center font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  الوصف والمكونات
                </label>
                <textarea
                  rows={3}
                  value={productDraft.description}
                  onChange={(e) =>
                    setProductDraft({
                      ...productDraft,
                      description: e.target.value,
                    })
                  }
                  placeholder="وصف تفصيلي للصنف والمكونات وطريقة التقديم..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white resize-none"
                />
              </div>

              {/* Image Upload Area */}
              <div className="border-t border-slate-100 pt-4">
                <label className="text-xs font-bold text-slate-700 block mb-2">
                  صور الصنف
                </label>

                {/* Upload Button */}
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-5 transition-colors hover:border-blue-500 hover:bg-blue-50/50">
                  <Upload className="size-6 text-blue-600" />
                  <span className="mt-2 text-xs font-bold text-slate-700">
                    اضغط لاختيار صور من جهازك
                  </span>
                  <span className="text-[0.65rem] text-slate-500">
                    JPG, PNG, WebP (يمكنك اختيار عدة صور معاً)
                  </span>
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => handleFilesUpload(e.target.files)}
                    disabled={isUploading}
                    className="hidden"
                  />
                </label>

                {/* Progress bar */}
                {isUploading && (
                  <div className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-blue-50 p-3 text-xs font-bold text-blue-700">
                    <Loader2 className="size-4 animate-spin text-blue-600" />
                    <span>جاري رفع الصور...</span>
                  </div>
                )}

                {/* Manual Link Input */}
                <div className="mt-3 flex gap-2">
                  <input
                    type="url"
                    value={manualImageUrl}
                    onChange={(e) => setManualImageUrl(e.target.value)}
                    placeholder="أو ضع رابط صورة مباشر هنا..."
                    className="flex-1 rounded-xl border border-slate-300 bg-slate-50 px-4 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 text-left"
                  />
                  <button
                    type="button"
                    onClick={addManualImage}
                    className="rounded-xl bg-slate-800 px-4 py-2 text-xs font-bold text-white hover:bg-slate-900"
                  >
                    إضافة الرابط
                  </button>
                </div>

                {/* Preview Thumbnail Grid */}
                {productDraft.images.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-2.5">
                    {productDraft.images.map((img, idx) => (
                      <div
                        key={idx}
                        className="relative size-16 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 group"
                      >
                        <img
                          src={getOptimizedImageUrl(img, 150)}
                          alt=""
                          className="size-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setProductDraft({
                              ...productDraft,
                              images: productDraft.images.filter(
                                (_, i) => i !== idx
                              ),
                            });
                          }}
                          className="absolute inset-0 flex items-center justify-center bg-red-600/80 text-white opacity-0 transition-opacity group-hover:opacity-100"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-5">
                <button
                  type="button"
                  onClick={() => setProductDraft(null)}
                  className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={saveProduct}
                  className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700 shadow-sm"
                >
                  {productDraft.id ? "حفظ التعديلات" : "إضافة الصنف"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= CATEGORY MODAL ================= */}
      {categoryDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setCategoryDraft(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <button
                type="button"
                onClick={() => setCategoryDraft(null)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
              <h2 className="text-xl font-bold text-slate-900">
                {categoryDraft.id ? "تعديل القسم" : "إضافة قسم جديد"}
              </h2>
            </div>

            <div className="mt-5 space-y-4 text-right">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  اسم القسم *
                </label>
                <input
                  type="text"
                  value={categoryDraft.name}
                  onChange={(e) =>
                    setCategoryDraft({ ...categoryDraft, name: e.target.value })
                  }
                  placeholder="مثال: مشروبات ساخنة، عصائر، مخبوزات..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  وصف القسم
                </label>
                <textarea
                  rows={2}
                  value={categoryDraft.description}
                  onChange={(e) =>
                    setCategoryDraft({
                      ...categoryDraft,
                      description: e.target.value,
                    })
                  }
                  placeholder="وصف مختصر لمحتويات هذا القسم..."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setCategoryDraft(null)}
                  className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={saveCategory}
                  className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700 shadow-sm"
                >
                  {categoryDraft.id ? "حفظ التعديلات" : "إضافة القسم"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= CLASSIC MENU MODAL ================= */}
      {classicDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setClassicDraft(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <button
                type="button"
                onClick={() => setClassicDraft(null)}
                className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-5" />
              </button>
              <h2 className="text-xl font-bold text-slate-900">
                {classicDraft.id ? "تعديل الصنف الكلاسيكي" : "إضافة صنف للمنيو الكلاسيكي"}
              </h2>
            </div>

            <div className="mt-5 space-y-4 text-right">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  اسم الصنف (بالإنجليزية أو العربية) *
                </label>
                <input
                  type="text"
                  value={classicDraft.name}
                  onChange={(e) =>
                    setClassicDraft({ ...classicDraft, name: e.target.value })
                  }
                  placeholder="مثال: LATTE أو AVOCADO HERB TOAST"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white uppercase font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  السعر (جنيه) *
                </label>
                <input
                  type="number"
                  value={classicDraft.price}
                  onChange={(e) =>
                    setClassicDraft({ ...classicDraft, price: e.target.value })
                  }
                  placeholder="مثال: 150"
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white text-left font-mono"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  الوصف والمكونات
                </label>
                <textarea
                  rows={3}
                  value={classicDraft.description}
                  onChange={(e) =>
                    setClassicDraft({
                      ...classicDraft,
                      description: e.target.value,
                    })
                  }
                  placeholder="مثال: Espresso with Steamed Milk and Light Foam."
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white resize-none font-serif italic"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => setClassicDraft(null)}
                  className="rounded-xl border border-slate-300 px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSaveClassic}
                  className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-blue-700 shadow-sm"
                >
                  {classicDraft.id ? "حفظ التعديل" : "إضافة للمنيو"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Product Confirmation */}
      {deletingProductId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setDeletingProductId(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-100 text-red-600">
              <Trash2 className="size-6" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">
              تأكيد حذف الصنف
            </h3>
            <p className="mt-2 text-xs text-slate-500">
              هل أنت متأكد من حذف هذا الصنف نهائياً من المنيو؟
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingProductId(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  remove(deletingProductId);
                  toast.success("تم حذف الصنف بنجاح");
                  setDeletingProductId(null);
                }}
                className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 shadow-sm"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Category Confirmation */}
      {deletingCategoryId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setDeletingCategoryId(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-100 text-red-600">
              <Trash2 className="size-6" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">
              تأكيد حذف القسم
            </h3>
            <p className="mt-2 text-xs text-slate-500">
              هل أنت متأكد من حذف هذا القسم؟
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingCategoryId(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  removeCategory(deletingCategoryId);
                  toast.success("تم حذف القسم بنجاح");
                  setDeletingCategoryId(null);
                }}
                className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 shadow-sm"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Classic Item Confirmation */}
      {deletingClassicId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setDeletingClassicId(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-red-100 text-red-600">
              <Trash2 className="size-6" />
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-900">
              تأكيد حذف الصنف الكلاسيكي
            </h3>
            <p className="mt-2 text-xs text-slate-500">
              هل أنت متأكد من حذف هذا الصنف من المنيو الكلاسيكي؟
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setDeletingClassicId(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  removeClassicItem(deletingClassicId);
                  toast.success("تم حذف الصنف من المنيو الكلاسيكي");
                  setDeletingClassicId(null);
                }}
                className="rounded-xl bg-red-600 px-5 py-2 text-xs font-bold text-white hover:bg-red-700 shadow-sm"
              >
                تأكيد الحذف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
