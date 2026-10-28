import {
  Product,
  StockMovement,
  ApprovedUser,
  PendingMovementRecord,
  PendingMovementPayload,
  UserRole,
  RequisitionRequest,
} from './types';
import {
  INITIAL_PRODUCTS,
  INITIAL_MOVEMENTS,
  INITIAL_USERS,
  INITIAL_REQUISITIONS,
} from './mockData';
import { supabaseService } from './supabaseService';

const STORAGE_KEYS = {
  PRODUCTS: 'zingstock_products_v3',
  MOVEMENTS: 'zingstock_movements_v3',
  USERS: 'zingstock_users_v3',
  REQUISITIONS: 'zingstock_requisitions_v3',
};

export function isLocalStorageAvailable(): boolean {
  try {
    const testKey = '__zingstock_test__';
    localStorage.setItem(testKey, '1');
    localStorage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

// ---------------- PRODUCTS ----------------
export function getStoredProducts(): Product[] {
  if (!isLocalStorageAvailable()) return [...INITIAL_PRODUCTS];
  const raw = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(INITIAL_PRODUCTS));
    return [...INITIAL_PRODUCTS];
  }
  try {
    const list: Product[] = JSON.parse(raw);
    return list.map(p => ({
      ...p,
      warehouse_stock: p.warehouse_stock !== undefined ? p.warehouse_stock : 50,
      balance: p.balance !== undefined ? p.balance : 0,
    }));
  } catch {
    return [...INITIAL_PRODUCTS];
  }
}

export function saveStoredProducts(products: Product[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }
}

// ---------------- MOVEMENTS ----------------
export function getStoredMovements(): StockMovement[] {
  if (!isLocalStorageAvailable()) return [...INITIAL_MOVEMENTS];
  const raw = localStorage.getItem(STORAGE_KEYS.MOVEMENTS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEYS.MOVEMENTS, JSON.stringify(INITIAL_MOVEMENTS));
    return [...INITIAL_MOVEMENTS];
  }
  try {
    return JSON.parse(raw);
  } catch {
    return [...INITIAL_MOVEMENTS];
  }
}

export function saveStoredMovements(movements: StockMovement[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.MOVEMENTS, JSON.stringify(movements));
  }
}

// ---------------- USERS ----------------
export function getStoredUsers(): ApprovedUser[] {
  if (!isLocalStorageAvailable()) return [...INITIAL_USERS];
  const raw = localStorage.getItem(STORAGE_KEYS.USERS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(INITIAL_USERS));
    return [...INITIAL_USERS];
  }
  try {
    return JSON.parse(raw);
  } catch {
    return [...INITIAL_USERS];
  }
}

export function saveStoredUsers(users: ApprovedUser[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
  }
}

// ---------------- REQUISITIONS (THE WORKFLOW) ----------------
export function getStoredRequisitions(): RequisitionRequest[] {
  if (!isLocalStorageAvailable()) return [...INITIAL_REQUISITIONS];
  const raw = localStorage.getItem(STORAGE_KEYS.REQUISITIONS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEYS.REQUISITIONS, JSON.stringify(INITIAL_REQUISITIONS));
    return [...INITIAL_REQUISITIONS];
  }
  try {
    return JSON.parse(raw);
  } catch {
    return [...INITIAL_REQUISITIONS];
  }
}

export function saveStoredRequisitions(reqs: RequisitionRequest[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.REQUISITIONS, JSON.stringify(reqs));
  }
}

// ---------------- FULL SUPABASE CLOUD SYNC ----------------
export async function syncFromSupabase(): Promise<{
  synced: boolean;
  products?: Product[];
  users?: ApprovedUser[];
  requisitions?: RequisitionRequest[];
  movements?: StockMovement[];
  error?: string;
}> {
  try {
    const data = await supabaseService.getData();
    saveStoredProducts(data.products);
    saveStoredUsers(data.users);
    saveStoredRequisitions(data.requisitions);
    saveStoredMovements(data.movements);

    return {
      synced: true,
      products: data.products,
      users: data.users,
      requisitions: data.requisitions,
      movements: data.movements,
    };
  } catch (err: any) {
    console.error('syncFromSupabase error:', err);
    return { synced: false, error: err?.message };
  }
}

