import { Product, StockMovement, ApprovedUser, PendingMovementRecord, PendingMovementPayload, UserRole } from './types';
import { INITIAL_PRODUCTS, INITIAL_MOVEMENTS, INITIAL_USERS } from './mockData';

const STORAGE_KEYS = {
  PRODUCTS: 'zingstock_products_v1',
  MOVEMENTS: 'zingstock_movements_v1',
  USERS: 'zingstock_users_v1',
  ACTIVE_USER_ID: 'zingstock_active_user_id',
};

// Helper: check localStorage availability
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

// Load products
export function getStoredProducts(): Product[] {
  if (!isLocalStorageAvailable()) return [...INITIAL_PRODUCTS];
  const raw = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
  if (!raw) {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(INITIAL_PRODUCTS));
    return [...INITIAL_PRODUCTS];
  }
  try {
    return JSON.parse(raw);
  } catch {
    return [...INITIAL_PRODUCTS];
  }
}

// Save products
export function saveStoredProducts(products: Product[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }
}

// Load movements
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

// Save movements
export function saveStoredMovements(movements: StockMovement[]): void {
  if (isLocalStorageAvailable()) {
    localStorage.setItem(STORAGE_KEYS.MOVEMENTS, JSON.stringify(movements));
  }
}

// Load users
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

// Pending movement helpers (per Telegram user ID)
export function getPendingStorageKey(userId: string | number): string {
  return `zingstock.pendingMovement.${userId}`;
}

export function getPendingMovement(userId: string | number): PendingMovementRecord | null {
  if (!isLocalStorageAvailable()) return null;
  try {
    const raw = localStorage.getItem(getPendingStorageKey(userId));
    if (!raw) return null;
    const record = JSON.parse(raw);
    if (!isValidPendingRecord(record)) return null;
    return record;
  } catch {
    return null;
  }
}

