-- ─────────────────────────────────────────────────────────────────────
-- 05_orders.sql  — Kayan Café: Orders table, products sort_order,
--                  Row-Level Security (RLS), and Supabase Realtime
-- ─────────────────────────────────────────────────────────────────────

-- ═══════════════════════════════════════════════════════════════════
-- 1. Add sort_order column to products (if not exists)
-- ═══════════════════════════════════════════════════════════════════

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'products'
      AND column_name = 'sort_order'
  ) THEN
    ALTER TABLE public.products ADD COLUMN sort_order integer DEFAULT 0;
  END IF;
END
$$;

-- ═══════════════════════════════════════════════════════════════════
-- 2. Create orders table
-- ═══════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS public.orders (
  id                  text        PRIMARY KEY DEFAULT ('order-' || extract(epoch from now())::text || '-' || substr(md5(random()::text), 1, 6)),
  table_number        integer     NOT NULL DEFAULT 1,
  items               jsonb       NOT NULL DEFAULT '[]'::jsonb,
  total_price         numeric     NOT NULL DEFAULT 0,
  status              text        NOT NULL DEFAULT 'pending'
                                  CHECK (status IN ('pending', 'approved', 'preparing', 'done')),
  customer_session_id text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Index for fast lookups by table and status
CREATE INDEX IF NOT EXISTS idx_orders_table_number ON public.orders (table_number);
CREATE INDEX IF NOT EXISTS idx_orders_status        ON public.orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_session       ON public.orders (customer_session_id);

-- ═══════════════════════════════════════════════════════════════════
-- 3. Row-Level Security (RLS)
-- ═══════════════════════════════════════════════════════════════════

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Allow anon insert orders') THEN
    CREATE POLICY "Allow anon insert orders" ON public.orders FOR INSERT TO anon WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Allow anon select orders') THEN
    CREATE POLICY "Allow anon select orders" ON public.orders FOR SELECT TO anon USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Allow anon update orders') THEN
    CREATE POLICY "Allow anon update orders" ON public.orders FOR UPDATE TO anon USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'orders' AND policyname = 'Allow anon delete orders') THEN
    CREATE POLICY "Allow anon delete orders" ON public.orders FOR DELETE TO anon USING (true);
  END IF;
END
$$;

-- ═══════════════════════════════════════════════════════════════════
-- 4. Enable Supabase Realtime for orders and products
-- ═══════════════════════════════════════════════════════════════════

-- Enable realtime publication for orders table
ALTER PUBLICATION supabase_realtime ADD TABLE public.orders;

-- Enable realtime publication for products table (if not already)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'products'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  END IF;
END
$$;

-- ═══════════════════════════════════════════════════════════════════
-- 5. Automatic updated_at trigger for orders
-- ═══════════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trigger_orders_updated_at ON public.orders;
CREATE TRIGGER trigger_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();