// Admin add user
export function addApprovedUser(
  telegramUserId: number | string,
  username: string,
  displayName: string,
  role: UserRole,
  location: string = 'Main Branch'
): ApprovedUser {
  const users = getStoredUsers();
  const idStr = String(telegramUserId).trim();

  if (!idStr) {
    throw new Error('Telegram Chat ID cannot be empty.');
  }

  if (users.some(u => String(u.telegram_user_id) === idStr)) {
    throw new Error(`User with Telegram Chat ID "${idStr}" already exists.`);
  }

  const newUser: ApprovedUser = {
    telegram_user_id: idStr,
    username: username.trim().replace(/^@/, '') || `user_${idStr}`,
    display_name: displayName.trim() || `User ${idStr}`,
    role,
    is_active: true,
    location: location.trim() || 'Main Branch',
    created_at: new Date().toISOString(),
  };

  users.push(newUser);
  saveStoredUsers(users);


  return newUser;
}

// Admin delete user
export function deleteApprovedUser(telegramUserId: number | string): void {
  const users = getStoredUsers();
  const idStr = String(telegramUserId);
  const filtered = users.filter(u => String(u.telegram_user_id) !== idStr);

  if (filtered.length === users.length) {
    throw new Error('User not found.');
  }

  saveStoredUsers(filtered);

}

// Admin toggle user active
export function toggleUserActive(telegramUserId: number | string): ApprovedUser {
  const users = getStoredUsers();
  const idStr = String(telegramUserId);
  const index = users.findIndex(u => String(u.telegram_user_id) === idStr);

  if (index === -1) {
    throw new Error('User not found.');
  }

  users[index].is_active = !users[index].is_active;
  saveStoredUsers(users);


  return users[index];
}

// Step 1: Cafe Manager (or Staff) creates requisition for Admin
export function createRequisitionRequest(
  productId: string,
  quantity: number,
  reason: string,
  creator: ApprovedUser,
  urgency: 'normal' | 'urgent' | 'critical' = 'normal'
): RequisitionRequest {
  const products = getStoredProducts();
  const product = products.find(p => p.product_id === productId);

  if (!product) {
    throw new Error('Selected product does not exist.');
  }

  if (quantity <= 0) {
    throw new Error('Requested quantity must be greater than zero.');
  }

  const reqs = getStoredRequisitions();
  const newReq: RequisitionRequest = {
    id: `REQ-${crypto.randomUUID()}`,
    product_id: product.product_id,
    product_name: product.name,
    sku: product.sku,
    unit: product.unit,
    requested_quantity: quantity,
    urgency,
    reason: reason.trim() || undefined,
    cafe_name: creator.location || 'Cafe Main Branch',
    created_by_user_id: creator.telegram_user_id,
    created_by_name: creator.display_name,
    created_at: new Date().toISOString(),
    status: 'pending_admin',
  };

  reqs.unshift(newReq);
  saveStoredRequisitions(reqs);


  return newReq;
}

// Step 2: Admin approves request -> sent to warehouse
export function approveRequisitionByAdmin(
  reqId: string,
  approvedQty: number,
  adminNotes: string,
  adminUser: ApprovedUser
): RequisitionRequest {
  if (adminUser.role !== 'admin') {
    throw new Error('Only administrators can approve requisitions.');
  }

  const reqs = getStoredRequisitions();
  const index = reqs.findIndex(r => r.id === reqId);
  if (index === -1) throw new Error('Requisition not found.');

  const target = { ...reqs[index] };
  if (target.status !== 'pending_admin') {
    throw new Error('This requisition has already been processed.');
  }

  target.status = 'approved_warehouse';
  target.approved_quantity = approvedQty > 0 ? approvedQty : target.requested_quantity;
  target.admin_approved_by = adminUser.display_name;
  target.admin_approved_at = new Date().toISOString();
  target.admin_notes = adminNotes.trim() || 'Approved by Admin';

  reqs[index] = target;
  saveStoredRequisitions(reqs);


  return target;
}

