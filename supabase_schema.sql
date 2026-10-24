-- ========================================================
-- ZingStock Inventory — Supabase Database Migration Schema
-- ========================================================
-- Run this script in your Supabase project's SQL Editor:
-- https://supabase.com/dashboard/project/_/sql
-- ========================================================

-- STEP 0: CLEAN SLATE RESET
-- Drops pre-existing template tables that may have conflicting column names (e.g. "id" instead of "product_id")
DROP TABLE IF EXISTS public.stock_movements CASCADE;
DROP TABLE IF EXISTS public.requisition_requests CASCADE;
DROP TABLE IF EXISTS public.approved_users CASCADE;
DROP TABLE IF EXISTS public.products CASCADE;

-- 1. PRODUCTS TABLE
CREATE TABLE public.products (
    product_id TEXT PRIMARY KEY,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'unit',
    category TEXT DEFAULT 'General',
    min_stock NUMERIC(10, 3) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    balance NUMERIC(10, 3) NOT NULL DEFAULT 0,            -- Cafe inventory balance
    warehouse_stock NUMERIC(10, 3) NOT NULL DEFAULT 50,   -- Warehouse inventory balance
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Index for fast lookup
CREATE INDEX IF NOT EXISTS idx_products_sku ON public.products(sku);
CREATE INDEX IF NOT EXISTS idx_products_active ON public.products(is_active);

-- 2. APPROVED USERS TABLE (Telegram Staff & Roles)
CREATE TABLE public.approved_users (
    telegram_user_id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'cafe_manager', 'warehouse_manager', 'cafe_staff')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    location TEXT DEFAULT 'Main Branch',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_users_role ON public.approved_users(role);

-- 3. REQUISITIONS TABLE (Order Workflow: Cafe -> Admin -> Warehouse -> Cafe Delivery)
CREATE TABLE public.requisition_requests (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL REFERENCES public.products(product_id) ON DELETE CASCADE,
    product_name TEXT NOT NULL,
    sku TEXT NOT NULL,
    unit TEXT NOT NULL,
    requested_quantity NUMERIC(10, 3) NOT NULL,
    approved_quantity NUMERIC(10, 3),
    received_quantity NUMERIC(10, 3),
    urgency TEXT NOT NULL DEFAULT 'normal',
    reason TEXT,
    cafe_name TEXT NOT NULL DEFAULT 'Main Branch',
    created_by_user_id TEXT NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    status TEXT NOT NULL DEFAULT 'pending_admin' CHECK (
        status IN ('pending_admin', 'approved_warehouse', 'rejected', 'dispatched', 'delivered_completed')
    ),
    -- Admin Approval
    admin_approved_by TEXT,
    admin_approved_at TIMESTAMPTZ,
    admin_notes TEXT,
    -- Warehouse Dispatch
    dispatched_by TEXT,
    dispatched_at TIMESTAMPTZ,
    dispatch_tracking_ref TEXT,
    dispatch_notes TEXT,
    admin_notified BOOLEAN DEFAULT false,
    -- Cafe Receipt & Delivery Report
    received_by TEXT,
    received_at TIMESTAMPTZ,
    delivery_condition TEXT CHECK (delivery_condition IN ('good', 'damaged', 'partial', NULL)),
    delivery_report_notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_req_status ON public.requisition_requests(status);
CREATE INDEX IF NOT EXISTS idx_req_created_at ON public.requisition_requests(created_at DESC);

-- 4. STOCK MOVEMENTS TABLE (Audit Trail / History)
CREATE TABLE public.stock_movements (
    id TEXT PRIMARY KEY,
    product_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    unit TEXT,
    movement_type TEXT NOT NULL CHECK (
        movement_type IN ('stock_in', 'stock_out', 'warehouse_purchase', 'warehouse_adjustment', 'warehouse_dispatch')
    ),
    quantity_delta NUMERIC(10, 3) NOT NULL,
    target_location TEXT NOT NULL DEFAULT 'cafe' CHECK (target_location IN ('warehouse', 'cafe')),
    note TEXT,
    request_id TEXT,
    actor_telegram_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_movements_created_at ON public.stock_movements(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_movements_product ON public.stock_movements(product_id);
CREATE INDEX IF NOT EXISTS idx_movements_location ON public.stock_movements(target_location);

-- 5. ROW LEVEL SECURITY (RLS) POLICIES
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approved_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requisition_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- Drop any existing policies to avoid name collision errors
DROP POLICY IF EXISTS "Allow public anon access to products" ON public.products;
DROP POLICY IF EXISTS "Allow public anon access to approved_users" ON public.approved_users;
DROP POLICY IF EXISTS "Allow public anon access to requisition_requests" ON public.requisition_requests;
DROP POLICY IF EXISTS "Allow public anon access to stock_movements" ON public.stock_movements;

-- Allow anonymous & authenticated access using your Supabase public anon key
CREATE POLICY "Allow public anon access to products" ON public.products
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to approved_users" ON public.approved_users
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to requisition_requests" ON public.requisition_requests
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to stock_movements" ON public.stock_movements
    FOR ALL USING (true) WITH CHECK (true);

-- 6. SEED INITIAL USERS
INSERT INTO public.approved_users (telegram_user_id, username, display_name, role, is_active, location)
VALUES 
    ('1001', 'admin_dave', 'Dave (Admin)', 'admin', true, 'Headquarters'),
    ('1002', 'elena_cafe_mgr', 'Elena (Cafe Manager)', 'cafe_manager', true, 'Main St. Branch'),
    ('1003', 'marcus_wh_mgr', 'Marcus (Warehouse Mgr)', 'warehouse_manager', true, 'Central Distribution Hub'),
    ('1004', 'alex_cafe_staff', 'Alex (Cafe Staff)', 'cafe_staff', true, 'Main St. Branch')
ON CONFLICT (telegram_user_id) DO NOTHING;

-- 7. SEED INITIAL PRODUCTS
INSERT INTO public.products (product_id, sku, name, unit, category, min_stock, is_active, balance, warehouse_stock)
VALUES
    ('prod-arabica-beans', 'BEV-001', 'Arabica Coffee Beans 1kg', 'bag', 'Coffee & Espresso', 15.0, true, 8.0, 120.0),
    ('prod-eco-cups-12oz', 'PKG-CUP-12', 'Eco Hot Cups 12oz (500pk)', 'carton', 'Packaging', 30.0, true, 14.0, 85.0),
    ('prod-oat-milk-1l', 'MILK-OAT-1L', 'Barista Organic Oat Milk 1L', 'case (12x)', 'Dairy & Milks', 20.0, true, 28.0, 60.0),
    ('prod-vanilla-syrup-750', 'SYR-VAN-750', 'Artisan Vanilla Syrup 750ml', 'bottle', 'Syrups & Flavors', 10.0, true, 18.0, 45.0),
    ('prod-matcha-powder-500g', 'BEV-TEA-MAT', 'Ceremonial Matcha Powder 500g', 'tin', 'Tea & Infusions', 5.0, true, 4.0, 25.0)
ON CONFLICT (product_id) DO NOTHING;

-- 8. ENABLE REALTIME REPLICATION
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'products'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.products;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'approved_users'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.approved_users;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'requisition_requests'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.requisition_requests;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables 
    WHERE pubname = 'supabase_realtime' AND tablename = 'stock_movements'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.stock_movements;
  END IF;
END $$;