export function savePendingMovement(userId: string | number, record: PendingMovementRecord): boolean {
  if (!isLocalStorageAvailable()) return false;
  try {
    localStorage.setItem(getPendingStorageKey(userId), JSON.stringify(record));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingMovement(userId: string | number): boolean {
  if (!isLocalStorageAvailable()) return false;
  try {
    localStorage.removeItem(getPendingStorageKey(userId));
    return true;
  } catch {
    return false;
  }
}

export function isValidPendingRecord(record: any): record is PendingMovementRecord {
  if (!record || typeof record !== 'object' || !record.payload) return false;
  const p = record.payload;
  return (
    typeof p.product_id === 'string' &&
    ['stock_in', 'stock_out'].includes(p.movement_type) &&
    typeof p.quantity === 'string' &&
    Number.isFinite(Number(p.quantity)) &&
    Number(p.quantity) > 0 &&
    typeof p.request_id === 'string' &&
    p.request_id.length > 0 &&
    (p.note === null || typeof p.note === 'string')
  );
}

// Core inventory operations matching backend behavior
export interface MovementResult {
  status: 'ok';
  duplicate: boolean;
  movement: StockMovement;
}

export function recordStockMovement(
  payload: PendingMovementPayload,
  actorUserId: number | string,
  userRole: UserRole
): MovementResult {
  if (!['admin', 'manager', 'operator'].includes(userRole)) {
    throw new Error('Your role is not permitted to perform this action.');
  }

  const movements = getStoredMovements();
  const products = getStoredProducts();

  const quantityNum = Number(payload.quantity);
  if (!Number.isFinite(quantityNum) || quantityNum <= 0) {
    throw new Error('Quantity must be a number greater than 0.');
  }

  const quantityDelta = payload.movement_type === 'stock_in' ? quantityNum : -quantityNum;
  const cleanNote = payload.note ? payload.note.trim() : null;

  // Idempotency check matching Postgres advisory lock and request_id check
  const existingMovement = movements.find(m => m.request_id === payload.request_id);
  if (existingMovement) {
    const isSame =
      existingMovement.product_id === payload.product_id &&
      existingMovement.movement_type === payload.movement_type &&
      Math.abs(existingMovement.quantity_delta - quantityDelta) < 0.0001 &&
      (existingMovement.note ?? null) === cleanNote;

    if (!isSame) {
      const err = new Error('This request ID was already used for a different movement.');
      (err as any).status = 409;
      throw err;
    }

    return {
      status: 'ok',
      duplicate: true,
      movement: existingMovement,
    };
  }

  // Find product
  const productIndex = products.findIndex(p => p.product_id === payload.product_id);
  if (productIndex === -1) {
    const err = new Error('Product not found.');
    (err as any).status = 404;
    throw err;
  }

  const targetProduct = products[productIndex];
  if (!targetProduct.is_active) {
    const err = new Error('Active product not found.');
    (err as any).status = 404;
    throw err;
  }

  // Check sufficient stock on issue
  const newBalance = targetProduct.balance + quantityDelta;
  if (newBalance < 0) {
    const err = new Error(
      `Insufficient stock for this movement. Current balance is ${targetProduct.balance} ${targetProduct.unit}, requested issue is ${quantityNum} ${targetProduct.unit}.`
    );
    (err as any).status = 409;
    throw err;
  }

  // Create movement
  const newMovement: StockMovement = {
    id: `mov-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    product_id: targetProduct.product_id,
    sku: targetProduct.sku,
    product_name: targetProduct.name,
    unit: targetProduct.unit,
    movement_type: payload.movement_type,
    quantity_delta: quantityDelta,
    note: cleanNote,
    request_id: payload.request_id,
    actor_telegram_id: actorUserId,
    created_at: new Date().toISOString(),
  };

  movements.unshift(newMovement);
  saveStoredMovements(movements);

  // Update product balance
  targetProduct.balance = Math.round(newBalance * 1000) / 1000;
  targetProduct.low_stock = targetProduct.is_active && targetProduct.balance <= targetProduct.min_stock;
  products[productIndex] = targetProduct;
  saveStoredProducts(products);

  return {
    status: 'ok',
    duplicate: false,
    movement: newMovement,
  };
}

export function createNewProduct(
  sku: string,
  name: string,
  unit: string,
  minStock: number,
  userRole: UserRole
): Product {
  if (!['admin', 'manager'].includes(userRole)) {
    throw new Error('Your role is not permitted to perform this action.');
  }

  const cleanSku = sku.trim().toUpperCase();
  const cleanName = name.trim();
  const cleanUnit = unit.trim();

  if (!cleanSku || !cleanName || !cleanUnit) {
    const err = new Error('SKU, name, and unit cannot be blank.');
    (err as any).status = 422;
    throw err;
  }

  const products = getStoredProducts();
  if (products.some(p => p.sku.toUpperCase() === cleanSku)) {
    const err = new Error('A product with this SKU already exists.');
    (err as any).status = 409;
    throw err;
  }

  const newProduct: Product = {
    product_id: crypto.randomUUID ? crypto.randomUUID() : `prod-${Date.now()}`,
    sku: cleanSku,
    name: cleanName,
    unit: cleanUnit,
    min_stock: minStock >= 0 ? minStock : 0,
    is_active: true,
    balance: 0,
    low_stock: 0 <= minStock,
    created_at: new Date().toISOString(),
  };

  products.push(newProduct);
  saveStoredProducts(products);
  return newProduct;
}

export function updateProductDetails(
  productId: string,
  updates: {
    sku?: string;
    name?: string;
    unit?: string;
    min_stock?: number;
    is_active?: boolean;
  },
  userRole: UserRole
): Product {
  if (!['admin', 'manager'].includes(userRole)) {
    throw new Error('Your role is not permitted to perform this action.');
  }

  const products = getStoredProducts();
  const index = products.findIndex(p => p.product_id === productId);
  if (index === -1) {
    const err = new Error('Product not found.');
    (err as any).status = 404;
    throw err;
  }

  const target = { ...products[index] };

  if (updates.sku !== undefined) {
    const cleanSku = updates.sku.trim().toUpperCase();
    if (!cleanSku) {
      const err = new Error('SKU cannot be blank.');
      (err as any).status = 422;
      throw err;
    }
    const duplicate = products.find(p => p.product_id !== productId && p.sku.toUpperCase() === cleanSku);
    if (duplicate) {
      const err = new Error('A product with this SKU already exists.');
      (err as any).status = 409;
      throw err;
    }
    target.sku = cleanSku;
  }

  if (updates.name !== undefined) {
    const cleanName = updates.name.trim();
    if (!cleanName) {
      const err = new Error('Name cannot be blank.');
      (err as any).status = 422;
      throw err;
    }
    target.name = cleanName;
  }

  if (updates.unit !== undefined) {
    const cleanUnit = updates.unit.trim();
    if (!cleanUnit) {
      const err = new Error('Unit cannot be blank.');
      (err as any).status = 422;
      throw err;
    }
    target.unit = cleanUnit;
  }

  if (updates.min_stock !== undefined) {
    if (isNaN(updates.min_stock) || updates.min_stock < 0) {
      const err = new Error('Minimum stock must be non-negative.');
      (err as any).status = 422;
      throw err;
    }
    target.min_stock = updates.min_stock;
  }

  if (updates.is_active !== undefined) {
    target.is_active = updates.is_active;
  }

  target.low_stock = target.is_active && target.balance <= target.min_stock;
  products[index] = target;
  saveStoredProducts(products);

  return target;
}