// Admin rejects request
export function rejectRequisitionByAdmin(
  reqId: string,
  reason: string,
  adminUser: ApprovedUser
): RequisitionRequest {
  if (adminUser.role !== 'admin') {
    throw new Error('Only administrators can reject requisitions.');
  }

  const reqs = getStoredRequisitions();
  const index = reqs.findIndex(r => r.id === reqId);
  if (index === -1) throw new Error('Requisition not found.');

  const target = { ...reqs[index] };
  target.status = 'rejected';
  target.admin_approved_by = adminUser.display_name;
  target.admin_approved_at = new Date().toISOString();
  target.admin_notes = reason.trim() || 'Rejected by Admin';

  reqs[index] = target;
  saveStoredRequisitions(reqs);


  return target;
}

// Step 3: Warehouse Manager dispatches product -> DEDUCTS WAREHOUSE STOCK & notifies Admin!
export function dispatchRequisitionByWarehouse(
  reqId: string,
  trackingRef: string,
  dispatchNotes: string,
  warehouseUser: ApprovedUser
): { requisition: RequisitionRequest; movement: StockMovement } {
  if (warehouseUser.role !== 'warehouse_manager' && warehouseUser.role !== 'admin') {
    throw new Error('Only Warehouse Managers (or Admins) can dispatch orders.');
  }

  const reqs = getStoredRequisitions();
  const index = reqs.findIndex(r => r.id === reqId);
  if (index === -1) throw new Error('Requisition not found.');

  const target = { ...reqs[index] };
  if (target.status !== 'approved_warehouse') {
    throw new Error('Requisition must be approved by Admin before dispatch.');
  }

  const dispatchQty = target.approved_quantity || target.requested_quantity;

  // Deduct from Warehouse Stock
  const products = getStoredProducts();
  const pIndex = products.findIndex(p => p.product_id === target.product_id);
  if (pIndex !== -1) {
    const prod = products[pIndex];
    const currentWhse = prod.warehouse_stock !== undefined ? prod.warehouse_stock : 0;
    if (currentWhse < dispatchQty) {
      throw new Error(
        `Cannot dispatch ${dispatchQty} ${prod.unit}. Warehouse stock is only ${currentWhse} ${prod.unit}.`
      );
    }
    prod.warehouse_stock = Math.round((currentWhse - dispatchQty) * 1000) / 1000;
    products[pIndex] = prod;
    saveStoredProducts(products);

  }

  // Update Requisition Status
  target.status = 'dispatched';
  target.dispatched_by = warehouseUser.display_name;
  target.dispatched_at = new Date().toISOString();
  target.dispatch_tracking_ref = trackingRef.trim() || `TRK-${Math.floor(1000 + Math.random() * 9000)}`;
  target.dispatch_notes = dispatchNotes.trim() || 'Packed and dispatched from Central Distribution.';
  target.admin_notified = true;

  reqs[index] = target;
  saveStoredRequisitions(reqs);


  // Record Warehouse stock out movement
  const movements = getStoredMovements();
  const dispatchMovement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    product_id: target.product_id,
    sku: target.sku,
    product_name: target.product_name,
    unit: target.unit,
    movement_type: 'warehouse_dispatch',
    quantity_delta: -dispatchQty,
    target_location: 'warehouse',
    note: `Warehouse Dispatch for ${target.id} to ${target.cafe_name}. Tracking: ${target.dispatch_tracking_ref}`,
    request_id: `req-whse-disp-${target.id}-${Date.now()}`,
    actor_telegram_id: warehouseUser.telegram_user_id,
    created_at: new Date().toISOString(),
  };

  movements.unshift(dispatchMovement);
  saveStoredMovements(movements);


  return { requisition: target, movement: dispatchMovement };
}

