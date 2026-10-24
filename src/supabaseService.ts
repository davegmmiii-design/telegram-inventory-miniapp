import { getSupabase } from './supabase';
import { Product, ApprovedUser, RequisitionRequest, StockMovement } from './types';

export const supabaseService = {
  // PRODUCTS
  async getProducts(): Promise<Product[] | null> {
    const sb = getSupabase();
    if (!sb) return null;
    const { data, error } = await sb
      .from('products')
      .select('*')
      .order('name', { ascending: true });
    if (error) {
      console.warn('Supabase getProducts error:', error.message);
      return null;
    }
    return (data || []).map((row: any) => ({
      product_id: String(row.product_id),
      sku: String(row.sku || ''),
      name: String(row.name || ''),
      unit: String(row.unit || 'unit'),
      category: row.category || 'General',
      min_stock: Number(row.min_stock || 0),
      is_active: Boolean(row.is_active ?? true),
      balance: Number(row.balance || 0),
      warehouse_stock: Number(row.warehouse_stock || 0),
      low_stock: Boolean(row.is_active && (Number(row.balance || 0) <= Number(row.min_stock || 0))),
      created_at: row.created_at || new Date().toISOString(),
    }));
  },

  async upsertProduct(product: Product): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const payload = {
      product_id: product.product_id,
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      category: product.category || 'General',
      min_stock: product.min_stock,
      is_active: product.is_active,
      balance: product.balance,
      warehouse_stock: product.warehouse_stock,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('products').upsert(payload, { onConflict: 'product_id' });
    if (error) {
      console.error('Supabase upsertProduct error:', error.message);
      return false;
    }
    return true;
  },

  // Atomic field-level updates to prevent race conditions between cafe & warehouse
  async updateProductCafeBalance(productId: string, newBalance: number): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb
      .from('products')
      .update({ balance: newBalance, updated_at: new Date().toISOString() })
      .eq('product_id', productId);
    if (error) {
      console.error('Supabase updateProductCafeBalance error:', error.message);
      return false;
    }
    return true;
  },

  async updateProductWarehouseStock(productId: string, newWarehouseStock: number): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb
      .from('products')
      .update({ warehouse_stock: newWarehouseStock, updated_at: new Date().toISOString() })
      .eq('product_id', productId);
    if (error) {
      console.error('Supabase updateProductWarehouseStock error:', error.message);
      return false;
    }
    return true;
  },

  async deleteProduct(productId: string): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb.from('products').delete().eq('product_id', productId);
    if (error) {
      console.error('Supabase deleteProduct error:', error.message);
      return false;
    }
    return true;
  },

  // USERS
  async getUsers(): Promise<ApprovedUser[] | null> {
    const sb = getSupabase();
    if (!sb) return null;
    const { data, error } = await sb
      .from('approved_users')
      .select('*')
      .order('created_at', { ascending: true });
    if (error) {
      console.warn('Supabase getUsers error:', error.message);
      return null;
    }
    return (data || []).map((row: any) => ({
      telegram_user_id: String(row.telegram_user_id),
      username: String(row.username || ''),
      display_name: String(row.display_name || ''),
      role: row.role as any,
      is_active: Boolean(row.is_active ?? true),
      location: row.location || 'Main Branch',
      created_at: row.created_at || new Date().toISOString(),
    }));
  },

  async upsertUser(user: ApprovedUser): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const payload = {
      telegram_user_id: String(user.telegram_user_id),
      username: user.username,
      display_name: user.display_name,
      role: user.role,
      is_active: user.is_active,
      location: user.location || 'Main Branch',
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('approved_users').upsert(payload, { onConflict: 'telegram_user_id' });
    if (error) {
      console.error('Supabase upsertUser error:', error.message);
      return false;
    }
    return true;
  },

  async deleteUser(telegramUserId: string | number): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const { error } = await sb.from('approved_users').delete().eq('telegram_user_id', String(telegramUserId));
    if (error) {
      console.error('Supabase deleteUser error:', error.message);
      return false;
    }
    return true;
  },

  // REQUISITIONS
  async getRequisitions(): Promise<RequisitionRequest[] | null> {
    const sb = getSupabase();
    if (!sb) return null;
    const { data, error } = await sb
      .from('requisition_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) {
      console.warn('Supabase getRequisitions error:', error.message);
      return null;
    }
    return (data || []).map((row: any) => ({
      id: String(row.id),
      product_id: String(row.product_id),
      product_name: String(row.product_name),
      sku: String(row.sku),
      unit: String(row.unit),
      requested_quantity: Number(row.requested_quantity),
      approved_quantity: row.approved_quantity !== null && row.approved_quantity !== undefined ? Number(row.approved_quantity) : undefined,
      received_quantity: row.received_quantity !== null && row.received_quantity !== undefined ? Number(row.received_quantity) : undefined,
      urgency: row.urgency || 'normal',
      reason: row.reason || undefined,
      cafe_name: row.cafe_name || 'Cafe',
      created_by_user_id: String(row.created_by_user_id),
      created_by_name: row.created_by_name,
      created_at: row.created_at,
      status: row.status,
      admin_approved_by: row.admin_approved_by || undefined,
      admin_approved_at: row.admin_approved_at || undefined,
      admin_notes: row.admin_notes || undefined,
      dispatched_by: row.dispatched_by || undefined,
      dispatched_at: row.dispatched_at || undefined,
      dispatch_tracking_ref: row.dispatch_tracking_ref || undefined,
      dispatch_notes: row.dispatch_notes || undefined,
      admin_notified: Boolean(row.admin_notified),
      received_by: row.received_by || undefined,
      received_at: row.received_at || undefined,
      delivery_condition: row.delivery_condition || undefined,
      delivery_report_notes: row.delivery_report_notes || undefined,
    }));
  },

  async upsertRequisition(req: RequisitionRequest): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const payload = {
      id: req.id,
      product_id: req.product_id,
      product_name: req.product_name,
      sku: req.sku,
      unit: req.unit,
      requested_quantity: req.requested_quantity,
      approved_quantity: req.approved_quantity ?? null,
      received_quantity: req.received_quantity ?? null,
      urgency: req.urgency,
      reason: req.reason || null,
      cafe_name: req.cafe_name,
      created_by_user_id: String(req.created_by_user_id),
      created_by_name: req.created_by_name,
      created_at: req.created_at,
      status: req.status,
      admin_approved_by: req.admin_approved_by || null,
      admin_approved_at: req.admin_approved_at || null,
      admin_notes: req.admin_notes || null,
      dispatched_by: req.dispatched_by || null,
      dispatched_at: req.dispatched_at || null,
      dispatch_tracking_ref: req.dispatch_tracking_ref || null,
      dispatch_notes: req.dispatch_notes || null,
      admin_notified: Boolean(req.admin_notified),
      received_by: req.received_by || null,
      received_at: req.received_at || null,
      delivery_condition: req.delivery_condition || null,
      delivery_report_notes: req.delivery_report_notes || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await sb.from('requisition_requests').upsert(payload, { onConflict: 'id' });
    if (error) {
      console.error('Supabase upsertRequisition error:', error.message);
      return false;
    }
    return true;
  },

  // MOVEMENTS
  async getMovements(): Promise<StockMovement[] | null> {
    const sb = getSupabase();
    if (!sb) return null;
    const { data, error } = await sb
      .from('stock_movements')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) {
      console.warn('Supabase getMovements error:', error.message);
      return null;
    }
    return (data || []).map((row: any) => ({
      id: String(row.id),
      product_id: String(row.product_id),
      sku: row.sku || '',
      product_name: row.product_name || '',
      unit: row.unit || '',
      movement_type: row.movement_type,
      quantity_delta: Number(row.quantity_delta),
      target_location: row.target_location || 'cafe',
      note: row.note || null,
      request_id: row.request_id || '',
      actor_telegram_id: String(row.actor_telegram_id),
      created_at: row.created_at || new Date().toISOString(),
    }));
  },

  async insertMovement(movement: StockMovement): Promise<boolean> {
    const sb = getSupabase();
    if (!sb) return false;
    const payload = {
      id: movement.id,
      product_id: movement.product_id,
      sku: movement.sku || null,
      product_name: movement.product_name || null,
      unit: movement.unit || null,
      movement_type: movement.movement_type,
      quantity_delta: movement.quantity_delta,
      target_location: movement.target_location || 'cafe',
      note: movement.note || null,
      request_id: movement.request_id || null,
      actor_telegram_id: String(movement.actor_telegram_id),
      created_at: movement.created_at,
    };
    const { error } = await sb.from('stock_movements').insert(payload);
    if (error) {
      console.error('Supabase insertMovement error:', error.message);
      return false;
    }
    return true;
  },

  // REALTIME SUBSCRIPTION
  subscribeToAll(onChanged: () => void): (() => void) | null {
    const sb = getSupabase();
    if (!sb) return null;

    try {
      const channel = sb
        .channel('zingstock-realtime-channel')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => onChanged())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'requisition_requests' }, () => onChanged())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'stock_movements' }, () => onChanged())
        .on('postgres_changes', { event: '*', schema: 'public', table: 'approved_users' }, () => onChanged())
        .subscribe();

      return () => {
        sb.removeChannel(channel);
      };
    } catch (err) {
      console.error('Failed to subscribe to Supabase Realtime channel:', err);
      return null;
    }
  },

  // SEED DATABASE ON DEMAND
  async seedStarterCatalog(
    products: Product[],
    users: ApprovedUser[],
    reqs: RequisitionRequest[],
    movements: StockMovement[]
  ): Promise<{ success: boolean; message: string }> {
    const sb = getSupabase();
    if (!sb) return { success: false, message: 'Supabase client not connected' };

    try {
      // 1. Users
      for (const u of users) {
        await this.upsertUser(u);
      }
      // 2. Products
      for (const p of products) {
        await this.upsertProduct(p);
      }
      // 3. Requisitions
      for (const r of reqs) {
        await this.upsertRequisition(r);
      }
      // 4. Movements
      for (const m of movements) {
        await this.insertMovement(m);
      }
      return { success: true, message: 'Database initialized with starter catalog!' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Failed to seed database' };
    }
  },
};
