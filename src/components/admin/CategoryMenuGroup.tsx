import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Coffee,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { usePointerSortable } from "@/hooks/use-pointer-sortable";
import { type CategoryItem } from "@/lib/category-store";
import { getOptimizedImageUrl } from "@/lib/cloudinary";
import { formatPrice, type Product } from "@/lib/products";
import { cn } from "@/lib/utils";

interface CategoryMenuGroupProps {
  category: CategoryItem;
  categoryIndex: number;
  totalCategories: number;
  products: Product[];
  isExpanded: boolean;
  isCategoryDragDisabled: boolean;
  isProductDragDisabled: boolean;
  isCategoryDragging: boolean;
  isCategoryOver: boolean;
  categoryDropPosition: "before" | "after";
  categoryDragOffsetY: number;
  registerCategoryRef: (el: HTMLElement | null) => void;
  categoryHandleProps: {
    onPointerDown: (e: React.PointerEvent) => void;
    style: { touchAction: "none" };
  };
  onToggleExpand: () => void;
  onMoveCategory: (direction: "up" | "down") => void;
  onEditCategory: () => void;
  onDeleteCategory: () => void;
  onAddProductInCategory: () => void;
  onReorderProducts: (nextProducts: Product[]) => void;
  onMoveProduct: (productId: string, direction: "up" | "down") => void;
  onEditProduct: (product: Product, index: number) => void;
  onDeleteProduct: (productId: string) => void;
}