// Warehouse Manager: Manual Restock / Purchase (ADD) or Damage Adjustment (DEDUCT)
export function warehouseAdjustStock(
  productId: string,
  quantityDelta: number,
  reason: string,
  user: ApprovedUser
): { product: Product; movement: StockMovement } {
  if (user.role !== 'warehouse_manager' && user.role !== 'admin') {
    throw new Error('Only Warehouse Managers (or Admins) can adjust warehouse stock.');
  }

  if (!quantityDelta || isNaN(quantityDelta)) {
    throw new Error('Enter a valid non-zero quantity.');
  }

  const products = getStoredProducts();
  const pIndex = products.findIndex(p => p.product_id === productId);
  if (pIndex === -1) {
    throw new Error('Product not found.');
  }

  const prod = products[pIndex];
  const currentStock = prod.warehouse_stock !== undefined ? prod.warehouse_stock : 0;
  const newStock = Math.round((currentStock + quantityDelta) * 1000) / 1000;

  if (newStock < 0) {
    throw new Error(
      `Cannot deduct ${Math.abs(quantityDelta)} ${prod.unit}. Warehouse stock is only ${currentStock} ${prod.unit}.`
    );
  }

  prod.warehouse_stock = newStock;
  products[pIndex] = prod;
  saveStoredProducts(products);


  const isPurchase = quantityDelta > 0;
  const movements = getStoredMovements();
  const movement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    product_id: prod.product_id,
    sku: prod.sku,
    product_name: prod.name,
    unit: prod.unit,
    movement_type: isPurchase ? 'warehouse_purchase' : 'warehouse_adjustment',
    quantity_delta: quantityDelta,
    target_location: 'warehouse',
    note: reason.trim() || (isPurchase ? `New supplier purchase restock` : `Warehouse inventory write-off/deduction`),
    request_id: `req-whse-adj-${Date.now()}`,
    actor_telegram_id: user.telegram_user_id,
    created_at: new Date().toISOString(),
  };

  movements.unshift(movement);
  saveStoredMovements(movements);


  return { product: prod, movement };
}

// Cafe Manager / Staff: Record usage / consumption of cafe stock
export function cafeRecordUsage(
  productId: string,
  quantityUsed: number,
  reason: string,
  user: ApprovedUser
): { product: Product; movement: StockMovement } {
  if (quantityUsed <= 0 || isNaN(quantityUsed)) {
    throw new Error('Enter a valid quantity greater than zero.');
  }

  const products = getStoredProducts();
  const pIndex = products.findIndex(p => p.product_id === productId);
  if (pIndex === -1) {
    throw new Error('Product not found.');
  }

  const prod = products[pIndex];
  const currentBalance = prod.balance !== undefined ? prod.balance : 0;
  if (currentBalance < quantityUsed) {
    throw new Error(
      `Cannot use ${quantityUsed} ${prod.unit}. Current cafe balance is only ${currentBalance} ${prod.unit}.`
    );
  }

  const newBalance = Math.round((currentBalance - quantityUsed) * 1000) / 1000;
  prod.balance = newBalance;
  prod.low_stock = prod.is_active && prod.balance <= prod.min_stock;
  products[pIndex] = prod;
  saveStoredProducts(products);


  const movements = getStoredMovements();
  const movement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    product_id: prod.product_id,
    sku: prod.sku,
    product_name: prod.name,
    unit: prod.unit,
    movement_type: 'stock_out',
    quantity_delta: -quantityUsed,
    target_location: 'cafe',
    note: reason.trim() || `Cafe shift bar usage / consumed`,
    request_id: `req-cafe-use-${Date.now()}`,
    actor_telegram_id: user.telegram_user_id,
    created_at: new Date().toISOString(),
  };

  movements.unshift(movement);
  saveStoredMovements(movements);


  return { product: prod, movement };
}

