-- ==============================================================================
-- KAYAN CAFÉ: PERSISTENT MENU ORDERING INTEGRITY MIGRATION
-- Ensures sort_order columns, indexes, backfill preserving current order,
-- and atomic transactional RPC functions for category and product reordering.
-- ==============================================================================

-- 1. Ensure sort_order columns exist on both tables
alter table public.categories
  add column if not exists sort_order integer not null default 0;

alter table public.products
  add column if not exists sort_order integer not null default 0;

-- 2. Helpful composite indexes for fast deterministic sorting
create index if not exists categories_sort_order_idx
  on public.categories (sort_order asc, created_at asc);

create index if not exists products_category_sort_order_idx
  on public.products (category, sort_order asc, created_at desc);

-- 3. Backfill categories.sort_order preserving current visible order (created_at ASC)
-- Only updates rows where sort_order is 0 or duplicated
with ranked_cats as (
  select
    id,
    row_number() over (
      order by
        case when sort_order > 0 then 0 else 1 end asc,
        sort_order asc,
        created_at asc,
        id asc
    ) as new_order
  from public.categories
)
update public.categories c
set sort_order = rc.new_order
from ranked_cats rc
where c.id = rc.id
  and (c.sort_order is distinct from rc.new_order);

-- 4. Backfill products.sort_order per category preserving current visible order
with ranked_prods as (
  select
    id,
    row_number() over (
      partition by category
      order by
        case when sort_order > 0 then 0 else 1 end asc,
        sort_order asc,
        created_at desc,
        id asc
    ) as new_order
  from public.products
)
update public.products p
set sort_order = rp.new_order
from ranked_prods rp
where p.id = rp.id
  and (p.sort_order is distinct from rp.new_order);

-- 5. Atomic transactional RPC for reordering categories
create or replace function public.reorder_categories(ordered_ids text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  idx integer;
  cat_id text;
begin
  if ordered_ids is null or array_length(ordered_ids, 1) is null then
    return;
  end if;

  for idx in 1..array_length(ordered_ids, 1) loop
    cat_id := ordered_ids[idx];
    update public.categories
    set sort_order = idx,
        updated_at = now()
    where id = cat_id;
  end loop;
end;
$$;

grant execute on function public.reorder_categories(text[]) to anon, authenticated;

-- 6. Atomic transactional RPC for reordering products within a single category
create or replace function public.reorder_category_products(
  target_category text,
  ordered_ids text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  idx integer;
  prod_id text;
begin
  if ordered_ids is null or array_length(ordered_ids, 1) is null then
    return;
  end if;

  for idx in 1..array_length(ordered_ids, 1) loop
    prod_id := ordered_ids[idx];
    update public.products
    set sort_order = idx,
        updated_at = now()
    where id = prod_id
      and category = target_category;
  end loop;
end;
$$;

grant execute on function public.reorder_category_products(text, text[]) to anon, authenticated;