export function CategoryMenuGroup({
  category,
  categoryIndex,
  totalCategories,
  products,
  isExpanded,
  isCategoryDragDisabled,
  isProductDragDisabled,
  isCategoryDragging,
  isCategoryOver,
  categoryDropPosition,
  categoryDragOffsetY,
  registerCategoryRef,
  categoryHandleProps,
  onToggleExpand,
  onMoveCategory,
  onEditCategory,
  onDeleteCategory,
  onAddProductInCategory,
  onReorderProducts,
  onMoveProduct,
  onEditProduct,
  onDeleteProduct,
}: CategoryMenuGroupProps) {
  const {
    activeId: activeProductId,
    overId: overProductId,
    dropPosition: productDropPosition,
    dragOffsetY: productDragOffsetY,
    registerItem: registerProductRef,
    getHandleProps: getProductHandleProps,
  } = usePointerSortable({
    items: products,
    disabled: isProductDragDisabled,
    onReorder: onReorderProducts,
  });

  const showTopPlaceholder =
    isCategoryOver && !isCategoryDragging && categoryDropPosition === "before";
  const showBottomPlaceholder =
    isCategoryOver && !isCategoryDragging && categoryDropPosition === "after";

  return (
    <div className="relative">
      {showTopPlaceholder && (
        <div className="mb-2 h-1.5 w-full rounded-full bg-blue-500 shadow-xs transition-all" />
      )}

      <div
        ref={registerCategoryRef}
        style={
          isCategoryDragging
            ? {
                transform: `translateY(${categoryDragOffsetY}px) scale(1.01)`,
                zIndex: 40,
              }
            : undefined
        }
        className={cn(
          "overflow-hidden rounded-2xl border bg-white shadow-sm transition-shadow",
          isCategoryDragging
            ? "relative border-blue-500 shadow-xl ring-2 ring-blue-500/20 opacity-95"
            : "border-slate-200"
        )}
      >
        {/* Distinct Category Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Dedicated Category Drag Handle */}
            <button
              type="button"
              disabled={isCategoryDragDisabled}
              {...(isCategoryDragDisabled ? {} : categoryHandleProps)}
              className={cn(
                "flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
                isCategoryDragDisabled
                  ? "border-slate-200 bg-slate-100 text-slate-300 cursor-not-allowed"
                  : "border-slate-300 bg-white text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 cursor-grab active:cursor-grabbing"
              )}
              title={
                isCategoryDragDisabled
                  ? "أزل الفلتر أو البحث لسحب الأقسام"
                  : "اسحب لتغيير ترتيب القسم"
              }
              aria-label={`سحب قسم ${category.name}`}
            >
              <GripVertical className="size-4" />
            </button>

            {/* Up / Down Category Controls */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={categoryIndex === 0 || isCategoryDragDisabled}
                onClick={() => onMoveCategory("up")}
                className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="رفع القسم للأعلى"
              >
                <ArrowUp className="size-3.5" />
              </button>
              <span className="min-w-[1.5rem] text-center font-mono text-xs font-bold text-slate-700 tabular-nums">
                {category.sort_order && category.sort_order > 0
                  ? category.sort_order
                  : categoryIndex + 1}
              </span>
              <button
                type="button"
                disabled={
                  categoryIndex === totalCategories - 1 || isCategoryDragDisabled
                }
                onClick={() => onMoveCategory("down")}
                className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="خفض القسم للأسفل"
              >
                <ArrowDown className="size-3.5" />
              </button>
            </div>

            {/* Category Title (click to toggle) */}
            <button
              type="button"
              onClick={onToggleExpand}
              className="flex items-center gap-2 text-right cursor-pointer group min-w-0"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-bold text-base text-slate-900 truncate group-hover:text-blue-700 transition-colors">
                    {category.name}
                  </h3>
                  <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-bold text-blue-800 tabular-nums">
                    {products.length} صنف
                  </span>
                </div>
                {category.description && (
                  <p className="text-xs text-slate-500 line-clamp-1">
                    {category.description}
                  </p>
                )}
              </div>
            </button>
          </div>

          {/* Category Actions */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onAddProductInCategory}
              className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
              title="إضافة صنف داخل هذا القسم"
            >
              <Plus className="size-3.5" />
              <span className="hidden sm:inline">إضافة صنف</span>
            </button>
            <button
              type="button"
              onClick={onEditCategory}
              className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 transition-colors cursor-pointer"
              title="تعديل القسم"
            >
              <Pencil className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onDeleteCategory}
              className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-red-50 hover:text-red-600 transition-colors cursor-pointer"
              title="حذف القسم"
            >
              <Trash2 className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleExpand}
              aria-expanded={isExpanded}
              className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 transition-colors cursor-pointer"
              title={isExpanded ? "طي القسم" : "فتح القسم"}
              aria-label={isExpanded ? `طي قسم ${category.name}` : `فتح قسم ${category.name}`}
            >
              <ChevronDown
                className={cn(
                  "size-4 transition-transform duration-200",
                  isExpanded && "rotate-180"
                )}
              />
            </button>
          </div>
        </div>

        {/* Products inside this category */}
        {isExpanded && (
          <div className="divide-y divide-slate-100">
            {products.length > 0 ? (
              products.map((p, idx) => {
                const cover = p.images?.[0];
                const isDragging = activeProductId === p.id;
                const isOver = overProductId === p.id && !isDragging;
                const showProdTop = isOver && productDropPosition === "before";
                const showProdBottom = isOver && productDropPosition === "after";

                return (
                  <div key={p.id} className="relative">
                    {showProdTop && (
                      <div className="h-1 w-full bg-blue-500 transition-all" />
                    )}

                    <div
                      ref={registerProductRef(p.id)}
                      style={
                        isDragging
                          ? {
                              transform: `translateY(${productDragOffsetY}px) scale(1.01)`,
                              zIndex: 30,
                            }
                          : undefined
                      }
                      className={cn(
                        "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-3 transition-colors",
                        isDragging
                          ? "relative bg-blue-50/95 shadow-lg ring-1 ring-blue-400 rounded-xl"
                          : "bg-white hover:bg-slate-50/70"
                      )}
                    >
                      {/* Top/Right in RTL: Drag Handle + Order Controls + Product Info */}
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 w-full">
                        {/* Dedicated Product Drag Handle */}
                        <button
                          type="button"
                          disabled={isProductDragDisabled}
                          {...(isProductDragDisabled
                            ? {}
                            : getProductHandleProps(p.id))}
                          className={cn(
                            "flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
                            isProductDragDisabled
                              ? "border-slate-200 bg-slate-100 text-slate-300 cursor-not-allowed"
                              : "border-slate-200 bg-slate-50 text-slate-500 hover:border-blue-400 hover:bg-blue-50 hover:text-blue-600 cursor-grab active:cursor-grabbing"
                          )}
                          title={
                            isProductDragDisabled
                              ? "أزل نص البحث لسحب الأصناف"
                              : "اسحب لتغيير ترتيب الصنف"
                          }
                          aria-label={`سحب صنف ${p.name}`}
                        >
                          <GripVertical className="size-4" />
                        </button>

                        {/* Up / Down Controls */}
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0 || isProductDragDisabled}
                            onClick={() => onMoveProduct(p.id, "up")}
                            className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                            title="رفع للأعلى في هذا القسم"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <span className="min-w-[1.5rem] text-center font-mono font-bold text-xs text-slate-700 tabular-nums">
                            {p.sort_order && p.sort_order > 0
                              ? p.sort_order
                              : idx + 1}
                          </span>
                          <button
                            type="button"
                            disabled={
                              idx === products.length - 1 || isProductDragDisabled
                            }
                            onClick={() => onMoveProduct(p.id, "down")}
                            className="flex size-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shadow-2xs"
                            title="خفض للأسفل في هذا القسم"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                        </div>

                        {/* Thumbnail + Name + Description */}
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="relative size-11 shrink-0 overflow-hidden rounded-xl bg-slate-100 border border-slate-200">
                            {cover ? (
                              <img
                                src={getOptimizedImageUrl(cover, 120)}
                                alt={p.name}
                                className="size-full object-cover"
                              />
                            ) : (
                              <div className="flex size-full items-center justify-center text-slate-400">
                                <Coffee className="size-4" />
                              </div>
                            )}
                            {p.images && p.images.length > 1 && (
                              <span className="absolute bottom-0 right-0 rounded-tl-md bg-slate-900/80 px-1 text-[0.6rem] font-bold text-white">
                                +{p.images.length - 1}
                              </span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-bold text-sm text-slate-900 line-clamp-1">
                              {p.name}
                            </p>
                            {p.description && (
                              <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                                {p.description}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Price + Edit/Delete */}
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 w-full sm:w-auto pr-10 sm:pr-0">
                        <span className="font-bold text-sm text-slate-900 whitespace-nowrap">
                          {formatPrice(p.price)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onEditProduct(p, idx)}
                            className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-blue-50 hover:text-blue-600 cursor-pointer"
                            title="تعديل الصنف"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteProduct(p.id)}
                            className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            title="حذف الصنف"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {showProdBottom && (
                      <div className="h-1 w-full bg-blue-500 transition-all" />
                    )}
                  </div>
                );
              })
            ) : (
              <div className="px-4 py-6 text-center text-xs text-slate-400">
                لا توجد أصناف داخل هذا القسم حالياً.
              </div>
            )}
          </div>
        )}
      </div>

      {showBottomPlaceholder && (
        <div className="mt-2 h-1.5 w-full rounded-full bg-blue-500 shadow-xs transition-all" />
      )}
    </div>
  );
}