// Step 4: Cafe user receives goods, files delivery report -> updates cafe stock & completes!
export function confirmDeliveryAndFileReport(
  reqId: string,
  receivedQty: number,
  condition: 'good' | 'damaged' | 'partial',
  reportNotes: string,
  receiverUser: ApprovedUser
): { requisition: RequisitionRequest; movement: StockMovement } {
  const reqs = getStoredRequisitions();
  const index = reqs.findIndex(r => r.id === reqId);
  if (index === -1) throw new Error('Requisition not found.');

  const target = { ...reqs[index] };
  if (target.status !== 'dispatched') {
    throw new Error('Only dispatched requisitions can be confirmed as delivered.');
  }

  const actualQty = receivedQty > 0 ? receivedQty : (target.approved_quantity || target.requested_quantity);

  target.status = 'delivered_completed';
  target.received_quantity = actualQty;
  target.received_by = receiverUser.display_name;
  target.received_at = new Date().toISOString();
  target.delivery_condition = condition;
  target.delivery_report_notes = reportNotes.trim() || `Received by ${receiverUser.display_name} in ${condition} condition.`;

  reqs[index] = target;
  saveStoredRequisitions(reqs);


  // Automatically update Cafe stock balance and record StockMovement!
  const products = getStoredProducts();
  const pIndex = products.findIndex(p => p.product_id === target.product_id);
  if (pIndex !== -1) {
    const prod = products[pIndex];
    prod.balance = Math.round((prod.balance + actualQty) * 1000) / 1000;
    prod.low_stock = prod.is_active && prod.balance <= prod.min_stock;
    products[pIndex] = prod;
    saveStoredProducts(products);

  }

  const movements = getStoredMovements();
  const newMovement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    product_id: target.product_id,
    sku: target.sku,
    product_name: target.product_name,
    unit: target.unit,
    movement_type: 'stock_in',
    quantity_delta: actualQty,
    target_location: 'cafe',
    note: `Delivery Report for ${target.id}: ${target.delivery_report_notes}`,
    request_id: `req-delivery-${target.id}-${Date.now()}`,
    actor_telegram_id: receiverUser.telegram_user_id,
    created_at: new Date().toISOString(),
  };

  movements.unshift(newMovement);
  saveStoredMovements(movements);


  return { requisition: target, movement: newMovement };
}

// ---------------- PRODUCT CRUD ----------------
export function createNewProduct(
  sku: string,
  name: string,
  unit: string,
  minStock: number,
  category: string,
  userRole: UserRole,
  initialWarehouseStock: number = 50
): Product {
  if (userRole !== 'admin') {
    throw new Error('Only administrators can add new products.');
  }

  const cleanSku = sku.trim().toUpperCase();
  const cleanName = name.trim();
  const cleanUnit = unit.trim();

  if (!cleanSku || !cleanName || !cleanUnit) {
    throw new Error('SKU, name, and unit cannot be blank.');
  }

  const products = getStoredProducts();
  if (products.some(p => p.sku.toUpperCase() === cleanSku)) {
    throw new Error('A product with this SKU already exists.');
  }

  const newProduct: Product = {
    product_id: crypto.randomUUID ? crypto.randomUUID() : `prod-${Date.now()}`,
    sku: cleanSku,
    name: cleanName,
    unit: cleanUnit,
    category: category.trim() || 'General',
    min_stock: minStock >= 0 ? minStock : 0,
    is_active: true,
    balance: 0,
    warehouse_stock: initialWarehouseStock >= 0 ? initialWarehouseStock : 0,
    low_stock: 0 <= minStock,
    created_at: new Date().toISOString(),
  };

  products.push(newProduct);
  saveStoredProducts(products);


  return newProduct;
}

