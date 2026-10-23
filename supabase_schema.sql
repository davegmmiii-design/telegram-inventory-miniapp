-- ========================================================
-- ZingStock Inventory — Supabase Database Migration Schema
-- ========================================================
-- Run this script in your Supabase project's SQL Editor:
-- https://supabase.com/dashboard/project/_/sql
-- ========================================================

-- 1. PRODUCTS TABLE
CREATE TABLE IF NOT EXISTS public.products (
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
CREATE TABLE IF NOT EXISTS public.approved_users (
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
CREATE TABLE IF NOT EXISTS public.requisition_requests (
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
CREATE TABLE IF NOT EXISTS public.stock_movements (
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
-- Enable Row Level Security
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approved_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requisition_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;

-- Allow anonymous / authenticated read and write using your Supabase anon public API key:
-- (You can restrict these further based on Telegram JWT if using custom auth headers)
CREATE POLICY "Allow public anon access to products" ON public.products
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to approved_users" ON public.approved_users
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to requisition_requests" ON public.requisition_requests
    FOR ALL USING (true) WITH CHECK (true);

CREATE POLICY "Allow public anon access to stock_movements" ON public.stock_movements
    FOR ALL USING (true) WITH CHECK (true);

-- 6. SEED INITIAL ADMIN USER (Optional: replace with your real Telegram user ID)
INSERT INTO public.approved_users (telegram_user_id, username, display_name, role, is_active, location)
VALUES 
    ('1001', 'admin', 'Super Admin', 'admin', true, 'Headquarters'),
    ('1002', 'cafemgr', 'Cafe Manager', 'cafe_manager', true, 'Main Branch Cafe'),
    ('1003', 'whsemgr', 'Warehouse Dispatcher', 'warehouse_manager', true, 'Central Distribution')
ON CONFLICT (telegram_user_id) DO NOTHING;

-- 7. SEED INITIAL PRODUCTS (Optional starter catalog)
INSERT INTO public.products (product_id, sku, name, unit, category, min_stock, is_active, balance, warehouse_stock)
VALUES
    ('prod-espresso-beans', 'CF-001', 'Specialty Espresso Beans', 'kg', 'Coffee Beans', 5.0, true, 18.5, 120.0),
    ('prod-whole-milk', 'MK-002', 'Whole Organic Milk', 'carton', 'Dairy & Milks', 12.0, true, 24.0, 80.0),
    ('prod-oat-milk', 'MK-003', 'Barista Oat Milk', 'carton', 'Dairy & Milks', 8.0, true, 14.0, 65.0),
    ('prod-vanilla-syrup', 'SY-004', 'Vanilla Bean Syrup (750ml)', 'bottle', 'Syrups & Flavors', 3.0, true, 4.0, 25.0),
    ('prod-takeaway-cups-12oz', 'PKG-005', 'Eco Takeaway Cups 12oz', 'pack', 'Packaging', 10.0, true, 8.0, 50.0),
    ('prod-matcha-powder', 'TEA-006', 'Ceremonial Matcha Powder', 'tin', 'Teas & Powders', 2.0, true, 3.5, 15.0)
ON CONFLICT (product_id) DO NOTHING;
