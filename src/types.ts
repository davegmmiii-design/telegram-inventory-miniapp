export type UserRole = 'admin' | 'manager' | 'operator';

export interface TelegramUser {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export interface ApprovedUser {
  telegram_user_id: number | string;
  username: string;
  display_name: string;
  role: UserRole;
  is_active: boolean;
}

export interface Product {
  product_id: string;
  sku: string;
  name: string;
  unit: string;
  min_stock: number;
  is_active: boolean;
  balance: number;
  low_stock: boolean;
  created_at?: string;
}

export interface StockMovement {
  id: string;
  product_id: string;
  sku?: string;
  product_name?: string;
  unit?: string;
  movement_type: 'stock_in' | 'stock_out';
  quantity_delta: number;
  note: string | null;
  request_id: string;
  actor_telegram_id: number | string;
  created_at: string;
}

export interface PendingMovementPayload {
  product_id: string;
  movement_type: 'stock_in' | 'stock_out';
  quantity: string;
  request_id: string;
  note: string | null;
}

export interface PendingMovementRecord {
  created_at: string;
  payload: PendingMovementPayload;
}