export function deleteProduct(productId: string, userRole: UserRole): void {
  if (userRole !== 'admin') {
    throw new Error('Only administrators can delete products.');
  }

  const products = getStoredProducts();
  const filtered = products.filter(p => p.product_id !== productId);

  if (filtered.length === products.length) {
    throw new Error('Product not found.');
  }

  saveStoredProducts(filtered);

}

export function toggleProductActive(productId: string, userRole: UserRole): Product {
  if (userRole !== 'admin') {
    throw new Error('Only administrators can toggle product status.');
  }

  const products = getStoredProducts();
  const index = products.findIndex(p => p.product_id === productId);
  if (index === -1) {
    throw new Error('Product not found.');
  }

  products[index].is_active = !products[index].is_active;
  products[index].low_stock = products[index].is_active && products[index].balance <= products[index].min_stock;
  saveStoredProducts(products);


  return products[index];
}

export function updateProductDetails(
  productId: string,
  updates: {
    sku?: string;
    name?: string;
    unit?: string;
    category?: string;
    min_stock?: number;
    warehouse_stock?: number;
    is_active?: boolean;
  },
  userRole: UserRole
): Product {
  if (userRole !== 'admin' && userRole !== 'warehouse_manager') {
    throw new Error('Admin or Warehouse Manager privilege required.');
  }

  const products = getStoredProducts();
  const index = products.findIndex(p => p.product_id === productId);
  if (index === -1) {
    throw new Error('Product not found.');
  }

  const target = { ...products[index] };

  if (updates.sku !== undefined) {
    const cleanSku = updates.sku.trim().toUpperCase();
    if (!cleanSku) throw new Error('SKU cannot be blank.');
    const duplicate = products.find(p => p.product_id !== productId && p.sku.toUpperCase() === cleanSku);
    if (duplicate) throw new Error('A product with this SKU already exists.');
    target.sku = cleanSku;
  }

  if (updates.name !== undefined) {
    const cleanName = updates.name.trim();
    if (!cleanName) throw new Error('Name cannot be blank.');
    target.name = cleanName;
  }

  if (updates.unit !== undefined) {
    const cleanUnit = updates.unit.trim();
    if (!cleanUnit) throw new Error('Unit cannot be blank.');
    target.unit = cleanUnit;
  }

  if (updates.category !== undefined) {
    target.category = updates.category.trim();
  }

  if (updates.min_stock !== undefined) {
    if (isNaN(updates.min_stock) || updates.min_stock < 0) {
      throw new Error('Minimum stock must be non-negative.');
    }
    target.min_stock = updates.min_stock;
  }

  if (updates.warehouse_stock !== undefined) {
    if (isNaN(updates.warehouse_stock) || updates.warehouse_stock < 0) {
      throw new Error('Warehouse stock must be non-negative.');
    }
    target.warehouse_stock = updates.warehouse_stock;
  }

  if (updates.is_active !== undefined) {
    target.is_active = updates.is_active;
  }

  target.low_stock = target.is_active && target.balance <= target.min_stock;
  products[index] = target;
  saveStoredProducts(products);


  return target;
}

// Seed starter catalog to Supabase cloud on demand
export async function seedStarterCatalogToCloud(): Promise<{ success: boolean; message: string }> {
  return { success: false, message: 'Starter data cannot be uploaded from the browser. Add products and staff through the authorized admin tools.' };
}

// Clear local storage and reset to clean initial state
export function clearLocalStorageAndReset(): void {
  if (isLocalStorageAvailable()) {
    localStorage.removeItem(STORAGE_KEYS.PRODUCTS);
    localStorage.removeItem(STORAGE_KEYS.USERS);
    localStorage.removeItem(STORAGE_KEYS.REQUISITIONS);
    localStorage.removeItem(STORAGE_KEYS.MOVEMENTS);
  }
}

