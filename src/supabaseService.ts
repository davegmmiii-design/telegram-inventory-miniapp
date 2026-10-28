import { ApprovedUser, Product, RequisitionRequest, StockMovement } from './types';

export interface InventoryData {
  products: Product[];
  requisitions: RequisitionRequest[];
  movements: StockMovement[];
  users: ApprovedUser[];
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...init.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
  return body as T;
}

export const supabaseService = {
  authenticate(initData: string) {
    return request<{ user: ApprovedUser }>('/api/session', { method: 'POST', body: JSON.stringify({ initData }) });
  },

  getSession() {
    return request<{ user: ApprovedUser }>('/api/session');
  },

  async getData(): Promise<InventoryData> {
    const body = await request<{ products: any[]; requisitions: any[]; movements: any[]; users: any[] }>('/api/data');
    return {
      products: body.products.map(row => ({
        product_id: String(row.product_id), sku: String(row.sku || ''), name: String(row.name || ''), unit: String(row.unit || 'unit'),
        category: row.category || 'General', min_stock: Number(row.min_stock || 0), is_active: Boolean(row.is_active),
        balance: Number(row.balance || 0), warehouse_stock: Number(row.warehouse_stock || 0),
        low_stock: Boolean(row.is_active && Number(row.balance || 0) <= Number(row.min_stock || 0)), created_at: row.created_at,
      })),
      requisitions: body.requisitions.map(row => ({
        ...row, id: String(row.id), product_id: String(row.product_id), requested_quantity: Number(row.requested_quantity),
        approved_quantity: row.approved_quantity == null ? undefined : Number(row.approved_quantity),
        received_quantity: row.received_quantity == null ? undefined : Number(row.received_quantity),
        created_by_user_id: String(row.created_by_user_id),
      })),
      movements: body.movements.map(row => ({ ...row, id: String(row.id), quantity_delta: Number(row.quantity_delta), actor_telegram_id: String(row.actor_telegram_id) })),
      users: body.users.map(row => ({ ...row, telegram_user_id: String(row.telegram_user_id) })),
    };
  },

  async performAction<T = unknown>(action: string, payload: Record<string, unknown>): Promise<T> {
    const idempotencyKey = crypto.randomUUID();
    const body = await request<{ result: T }>('/api/actions', { method: 'POST', body: JSON.stringify({ action, payload, idempotencyKey }) });
    return body.result;
  },

  async signOut(): Promise<void> {
    await request('/api/session', { method: 'DELETE' });
  },
};
