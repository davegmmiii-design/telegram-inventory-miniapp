export type UserRole = 'admin' | 'cafe_manager' | 'warehouse_manager' | 'cafe_staff';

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
  location?: string;
  created_at?: string;
}

export interface Product {
  product_id: string;
  sku: string;
  name: string;
  unit: string;
  category?: string;
  min_stock: number;
  is_active: boolean;
  balance: number; // Cafe stock balance
  warehouse_stock: number; // Warehouse stock balance
  low_stock: boolean;
  created_at?: string;
}

export interface StockMovement {
  id: string;
  product_id: string;
  sku?: string;
  product_name?: string;
  unit?: string;
  movement_type: 'stock_in' | 'stock_out' | 'warehouse_purchase' | 'warehouse_adjustment' | 'warehouse_dispatch';
  quantity_delta: number;
  target_location?: 'warehouse' | 'cafe';
  note: string | null;
  request_id: string;
  actor_telegram_id: number | string;
  created_at: string;
}

export type RequisitionStatus =
  | 'pending_admin'
  | 'approved_warehouse'
  | 'rejected'
  | 'dispatched'
  | 'delivered_completed';

export interface RequisitionRequest {
  id: string;
  product_id: string;
  product_name: string;
  sku: string;
  unit: string;
  requested_quantity: number;
  approved_quantity?: number;
  received_quantity?: number;
  urgency: 'normal' | 'urgent' | 'critical';
  reason?: string;
  cafe_name: string;
  created_by_user_id: number | string;
  created_by_name: string;
  created_at: string;
  status: RequisitionStatus;

  // Step 2: Admin Approval
  admin_approved_by?: string;
  admin_approved_at?: string;
  admin_notes?: string;

  // Step 3: Warehouse Dispatch
  dispatched_by?: string;
  dispatched_at?: string;
  dispatch_tracking_ref?: string;
  dispatch_notes?: string;
  admin_notified?: boolean;

  // Step 4: Cafe Received & Delivery Report
  received_by?: string;
  received_at?: string;
  delivery_condition?: 'good' | 'damaged' | 'partial';
  delivery_report_notes?: string;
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
