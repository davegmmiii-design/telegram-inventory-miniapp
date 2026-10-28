import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Package,
  ClipboardList,
  History,
  Shield,
  Plus,
  Minus,
  Search,
  Check,
  X,
  Truck,
  FileCheck,
  User,
  Trash2,
  Edit,
  UserPlus,
  RefreshCw,
  Send,
  ArrowDownLeft,
  ArrowUpRight,
  Coffee,
  Warehouse,
  Clock,
  Filter,
  Users,
  Database,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Copy,
} from 'lucide-react';
import {
  Product,
  ApprovedUser,
  RequisitionRequest,
  StockMovement,
  UserRole,
  TelegramUser,
} from './types';
import {
  getStoredProducts,
  getStoredUsers,
  getStoredRequisitions,
  getStoredMovements,
  createRequisitionRequest,
  approveRequisitionByAdmin,
  rejectRequisitionByAdmin,
  dispatchRequisitionByWarehouse,
  confirmDeliveryAndFileReport,
  warehouseAdjustStock,
  cafeRecordUsage,
  createNewProduct,
  deleteProduct,
  toggleProductActive,
  updateProductDetails,
  addApprovedUser,
  deleteApprovedUser,
  toggleUserActive,
  syncFromSupabase,
  seedStarterCatalogToCloud,
  clearLocalStorageAndReset,
  saveStoredUsers,
} from './storage';
import {
  getSupabaseCredentials,
  isSupabaseConfigured,
  saveManualSupabaseCredentials,
  testSupabaseConnection,
} from './supabase';
import { supabaseService } from './supabaseService';
import { initTelegramApp, triggerHaptic, isInsideTelegram } from './telegram';

type NavTab = 'stock' | 'orders' | 'history' | 'manage';

export function App() {
  // Navigation
  const [activeTab, setActiveTab] = useState<NavTab>('stock');
  const [adminSection, setAdminSection] = useState<'products' | 'staff' | 'database'>('products');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogFilter, setCatalogFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [orderFilter, setOrderFilter] = useState<'all' | 'pending' | 'active' | 'done'>('all');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'whse_purchase' | 'whse_dispatch' | 'cafe_usage' | 'delivery'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Core Data
  const [products, setProducts] = useState<Product[]>([]);
  const [requisitions, setRequisitions] = useState<RequisitionRequest[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [users, setUsers] = useState<ApprovedUser[]>([]);
  const [currentUser, setCurrentUser] = useState<ApprovedUser | null>(null);

  // Cloud & Telegram Mini App State
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [supabaseConfig, setSupabaseConfig] = useState(getSupabaseCredentials());
  const [showSupabaseModal, setShowSupabaseModal] = useState(false);
  const [sbInputUrl, setSbInputUrl] = useState('');
  const [sbInputKey, setSbInputKey] = useState('');
  const [sbTestResult, setSbTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [isTestingSb, setIsTestingSb] = useState(false);

  // Telegram User Auth State
  const [unapprovedTgUser, setUnapprovedTgUser] = useState<TelegramUser | null>(null);
  const [detectedTgUser, setDetectedTgUser] = useState<TelegramUser | null>(null);
  const [bypassTelegramBlock, setBypassTelegramBlock] = useState(false);

  // Role Switcher Modal
  const [showRoleModal, setShowRoleModal] = useState(false);

  // 1. Order Restock Modal (NO URGENCY dropdown as requested)
  const [orderModalProduct, setOrderModalProduct] = useState<Product | null>(null);
  const [orderQty, setOrderQty] = useState('');
  const [orderReason, setOrderReason] = useState('');

  // 2. Cafe Usage Modal (Deduct Cafe Stock when consumed)
  const [cafeUseProduct, setCafeUseProduct] = useState<Product | null>(null);
  const [cafeUseQty, setCafeUseQty] = useState('');
  const [cafeUseReason, setCafeUseReason] = useState('');

  // 3. Warehouse Purchase / Deduct Single Modal (with switcher inside)
  const [whseAdjustProduct, setWhseAdjustProduct] = useState<Product | null>(null);
  const [whseAdjustType, setWhseAdjustType] = useState<'add_purchase' | 'deduct_adjustment'>('add_purchase');
  const [whseAdjustQty, setWhseAdjustQty] = useState('');
  const [whseAdjustReason, setWhseAdjustReason] = useState('');

  // 4. Admin Approval Modal
  const [actionReq, setActionReq] = useState<RequisitionRequest | null>(null);
  const [adminApprovedQty, setAdminApprovedQty] = useState('');
  const [adminNote, setAdminNote] = useState('');

  // 5. Warehouse Dispatch Modal (Deducts Warehouse Stock)
  const [dispatchReq, setDispatchReq] = useState<RequisitionRequest | null>(null);
  const [trackingCode, setTrackingCode] = useState('');
  const [dispatchNote, setDispatchNote] = useState('');

  // 6. Cafe Delivery Confirm Modal (Adds Cafe Stock)
  const [deliveryReq, setDeliveryReq] = useState<RequisitionRequest | null>(null);
  const [receivedQty, setReceivedQty] = useState('');
  const [deliveryCondition, setDeliveryCondition] = useState<'good' | 'damaged' | 'partial'>('good');
  const [deliveryNotes, setDeliveryNotes] = useState('');

  // 7. Order Details Modal
  const [detailsReq, setDetailsReq] = useState<RequisitionRequest | null>(null);

  // 8. Admin Add Product Modal
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [newSku, setNewSku] = useState('');
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('bag');
  const [newMinStock, setNewMinStock] = useState('10');
  const [newWhseStock, setNewWhseStock] = useState('100');
  const [newCategory, setNewCategory] = useState('');

  // 9. Admin Add User Modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newChatId, setNewChatId] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('cafe_manager');
  const [newBranch, setNewBranch] = useState('Main St. Cafe');

  // 10. Admin Edit Product Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const loadData = useCallback(() => {
    const p = getStoredProducts();
    const r = getStoredRequisitions();
    const m = getStoredMovements();
    const u = getStoredUsers();

    setProducts(p);
    setRequisitions(r);
    setMovements(m);
    setUsers(u);
    setSupabaseConfig(getSupabaseCredentials());

    if (!currentUser && u.length > 0) {
      // Telegram identity must match an active roster entry. Never grant a
      // default role when a Telegram account is unknown or inactive.
      const tg = (window as any).Telegram?.WebApp;
      let tgUser: TelegramUser | undefined;
      if (tg) {
        try {
          tg.ready();
          tg.expand();
          tgUser = tg.initDataUnsafe?.user;
        } catch {
          tgUser = undefined;
        }
      }

      if (tgUser?.id) {
        setDetectedTgUser(tgUser);
        const matched = u.find(
          x => String(x.telegram_user_id) === String(tgUser!.id) && x.is_active
        );
        if (matched) {
          setCurrentUser(matched);
          setUnapprovedTgUser(null);
        } else {
          setCurrentUser(null);
          setUnapprovedTgUser(tgUser);
        }
        return;
      }

      // Persona selection is permitted only during local development.
      if (import.meta.env.DEV) {
        const previewUser = u.find(x => x.role === 'admin') || u[0];
        setCurrentUser(previewUser);
      } else {
        setCurrentUser(null);
        setUnapprovedTgUser(null);
      }
    }
  }, [currentUser]);

  // Cloud sync handler
  const handleCloudSync = useCallback(async (quiet: boolean = false) => {
    if (!isSupabaseConfigured()) {
      if (!quiet) showToast('Supabase is not configured yet.', 'info');
      return;
    }
    setIsSyncingCloud(true);
    try {
      const res = await syncFromSupabase();
      if (res.synced) {
        if (res.products) setProducts(res.products);
        if (res.users) setUsers(res.users);
        if (res.requisitions) setRequisitions(res.requisitions);
        if (res.movements) setMovements(res.movements);
        if (!quiet) showToast('Synced latest data with Supabase!', 'success');
      } else if (res.error && !quiet) {
        showToast(`Sync notice: ${res.error}`, 'error');
      }
    } catch (err: any) {
      if (!quiet) showToast(`Sync failed: ${err.message}`, 'error');
    } finally {
      setIsSyncingCloud(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    initTelegramApp();
    // Attempt automatic initial cloud sync in background
    handleCloudSync(true);

    // Live Realtime Subscription across all connected devices
    const unsubscribe = supabaseService.subscribeToAll(() => {
      syncFromSupabase().then(res => {
        if (res.synced) {
          if (res.products) setProducts(res.products);
          if (res.users) setUsers(res.users);
          if (res.requisitions) setRequisitions(res.requisitions);
          if (res.movements) setMovements(res.movements);
        }
      });
    });

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [loadData, handleCloudSync]);

  // Re-resolve the signed-in Telegram identity whenever the approved roster changes.
  // This applies role changes and deactivations without requiring a new app session.
  useEffect(() => {
    if (!detectedTgUser?.id) return;
    const matched = users.find(
      x => String(x.telegram_user_id) === String(detectedTgUser.id) && x.is_active
    );
    if (matched) {
      setCurrentUser(matched);
      setUnapprovedTgUser(null);
    } else {
      setCurrentUser(null);
      setUnapprovedTgUser(detectedTgUser);
    }
  }, [users, detectedTgUser]);

  // Guard Admin tab: auto-redirect non-admin users away from 'manage'
  useEffect(() => {
    if (activeTab === 'manage' && currentUser && currentUser.role !== 'admin') {
      setActiveTab('stock');
    }
  }, [activeTab, currentUser]);

  const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const formatNumber = (num: number | undefined | null) => {
    if (num === undefined || num === null) return '0';
    return Number(num).toLocaleString(undefined, { maximumFractionDigits: 3 });
  };

  // Counts
  const lowStockCount = useMemo(() => products.filter(p => p.is_active && p.low_stock).length, [products]);
  const pendingAdminCount = useMemo(() => requisitions.filter(r => r.status === 'pending_admin').length, [requisitions]);
  const warehouseQueueCount = useMemo(() => requisitions.filter(r => r.status === 'approved_warehouse').length, [requisitions]);
  const inTransitCount = useMemo(() => requisitions.filter(r => r.status === 'dispatched').length, [requisitions]);

  // Filtered Products for Stock Page
  const filteredProducts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return products;
    return products.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  }, [products, searchQuery]);

  // Filtered Catalog Products for Admin Catalog view
  const filteredCatalogProducts = useMemo(() => {
    let list = products;
    if (catalogFilter === 'active') {
      list = list.filter(p => p.is_active);
    } else if (catalogFilter === 'inactive') {
      list = list.filter(p => !p.is_active);
    }
    const q = catalogSearch.toLowerCase().trim();
    if (!q) return list;
    return list.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.category && p.category.toLowerCase().includes(q))
    );
  }, [products, catalogSearch, catalogFilter]);

  // Filtered Orders
  const filteredOrders = useMemo(() => {
    if (orderFilter === 'pending') {
      return requisitions.filter(r => r.status === 'pending_admin');
    }
    if (orderFilter === 'active') {
      return requisitions.filter(r => r.status === 'approved_warehouse' || r.status === 'dispatched');
    }
    if (orderFilter === 'done') {
      return requisitions.filter(r => r.status === 'delivered_completed' || r.status === 'rejected');
    }
    return requisitions;
  }, [requisitions, orderFilter]);

  // Filtered History (Warehouse manager has NO access to cafe movements)
  const filteredMovements = useMemo(() => {
    let list = movements;
    if (currentUser?.role === 'warehouse_manager') {
      list = list.filter(m => m.target_location === 'warehouse');
    }
    if (historyFilter === 'cafe_usage') {
      return list.filter(m => m.target_location === 'cafe' && m.movement_type === 'stock_out');
    }
    if (historyFilter === 'delivery') {
      return list.filter(m => m.movement_type === 'stock_in');
    }
    if (historyFilter === 'whse_dispatch') {
      return list.filter(m => m.movement_type === 'warehouse_dispatch');
    }
    if (historyFilter === 'whse_purchase') {
      return list.filter(m => m.movement_type === 'warehouse_purchase');
    }
    return list;
  }, [movements, historyFilter, currentUser]);

  // Submit Restock Request (Step 1 - No Urgency dropdown)
  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderModalProduct || !currentUser) return;
    const qty = Number(orderQty);
    if (!qty || qty <= 0) {
      showToast('Enter a valid quantity', 'error');
      triggerHaptic('error');
      return;
    }

    try {
      const newReq = createRequisitionRequest(
        orderModalProduct.product_id,
        qty,
        orderReason,
        currentUser
      );
      loadData();
      setOrderModalProduct(null);
      setOrderQty('');
      setOrderReason('');
      triggerHaptic('success');
      showToast(`Request sent to Admin for ${newReq.product_name}!`, 'success');
      setActiveTab('orders');
      setOrderFilter('pending');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Cafe Manager / Staff: Deduct Cafe Stock when used
  const handleCafeDeductUsage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cafeUseProduct || !currentUser) return;
    const qty = Number(cafeUseQty);
    if (!qty || qty <= 0) {
      triggerHaptic('error');
      showToast('Enter a valid quantity greater than 0', 'error');
      return;
    }

    try {
      const { product } = cafeRecordUsage(
        cafeUseProduct.product_id,
        qty,
        cafeUseReason,
        currentUser
      );
      loadData();
      setCafeUseProduct(null);
      setCafeUseQty('');
      setCafeUseReason('');
      triggerHaptic('medium');
      showToast(`-${formatNumber(qty)} ${product.unit} deducted from Cafe Balance.`, 'success');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Warehouse Manager: Combined Purchase / Deduction Modal Handler
  const handleWarehouseAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!whseAdjustProduct || !currentUser) return;
    const qty = Number(whseAdjustQty);
    if (!qty || qty <= 0) {
      triggerHaptic('error');
      showToast('Enter a valid quantity greater than 0', 'error');
      return;
    }

    const delta = whseAdjustType === 'add_purchase' ? qty : -qty;

    try {
      const { product } = warehouseAdjustStock(
        whseAdjustProduct.product_id,
        delta,
        whseAdjustReason,
        currentUser
      );
      loadData();
      setWhseAdjustProduct(null);
      setWhseAdjustQty('');
      setWhseAdjustReason('');
      triggerHaptic('medium');
      const actionText = delta > 0 ? `+${formatNumber(delta)} ${product.unit} (New Purchase)` : `-${formatNumber(qty)} ${product.unit} (Deduction)`;
      showToast(`Warehouse stock updated! ${product.name}: ${actionText}. Current: ${formatNumber(product.warehouse_stock)} ${product.unit}`, 'success');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Admin Approve (Step 2)
  const handleAdminApprove = () => {
    if (!actionReq || !currentUser) return;
    const approvedQty = Number(adminApprovedQty) || actionReq.requested_quantity;
    try {
      approveRequisitionByAdmin(actionReq.id, approvedQty, adminNote, currentUser);
      loadData();
      setActionReq(null);
      setAdminNote('');
      triggerHaptic('success');
      showToast(`Approved! Sent to Warehouse Manager.`, 'success');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Admin Reject
  const handleAdminReject = () => {
    if (!actionReq || !currentUser) return;
    try {
      rejectRequisitionByAdmin(actionReq.id, adminNote || 'Declined by Admin', currentUser);
      loadData();
      setActionReq(null);
      setAdminNote('');
      triggerHaptic('warning');
      showToast('Request rejected.', 'info');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Warehouse Dispatch (Step 3) - Automatically DEDUCTS Warehouse Stock!
  const handleWarehouseDispatch = () => {
    if (!dispatchReq || !currentUser) return;
    try {
      const { requisition, movement } = dispatchRequisitionByWarehouse(
        dispatchReq.id,
        trackingCode,
        dispatchNote,
        currentUser
      );
      loadData();
      setDispatchReq(null);
      setTrackingCode('');
      setDispatchNote('');
      triggerHaptic('heavy');
      showToast(
        `Dispatched! ${Math.abs(movement.quantity_delta)} ${requisition.unit} deducted from Warehouse. Admin notified.`,
        'success'
      );
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  // Cafe Confirm Delivery (Step 4) - Automatically INCREMENTS Cafe Stock!
  const handleConfirmDelivery = () => {
    if (!deliveryReq || !currentUser) return;
    const qty = Number(receivedQty) || (deliveryReq.approved_quantity || deliveryReq.requested_quantity);
    try {
      const { requisition } = confirmDeliveryAndFileReport(
        deliveryReq.id,
        qty,
        deliveryCondition,
        deliveryNotes,
        currentUser
      );
      loadData();
      setDeliveryReq(null);
      setDeliveryNotes('');
      triggerHaptic('success');
      showToast(`Delivered! +${formatNumber(qty)} ${requisition.unit} added to cafe balance.`, 'success');
    } catch (err: any) {
      triggerHaptic('error');
      showToast(err.message, 'error');
    }
  };

  const isWarehouseUser = currentUser?.role === 'warehouse_manager';
  const isAdminUser = currentUser?.role === 'admin';
  const isCafeUser = currentUser?.role === 'cafe_manager' || currentUser?.role === 'cafe_staff';

  // Do not render any inventory UI until Telegram identity is approved.
  if (!currentUser && !import.meta.env.DEV) {
    return (
      <div className="app-shell" style={{ display: 'grid', placeItems: 'center', padding: 24 }}>
        <section className="product-card" style={{ maxWidth: 440, padding: 24, textAlign: 'center' }}>
          <AlertCircle size={32} color="#b54708" />
          <h2 style={{ margin: '12px 0 8px', color: '#7a271a' }}>Account not authorized</h2>
          <p style={{ color: '#4e5d52', lineHeight: 1.5 }}>
            {isInsideTelegram()
              ? 'This Telegram account is not on the active staff roster. Ask an administrator to add your Telegram user ID, then reopen the app.'
              : 'Open this inventory app from its Telegram bot to sign in with your approved staff account.'}
          </p>
          {detectedTgUser?.id && (
            <p style={{ fontWeight: 700, color: '#145c45' }}>Telegram user ID: {detectedTgUser.id}</p>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Header */}
      <header className="app-header">
        <div className="brand-section">
          <div className="brand-avatar">Z</div>
          <div className="brand-text">
            <div className="brand-name">ZingStock</div>
            <div className="brand-sub">{currentUser?.location || 'Main Branch'}</div>
          </div>
        </div>

        {/* Browser-only persona selector for local preview; Telegram role comes from the roster. */}
        {import.meta.env.DEV && !isInsideTelegram() && <button
          className="role-pill-btn"
          onClick={() => {
            triggerHaptic('select');
            setShowRoleModal(true);
          }}
          title="Change active role persona"
        >
          <User size={12} />
          <span>{currentUser ? currentUser.display_name.split(' ')[0] : 'Role'}</span>
          <span style={{ opacity: 0.8, fontSize: 9 }}>({currentUser?.role.split('_')[0]})</span>
        </button>}
      </header>

      {/* Main Content */}
      <main className="main-content">
        {/* Toast Alert */}
        {toast && (
          <div className={`toast-bar ${toast.type}`}>
            <span>{toast.message}</span>
            <button
              onClick={() => setToast(null)}
              style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Telegram User Pending Approval Screen */}
        {unapprovedTgUser && !bypassTelegramBlock ? (
          <div className="product-card" style={{ border: '1.5px solid #fec84b', background: '#fffcf5', margin: '20px 0', padding: 16 }}>
            <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
              <AlertCircle size={26} color="#b54708" style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 800, fontSize: 15, color: '#7a271a' }}>Telegram Account Not Authorized</div>
                <div style={{ fontSize: 12, color: '#4e5d52', marginTop: 6, lineHeight: 1.5 }}>
                  Your Telegram account is not yet on the approved staff roster. To access your cafe or warehouse inventory, share your Telegram User ID with your store Administrator:
                </div>

                <div style={{ background: '#f4fbf7', border: '1px solid #d0ebe0', borderRadius: 10, padding: '12px 14px', marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontSize: 10, color: '#718279', letterSpacing: '0.04em', fontWeight: 600 }}>YOUR TELEGRAM CHAT ID:</div>
                    <div style={{ fontWeight: 800, fontSize: 18, color: '#145c45', letterSpacing: '0.02em', marginTop: 2 }}>{unapprovedTgUser.id}</div>
                    <div style={{ fontSize: 11, color: '#8ca095', marginTop: 2 }}>@{unapprovedTgUser.username || unapprovedTgUser.first_name}</div>
                  </div>
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ fontSize: 12, padding: '6px 12px' }}
                    onClick={() => {
                      triggerHaptic('select');
                      navigator.clipboard.writeText(String(unapprovedTgUser.id));
                      showToast('Copied Telegram User ID to clipboard!', 'success');
                    }}
                  >
                    <Copy size={13} /> Copy ID
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 10, marginTop: 14 }}>
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ fontSize: 12, padding: '8px 14px' }}
                    onClick={() => {
                      triggerHaptic('select');
                      handleCloudSync(false);
                    }}
                    disabled={isSyncingCloud}
                  >
                    <RefreshCw size={13} className={isSyncingCloud ? 'spin' : ''} /> Check Status
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ fontSize: 12, padding: '8px 14px' }}
                    onClick={() => {
                      triggerHaptic('select');
                      setBypassTelegramBlock(true);
                    }}
                  >
                    Preview in Demo Mode
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Role Helper Banner */}
            <div className="role-banner">
              <div>
                <div className="role-banner-title">{currentUser?.display_name}</div>
                <div className="role-banner-desc">
                  {currentUser?.role === 'cafe_manager' && 'Cafe Manager: View balances, request orders, record usage.'}
                  {currentUser?.role === 'admin' && 'Super Admin: Manage products & staff, approve orders.'}
                  {currentUser?.role === 'warehouse_manager' && 'Warehouse: Restock purchases, dispatch & deduct.'}
                  {currentUser?.role === 'cafe_staff' && 'Cafe Staff: Use stock, receive deliveries in hand.'}
                </div>
              </div>
              <span className={`role-badge ${currentUser?.role}`}>
                {currentUser?.role.replace('_', ' ')}
              </span>
            </div>

        {/* ==================== TAB 1: STOCK BALANCES ==================== */}
        {activeTab === 'stock' && (
          <div>
            {/* Search Input */}
            <div className="search-box">
              <Search size={15} className="search-icon" />
              <input
                className="search-input"
                placeholder="Search products or SKU…"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
            </div>

            {/* Product Cards: Side-by-side Cafe Balance, Warehouse Stock, and Order button (No min stock) */}
            {filteredProducts.map(p => {
              const isLow = p.is_active && p.low_stock;
              return (
                <div key={p.product_id} className={`product-card ${isLow ? 'low-stock' : ''}`}>
                  <div className="product-header">
                    <div>
                      <h3 className="product-title">{p.name}</h3>
                      <div className="product-sku">SKU: {p.sku} · {p.category || 'General'}</div>
                    </div>
                    {isLow && (
                      <span className="status-tag pending" style={{ fontSize: 9.5 }}>Low Stock</span>
                    )}
                  </div>

                  {/* Side-by-Side: Cafe Balance, Warehouse Stock, + Order & - Stock in one single row to save space */}
                  <div className="stock-balance-row">
                    {/* 1. Cafe Balance */}
                    <div className="stock-balance-col">
                      <span className="stock-balance-label">☕ Cafe</span>
                      <div className="stock-balance-val">
                        {formatNumber(p.balance)} <span className="stock-balance-unit">{p.unit}</span>
                      </div>
                    </div>

                    {/* 2. Warehouse Balance */}
                    <div className="stock-balance-col whse">
                      <span className="stock-balance-label">🏬 Whse</span>
                      <div className="stock-balance-val">
                        {formatNumber(p.warehouse_stock ?? 0)} <span className="stock-balance-unit">{p.unit}</span>
                      </div>
                    </div>

                    {/* 3 & 4. Action Buttons side by side: Order & - Stock */}
                    <div className="stock-actions-group">
                      {currentUser?.role !== 'warehouse_manager' ? (
                        <>
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ padding: '5px 8px', fontSize: 11, minHeight: 28, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                            onClick={() => {
                              setOrderModalProduct(p);
                              setOrderQty(String(Math.max(1, p.min_stock * 2 - p.balance)));
                            }}
                          >
                            <Plus size={11} strokeWidth={2.5} /> Order
                          </button>

                          <button
                            className="btn btn-outline btn-sm"
                            style={{ padding: '5px 8px', fontSize: 11, minHeight: 28, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                            title="Deduct cafe stock consumed"
                            onClick={() => {
                              setCafeUseProduct(p);
                              setCafeUseQty('1');
                              setCafeUseReason('Daily bar usage');
                            }}
                          >
                            <Minus size={11} strokeWidth={2.5} /> Stock
                          </button>
                        </>
                      ) : (
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '5px 9px', fontSize: 11, minHeight: 28 }}
                          title="Add new supplier purchase or adjust warehouse damage"
                          onClick={() => {
                            setWhseAdjustProduct(p);
                            setWhseAdjustType('add_purchase');
                            setWhseAdjustQty('50');
                            setWhseAdjustReason('Supplier purchase inward delivery');
                          }}
                        >
                          <Warehouse size={12} /> Stock Adjust
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ==================== TAB 2: ORDERS / REQUISITIONS ==================== */}
        {activeTab === 'orders' && (
          <div>
            {/* Filter Pills */}
            <div className="tab-pills">
              <button
                className={`tab-pill ${orderFilter === 'all' ? 'active' : ''}`}
                onClick={() => setOrderFilter('all')}
              >
                All ({requisitions.length})
              </button>
              <button
                className={`tab-pill ${orderFilter === 'pending' ? 'active' : ''}`}
                onClick={() => setOrderFilter('pending')}
              >
                1. Admin ({pendingAdminCount})
              </button>
              <button
                className={`tab-pill ${orderFilter === 'active' ? 'active' : ''}`}
                onClick={() => setOrderFilter('active')}
              >
                2. Whse ({warehouseQueueCount + inTransitCount})
              </button>
              <button
                className={`tab-pill ${orderFilter === 'done' ? 'active' : ''}`}
                onClick={() => setOrderFilter('done')}
              >
                3. Done
              </button>
            </div>

            {filteredOrders.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 14px', color: '#718279' }}>
                <ClipboardList size={34} color="#ccd4cf" style={{ margin: '0 auto 8px' }} />
                <div style={{ fontWeight: 750, color: '#374740' }}>No Orders in this view</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>Go to Stock to submit a new restock order.</div>
              </div>
            ) : (
              filteredOrders.map(req => {
                const isPendingAdmin = req.status === 'pending_admin';
                const isWarehouse = req.status === 'approved_warehouse';
                const isDispatched = req.status === 'dispatched';
                const isDelivered = req.status === 'delivered_completed';

                return (
                  <div key={req.id} className="order-card">
                    <div className="order-header">
                      <div>
                        <span className="order-id">{req.id}</span>
                        <div className="order-product">{req.product_name}</div>
                      </div>

                      {/* Status Badges */}
                      <div>
                        {isPendingAdmin && <span className="status-tag pending">1. Needs Admin</span>}
                        {isWarehouse && <span className="status-tag approved">2. Warehouse Queue</span>}
                        {isDispatched && <span className="status-tag dispatched">3. Dispatched</span>}
                        {isDelivered && <span className="status-tag delivered">✓ Delivered</span>}
                        {req.status === 'rejected' && <span className="status-tag rejected">Declined</span>}
                      </div>
                    </div>

                    <div style={{ fontSize: 12, color: '#4d5d55' }}>
                      Requested: <strong>{formatNumber(req.requested_quantity)} {req.unit}</strong> by {req.created_by_name}
                      {req.reason && <div style={{ color: '#718279', fontStyle: 'italic', marginTop: 2 }}>"{req.reason}"</div>}
                    </div>

                    {/* Step Timeline Notes */}
                    <div style={{ background: '#f8faf9', borderRadius: 8, padding: '7px 9px', fontSize: 11, display: 'grid', gap: 3 }}>
                      {req.admin_approved_by && (
                        <div style={{ color: '#026aa2' }}>
                          ✓ <strong>Admin Approved:</strong> {formatNumber(req.approved_quantity)} {req.unit}
                        </div>
                      )}
                      {req.dispatched_by && (
                        <div style={{ color: '#6941c6' }}>
                          ✓ <strong>Warehouse Dispatched:</strong> Deducted from warehouse · Ref: {req.dispatch_tracking_ref}
                        </div>
                      )}
                      {req.received_by && (
                        <div style={{ color: '#087443' }}>
                          ✓ <strong>Delivered & Signed:</strong> +{formatNumber(req.received_quantity || req.approved_quantity || req.requested_quantity)} {req.unit} added to cafe ({req.delivery_condition})
                        </div>
                      )}
                    </div>

                    {/* Action Buttons based on Role & Stage (Details button removed per request) */}
                    {((isPendingAdmin && currentUser?.role === 'admin') ||
                      (isWarehouse && (currentUser?.role === 'warehouse_manager' || currentUser?.role === 'admin')) ||
                      isDispatched) && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        {/* Step 2: Admin Approve Action */}
                        {isPendingAdmin && currentUser?.role === 'admin' && (
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1 }}
                            onClick={() => {
                              setActionReq(req);
                              setAdminApprovedQty(String(req.requested_quantity));
                            }}
                          >
                            <Check size={13} /> Approve / Reject
                          </button>
                        )}

                        {/* Step 3: Warehouse Dispatch Action - Automatically DEDUCTS Warehouse Stock */}
                        {isWarehouse && (currentUser?.role === 'warehouse_manager' || currentUser?.role === 'admin') && (
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1, background: '#6941c6' }}
                            onClick={() => {
                              setDispatchReq(req);
                              setTrackingCode(`TRK-${Math.floor(1000 + Math.random() * 9000)}`);
                            }}
                          >
                            <Truck size={13} /> Dispatch to Cafe (Deduct Whse)
                          </button>
                        )}

                        {/* Step 4: Cafe Confirm Delivery Report Action - Automatically INCREMENTS Cafe Stock */}
                        {isDispatched && (
                          <button
                            className="btn btn-primary btn-sm"
                            style={{ flex: 1, background: '#087443' }}
                            onClick={() => {
                              setDeliveryReq(req);
                              setReceivedQty(String(req.approved_quantity || req.requested_quantity));
                            }}
                          >
                            <FileCheck size={13} /> Receive & File Delivery Report
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ==================== TAB 3: HISTORY AUDIT TRAIL ==================== */}
        {activeTab === 'history' && (
          <div>
            {/* Filter Chips - Wraps gracefully so Purchases button is never cut off */}
            <div className="filter-chips">
              {currentUser?.role === 'warehouse_manager' ? (
                <>
                  <button
                    className={`filter-chip ${historyFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('all')}
                  >
                    All Whse ({filteredMovements.length})
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'whse_purchase' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('whse_purchase')}
                  >
                    🏬 Purchases
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'whse_dispatch' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('whse_dispatch')}
                  >
                    🚚 Dispatches
                  </button>
                </>
              ) : (
                <>
                  <button
                    className={`filter-chip ${historyFilter === 'all' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('all')}
                  >
                    All ({movements.length})
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'whse_purchase' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('whse_purchase')}
                  >
                    🏬 Purchases
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'whse_dispatch' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('whse_dispatch')}
                  >
                    🚚 Dispatches
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'cafe_usage' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('cafe_usage')}
                  >
                    ☕ Cafe Usage
                  </button>
                  <button
                    className={`filter-chip ${historyFilter === 'delivery' ? 'active' : ''}`}
                    onClick={() => setHistoryFilter('delivery')}
                  >
                    📦 Received
                  </button>
                </>
              )}
            </div>

            {filteredMovements.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 14px', color: '#718279' }}>
                <History size={34} color="#ccd4cf" style={{ margin: '0 auto 8px' }} />
                <div style={{ fontWeight: 750, color: '#374740' }}>No History Entries</div>
                <div style={{ fontSize: 12, marginTop: 4 }}>Inventory movements and delivery reports will appear here.</div>
              </div>
            ) : (
              filteredMovements.map(m => {
                const isPositive = m.quantity_delta > 0;
                let badgeText = 'Movement';
                let badgeClass = 'delivered';

                if (m.movement_type === 'warehouse_purchase') {
                  badgeText = 'Warehouse Purchase (+)';
                  badgeClass = 'delivered';
                } else if (m.movement_type === 'warehouse_dispatch') {
                  badgeText = 'Warehouse Dispatch (-)';
                  badgeClass = 'dispatched';
                } else if (m.movement_type === 'stock_in') {
                  badgeText = 'Cafe Delivery Received (+)';
                  badgeClass = 'delivered';
                } else if (m.movement_type === 'stock_out') {
                  badgeText = 'Cafe Usage (-)';
                  badgeClass = 'pending';
                } else if (m.movement_type === 'warehouse_adjustment') {
                  badgeText = 'Warehouse Deduction (-)';
                  badgeClass = 'rejected';
                }

                return (
                  <div key={m.id} className="history-card">
                    <div className="history-card-top">
                      <div>
                        <span className="history-product">{m.product_name}</span>
                        <div style={{ fontSize: 11, color: '#718279' }}>
                          SKU: {m.sku} · Location: <strong>{m.target_location === 'warehouse' ? 'Central Warehouse' : 'Cafe Branch'}</strong>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div className={`history-delta ${isPositive ? 'positive' : 'negative'}`}>
                          {isPositive ? `+${formatNumber(m.quantity_delta)}` : `${formatNumber(m.quantity_delta)}`} {m.unit}
                        </div>
                        <span className={`status-tag ${badgeClass}`} style={{ fontSize: 9 }}>
                          {badgeText}
                        </span>
                      </div>
                    </div>

                    {m.note && <div className="history-note">{m.note}</div>}

                    <div className="history-meta" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 2 }}>
                      <span>{new Date(m.created_at).toLocaleString()}</span>
                      <span>Actor ID: {m.actor_telegram_id}</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* ==================== TAB 4: ADMIN HUB (PRODUCTS CATALOG & STAFF BY TELEGRAM CHAT ID) ==================== */}
        {activeTab === 'manage' && (
          currentUser?.role !== 'admin' ? (
            <div className="product-card" style={{ textAlign: 'center', padding: '36px 16px' }}>
              <Shield size={38} color="#d92d20" style={{ margin: '0 auto 10px' }} />
              <div style={{ fontWeight: 800, fontSize: 16, color: '#101828' }}>Access Restricted</div>
              <div style={{ fontSize: 12, color: '#667085', marginTop: 6, lineHeight: 1.5 }}>
                Only authorized Administrators have permission to view or manage catalog products and staff Telegram IDs.
              </div>
              <button
                className="btn btn-outline btn-sm"
                style={{ marginTop: 16 }}
                onClick={() => setActiveTab('stock')}
              >
                Return to Stock
              </button>
            </div>
          ) : (
            <div>

            {/* Admin Section Switcher: Product Catalog vs Staff Members */}
            <div className="admin-nav-toggle">
              <button
                type="button"
                className={`admin-nav-btn ${adminSection === 'products' ? 'active' : ''}`}
                onClick={() => setAdminSection('products')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Package size={15} />
                  <span>Product Catalog</span>
                </div>
                <span className="sub-count">{products.length} Products</span>
              </button>

              <button
                type="button"
                className={`admin-nav-btn ${adminSection === 'staff' ? 'active' : ''}`}
                onClick={() => setAdminSection('staff')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Users size={15} />
                  <span>Staff Members</span>
                </div>
                <span className="sub-count">{users.length} Authorized</span>
              </button>

              <button
                type="button"
                className={`admin-nav-btn ${adminSection === 'database' ? 'active' : ''}`}
                onClick={() => setAdminSection('database')}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Database size={15} />
                  <span>Cloud & Supabase</span>
                </div>
                <span className="sub-count">{isSupabaseConfigured() ? 'Connected' : 'Offline'}</span>
              </button>
            </div>

            {/* SECTION 1: PRODUCT CATALOG */}
            {adminSection === 'products' && (
              <div className="product-card" style={{ marginBottom: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 15 }}>Product Catalog</div>
                    <div style={{ fontSize: 11, color: '#718279' }}>
                      {products.length} products total ({products.filter(p => p.is_active).length} active)
                    </div>
                  </div>
                  <button
                    className="btn btn-primary btn-sm"
                    style={{ minHeight: 32, padding: '4px 11px', fontSize: 12 }}
                    onClick={() => {
                      triggerHaptic('select');
                      setShowAddProduct(true);
                    }}
                  >
                    <Plus size={13} /> Add Product
                  </button>
                </div>

                {/* Catalog Search & Active Filter */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6, marginBottom: 10 }}>
                  <div className="search-box" style={{ margin: 0 }}>
                    <Search className="search-icon" size={14} style={{ top: 10 }} />
                    <input
                      type="text"
                      className="search-input"
                      style={{ padding: '8px 10px 8px 32px', fontSize: 12 }}
                      placeholder="Search catalog by name or SKU..."
                      value={catalogSearch}
                      onChange={e => setCatalogSearch(e.target.value)}
                    />
                  </div>
                  <select
                    value={catalogFilter}
                    onChange={e => setCatalogFilter(e.target.value as any)}
                    style={{ width: 'auto', fontSize: 11, padding: '7px 8px', borderRadius: 8 }}
                  >
                    <option value="all">All ({products.length})</option>
                    <option value="active">Active ({products.filter(p => p.is_active).length})</option>
                    <option value="inactive">Inactive ({products.filter(p => !p.is_active).length})</option>
                  </select>
                </div>

                <div style={{ fontSize: 11, color: '#718279', marginBottom: 8 }}>
                  Deactivate or delete discontinued products no longer purchased:
                </div>

                {filteredCatalogProducts.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '24px 10px', color: '#718279', fontSize: 12 }}>
                    No catalog products found.
                  </div>
                ) : (
                  filteredCatalogProducts.map(p => (
                    <div
                      key={p.product_id}
                      style={{
                        padding: '10px 0',
                        borderBottom: '1px solid #f0f3f1',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 750, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                          {p.name}
                          {!p.is_active && (
                            <span className="status-tag rejected" style={{ fontSize: 9 }}>Inactive</span>
                          )}
                        </div>
                        <div style={{ color: '#718279', fontSize: 11, marginTop: 2 }}>
                          SKU: <strong>{p.sku}</strong> · Cafe: {formatNumber(p.balance)} {p.unit} · Whse: {formatNumber(p.warehouse_stock)} {p.unit}
                        </div>
                        {p.category && (
                          <div style={{ fontSize: 10, color: '#8ca095', marginTop: 1 }}>Category: {p.category}</div>
                        )}
                      </div>

                      {currentUser?.role === 'admin' && (
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button
                            className="btn btn-outline btn-sm"
                            style={{ minHeight: 28, padding: '3px 7px', fontSize: 11 }}
                            title="Toggle Active/Inactive"
                            onClick={() => {
                              toggleProductActive(p.product_id, currentUser.role);
                              loadData();
                              showToast(`Product is now ${!p.is_active ? 'Active' : 'Inactive'}`, 'info');
                            }}
                          >
                            {p.is_active ? 'Active' : 'Off'}
                          </button>

                          <button
                            className="btn btn-outline btn-sm"
                            style={{ minHeight: 28, padding: '3px 7px', fontSize: 11 }}
                            title="Edit Product"
                            onClick={() => setEditingProduct(p)}
                          >
                            <Edit size={12} />
                          </button>

                          <button
                            className="btn btn-danger btn-sm"
                            style={{ minHeight: 28, padding: '3px 7px', fontSize: 11 }}
                            title="Delete Product"
                            onClick={() => {
                              if (window.confirm(`Permanently delete product "${p.name}" (${p.sku})? This cannot be undone.`)) {
                                deleteProduct(p.product_id, currentUser.role);
                                loadData();
                                showToast(`Product deleted from catalog.`, 'info');
                              }
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* SECTION 2: STAFF MEMBERS LIST */}
            {adminSection === 'staff' && (
              <div className="product-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 15 }}>Authorized Staff Members</div>
                    <div style={{ fontSize: 11, color: '#718279' }}>
                      {users.length} authorized team accounts
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ minHeight: 32, padding: '4px 11px', fontSize: 12 }}
                      onClick={() => {
                        triggerHaptic('select');
                        setShowAddUser(true);
                      }}
                    >
                      <UserPlus size={13} /> Add Staff
                    </button>
                    <button
                      className="btn btn-outline btn-sm"
                      style={{ minHeight: 32, padding: '4px 8px' }}
                      onClick={loadData}
                      title="Reload staff list"
                    >
                      <RefreshCw size={11} />
                    </button>
                  </div>
                </div>

                <div style={{ fontSize: 11, color: '#718279', marginBottom: 10, background: '#f6faf7', padding: '8px 10px', borderRadius: 8, border: '1px solid #e2ebe4' }}>
                  Staff permissions are linked to each user's unique <strong>Telegram Telegram User ID</strong>:
                </div>

                {users.map(u => (
                  <div
                    key={u.telegram_user_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 0',
                      borderBottom: '1px solid #f0f3f1',
                      fontSize: 12,
                      gap: 8,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 750, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{u.display_name}</span>
                        <span className={`role-badge ${u.role}`} style={{ fontSize: 8 }}>
                          {u.role.replace('_', ' ')}
                        </span>
                        {!u.is_active && (
                          <span className="status-tag rejected" style={{ fontSize: 8 }}>Off</span>
                        )}
                      </div>
                      <div style={{ color: '#718279', fontSize: 11, marginTop: 2 }}>
                        Telegram Telegram User ID: <strong style={{ color: '#145c45' }}>{u.telegram_user_id}</strong>
                      </div>
                      <div style={{ color: '#8ca095', fontSize: 10, marginTop: 1 }}>
                        Branch: {u.location} · @{u.username}
                      </div>
                    </div>

                    {currentUser?.role === 'admin' && (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          className="btn btn-outline btn-sm"
                          style={{ minHeight: 28, padding: '4px 6px', fontSize: 11 }}
                          title="Toggle active"
                          onClick={() => {
                            toggleUserActive(u.telegram_user_id);
                            loadData();
                          }}
                        >
                          {u.is_active ? 'Active' : 'Off'}
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          style={{ minHeight: 28, padding: '4px 6px', fontSize: 11 }}
                          title="Delete user"
                          onClick={() => {
                            if (String(u.telegram_user_id) === String(currentUser.telegram_user_id)) {
                              showToast('Cannot delete yourself', 'error');
                              return;
                            }
                            if (window.confirm(`Delete staff member ${u.display_name}?`)) {
                              deleteApprovedUser(u.telegram_user_id);
                              loadData();
                              showToast('Staff removed', 'info');
                            }
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* SECTION 3: SUPABASE & CLOUD DATABASE */}
            {adminSection === 'database' && (
              <div style={{ display: 'grid', gap: 12 }}>
                {/* 1. Connection Status Card */}
                <div className="product-card">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Database size={18} color="#145c45" />
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 15 }}>Supabase Cloud Connection</div>
                        <div style={{ fontSize: 11, color: '#718279' }}>PostgreSQL Real-Time Database Sync</div>
                      </div>
                    </div>

                    <span
                      className="status-tag"
                      style={{
                        background: isSupabaseConfigured() ? '#e8f5ef' : '#fffcf0',
                        color: isSupabaseConfigured() ? '#145c45' : '#b54708',
                        borderColor: isSupabaseConfigured() ? '#c2e3d4' : '#fedf89',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 10.5,
                      }}
                    >
                      {isSupabaseConfigured() ? (
                        <>
                          <CheckCircle2 size={12} />
                          {supabaseConfig.source === 'env' ? 'Connected (Render Env)' : 'Connected (Preview Key)'}
                        </>
                      ) : (
                        <>
                          <AlertCircle size={12} /> Local Offline Mode
                        </>
                      )}
                    </span>
                  </div>

                  {supabaseConfig.url ? (
                    <div style={{ background: '#f8faf9', border: '1px solid #e8edea', borderRadius: 8, padding: '8px 10px', fontSize: 11, color: '#4e5d52', marginBottom: 12, wordBreak: 'break-all' }}>
                      <span style={{ color: '#718279', fontSize: 10 }}>PROJECT ENDPOINT:</span>
                      <div style={{ fontWeight: 650, color: '#145c45', marginTop: 2 }}>{supabaseConfig.url}</div>
                    </div>
                  ) : (
                    <div style={{ background: '#fffcf0', border: '1px solid #fedf89', borderRadius: 8, padding: '8px 10px', fontSize: 11, color: '#7a2e0e', marginBottom: 12 }}>
                      No Supabase keys detected in environment. Using browser local storage for state. Configure keys below or add them to your Render service.
                    </div>
                  )}

                  {/* Actions Row */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
                    <button
                      className="btn btn-primary btn-sm"
                      style={{ fontSize: 11.5, padding: '7px 10px' }}
                      onClick={() => handleCloudSync(false)}
                      disabled={isSyncingCloud}
                    >
                      <RefreshCw size={12} className={isSyncingCloud ? 'spin' : ''} />
                      {isSyncingCloud ? 'Syncing...' : 'Sync Cloud Now'}
                    </button>

                    <button
                      className="btn btn-outline btn-sm"
                      style={{ fontSize: 11.5, padding: '7px 10px' }}
                      onClick={async () => {
                        setIsTestingSb(true);
                        setSbTestResult(null);
                        const res = await testSupabaseConnection();
                        setSbTestResult(res);
                        setIsTestingSb(false);
                      }}
                      disabled={isTestingSb}
                    >
                      <Database size={12} />
                      {isTestingSb ? 'Testing...' : 'Test Connection'}
                    </button>
                  </div>

                  <button
                    className="btn btn-outline btn-sm"
                    style={{ width: '100%', fontSize: 11.5 }}
                    onClick={() => {
                      triggerHaptic('select');
                      setSbInputUrl(supabaseConfig.url || '');
                      setSbInputKey(supabaseConfig.key || '');
                      setShowSupabaseModal(true);
                    }}
                  >
                    Edit / Set Supabase Keys
                  </button>

                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%', fontSize: 11.5, marginTop: 8 }}
                    onClick={async () => {
                      triggerHaptic('select');
                      if (!isSupabaseConfigured()) {
                        showToast('Please configure Supabase first.', 'error');
                        return;
                      }
                      const res = await seedStarterCatalogToCloud();
                      if (res.success) {
                        triggerHaptic('success');
                        showToast('Starter catalog pushed to Supabase!', 'success');
                        loadData();
                      } else {
                        triggerHaptic('error');
                        showToast(`Seed failed: ${res.message}`, 'error');
                      }
                    }}
                  >
                    <Database size={12} /> Seed Initial Catalog to Supabase
                  </button>

                  {/* Test Feedback */}
                  {sbTestResult && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: '8px 10px',
                        borderRadius: 8,
                        fontSize: 11,
                        background: sbTestResult.ok ? '#edfcf2' : '#fef3f2',
                        color: sbTestResult.ok ? '#087443' : '#b42318',
                        border: `1px solid ${sbTestResult.ok ? '#a6f4c5' : '#fecdca'}`,
                      }}
                    >
                      <strong>{sbTestResult.ok ? '✓ Test Passed' : '✗ Test Notice'}:</strong> {sbTestResult.message}
                    </div>
                  )}
                </div>

                {/* 2. Setup Guide for Render & Supabase */}
                <div className="product-card" style={{ fontSize: 11.5 }}>
                  <div style={{ fontWeight: 800, fontSize: 13.5, marginBottom: 6 }}>
                    🚀 How to deploy with Supabase & Render
                  </div>
                  <p style={{ color: '#718279', lineHeight: 1.45, marginBottom: 10 }}>
                    Follow these 3 quick steps to connect your live Supabase database with your Render deployment:
                  </p>

                  <div style={{ display: 'grid', gap: 10 }}>
                    <div style={{ background: '#f8faf9', border: '1px solid #e8edea', borderRadius: 8, padding: '9px 11px' }}>
                      <strong style={{ color: '#145c45' }}>1. Run Database Migration in Supabase</strong>
                      <div style={{ color: '#4e5d52', marginTop: 3 }}>
                        Open your <strong>Supabase Dashboard → SQL Editor</strong> and execute the script in <code style={{ background: '#eef3f0', padding: '1px 5px', borderRadius: 4 }}>supabase_schema.sql</code> (located in your repo root). This creates all 4 tables: <code style={{ fontSize: 10.5 }}>products</code>, <code style={{ fontSize: 10.5 }}>approved_users</code>, <code style={{ fontSize: 10.5 }}>requisition_requests</code>, and <code style={{ fontSize: 10.5 }}>stock_movements</code> with row-level security.
                      </div>
                    </div>

                    <div style={{ background: '#f8faf9', border: '1px solid #e8edea', borderRadius: 8, padding: '9px 11px' }}>
                      <strong style={{ color: '#145c45' }}>2. Add Environment Variables in Render</strong>
                      <div style={{ color: '#4e5d52', marginTop: 3 }}>
                        Go to your <strong>Render Dashboard → Your Web Service → Environment</strong> tab and add:
                        <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                          <li><code style={{ fontWeight: 700 }}>VITE_SUPABASE_URL</code> = your Project URL (<code style={{ fontSize: 10.5 }}>https://xyz.supabase.co</code>)</li>
                          <li><code style={{ fontWeight: 700 }}>VITE_SUPABASE_ANON_KEY</code> = your Project public anon key</li>
                        </ul>
                        Then click <strong>Manual Deploy → Clear build cache & deploy</strong> on Render.
                      </div>
                    </div>

                    <div style={{ background: '#f8faf9', border: '1px solid #e8edea', borderRadius: 8, padding: '9px 11px' }}>
                      <strong style={{ color: '#145c45' }}>3. How Users Start in Telegram Mini App</strong>
                      <div style={{ color: '#4e5d52', marginTop: 3 }}>
                        In <strong>@BotFather</strong>, ensure your Bot Menu Button or WebApp link points to your Render URL: <code style={{ background: '#eef3f0', padding: '1px 5px', borderRadius: 4 }}>https://your-service.onrender.com</code>.
                        When staff open the app, their Telegram Telegram User ID is automatically sent to the app. Add their Telegram User ID under <strong>Staff Members</strong> above to grant them their respective role!
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
          )
        )}
          </>
        )}
      </main>

      {/* ==================== BOTTOM NAV (Admin tab visible ONLY to Admin) ==================== */}
      {(!unapprovedTgUser || bypassTelegramBlock) && (
        <nav className="bottom-nav-bar">
          <button
            className={`nav-tab-btn ${activeTab === 'stock' ? 'active' : ''}`}
            onClick={() => {
              triggerHaptic('select');
              setActiveTab('stock');
            }}
          >
            <Package size={19} />
            <span>Stock</span>
            {lowStockCount > 0 && <span className="nav-badge-dot">{lowStockCount}</span>}
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'orders' ? 'active' : ''}`}
            onClick={() => {
              triggerHaptic('select');
              setActiveTab('orders');
            }}
          >
            <ClipboardList size={19} />
            <span>Orders</span>
            {(pendingAdminCount + warehouseQueueCount) > 0 && (
              <span className="nav-badge-dot" style={{ background: '#026aa2' }}>
                {pendingAdminCount + warehouseQueueCount}
              </span>
            )}
          </button>

          <button
            className={`nav-tab-btn ${activeTab === 'history' ? 'active' : ''}`}
            onClick={() => {
              triggerHaptic('select');
              setActiveTab('history');
            }}
          >
            <History size={19} />
            <span>History</span>
          </button>

          {currentUser?.role === 'admin' && (
            <button
              className={`nav-tab-btn ${activeTab === 'manage' ? 'active' : ''}`}
              onClick={() => {
                triggerHaptic('select');
                setActiveTab('manage');
              }}
            >
              <Shield size={19} />
              <span>Admin</span>
            </button>
          )}
        </nav>
      )}

      {/* ==================== MODALS ==================== */}

      {/* 1. ROLE SWITCHER MODAL */}
      {showRoleModal && import.meta.env.DEV && !isInsideTelegram() && (
        <div className="modal-backdrop" onClick={() => setShowRoleModal(false)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Switch Active Role</h3>
              <button onClick={() => setShowRoleModal(false)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: 12, color: '#718279', marginBottom: 12 }}>
              Choose a persona to test the supply workflow from each role's perspective:
            </p>

            {/* Telegram Profile / Claim Admin */}
            {(detectedTgUser || unapprovedTgUser) && (
              <div style={{ background: '#f4fbf7', border: '1px solid #d0ebe0', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
                <div style={{ fontSize: 10, color: '#718279', fontWeight: 600, letterSpacing: '0.04em' }}>YOUR TELEGRAM ACCOUNT:</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 3 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13.5, color: '#145c45' }}>
                      {(detectedTgUser || unapprovedTgUser)?.first_name} (@{(detectedTgUser || unapprovedTgUser)?.username || 'user'})
                    </div>
                    <div style={{ fontSize: 11, color: '#4e5d52' }}>
                      Telegram User ID: <strong>{(detectedTgUser || unapprovedTgUser)?.id}</strong>
                    </div>
                  </div>
                  <button
                    className="btn btn-outline btn-sm"
                    style={{ fontSize: 11, padding: '3px 8px' }}
                    onClick={() => {
                      triggerHaptic('select');
                      navigator.clipboard.writeText(String((detectedTgUser || unapprovedTgUser)?.id));
                      showToast('Copied Telegram User ID!', 'success');
                    }}
                  >
                    <Copy size={11} /> Copy
                  </button>
                </div>

                <button
                  className="btn btn-primary btn-sm"
                  style={{ width: '100%', marginTop: 8, fontSize: 11.5 }}
                  onClick={() => {
                    const tgU = (detectedTgUser || unapprovedTgUser)!;
                    try {
                      const newAdmin = addApprovedUser(
                        tgU.id,
                        tgU.username || `user_${tgU.id}`,
                        tgU.first_name || 'Admin',
                        'admin',
                        'Headquarters'
                      );
                      setCurrentUser(newAdmin);
                      setUnapprovedTgUser(null);
                      setShowRoleModal(false);
                      loadData();
                      triggerHaptic('success');
                      showToast('Your Telegram ID is now Super Admin!', 'success');
                    } catch {
                      // Already exists, update to admin
                      const existingList = getStoredUsers();
                      const existing = existingList.find(x => String(x.telegram_user_id) === String(tgU.id));
                      if (existing) {
                        existing.role = 'admin';
                        existing.is_active = true;
                        saveStoredUsers(existingList);
                        supabaseService.upsertUser(existing).catch(console.error);
                        setCurrentUser(existing);
                        setUnapprovedTgUser(null);
                        setShowRoleModal(false);
                        loadData();
                        triggerHaptic('success');
                        showToast('Upgraded to Super Admin!', 'success');
                      }
                    }
                  }}
                >
                  <Shield size={12} /> Claim Super Admin for My Telegram ID
                </button>
              </div>
            )}

            <div style={{ display: 'grid', gap: 8 }}>
              {users.map(u => (
                <div
                  key={u.telegram_user_id}
                  onClick={() => {
                    setCurrentUser(u);
                    setShowRoleModal(false);
                    showToast(`Active persona: ${u.display_name}`, 'info');
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    border: u.telegram_user_id === currentUser?.telegram_user_id ? '2px solid #145c45' : '1px solid #e2e8e4',
                    background: u.telegram_user_id === currentUser?.telegram_user_id ? '#e8f5ef' : 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 750 }}>{u.display_name}</div>
                    <div style={{ fontSize: 11, color: '#718279' }}>ID: {u.telegram_user_id} · {u.location}</div>
                  </div>
                  <span className={`role-badge ${u.role}`}>{u.role.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. ORDER RESTOCK MODAL (NO URGENCY FIELD as requested) */}
      {orderModalProduct && (
        <div className="modal-backdrop" onClick={() => setOrderModalProduct(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Request Restock</h3>
              <button onClick={() => setOrderModalProduct(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#f8faf9', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
              <div>Product: <strong>{orderModalProduct.name}</strong></div>
              <div>Current Cafe Balance: <strong>{formatNumber(orderModalProduct.balance)} {orderModalProduct.unit}</strong></div>
              <div>Available in Warehouse: <strong>{formatNumber(orderModalProduct.warehouse_stock)} {orderModalProduct.unit}</strong></div>
            </div>

            <form onSubmit={handleSubmitOrder}>
              <div className="form-field">
                <label className="form-label">Quantity to Request</label>
                <input
                  className="form-input"
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  placeholder="e.g. 20"
                  value={orderQty}
                  onChange={e => setOrderQty(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Note for Admin (Optional)</label>
                <textarea
                  className="form-textarea"
                  placeholder="e.g. Weekend expected rush, restock needed"
                  value={orderReason}
                  onChange={e => setOrderReason(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 6 }}>
                <Send size={14} /> Send Request to Admin
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 3. CAFE USE STOCK MODAL (Deduct when consumed on bar/shift) */}
      {cafeUseProduct && (
        <div className="modal-backdrop" onClick={() => setCafeUseProduct(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Record Cafe Usage</h3>
              <button onClick={() => setCafeUseProduct(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#f8faf9', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
              <div>Product: <strong>{cafeUseProduct.name}</strong></div>
              <div>Current Cafe Balance: <strong style={{ color: '#145c45' }}>{formatNumber(cafeUseProduct.balance)} {cafeUseProduct.unit}</strong></div>
            </div>

            <form onSubmit={handleCafeDeductUsage}>
              <div className="form-field">
                <label className="form-label">Quantity Used / Consumed</label>
                <input
                  className="form-input"
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  placeholder="e.g. 3"
                  value={cafeUseQty}
                  onChange={e => setCafeUseQty(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Shift / Usage Note (Optional)</label>
                <input
                  className="form-input"
                  placeholder="e.g. Morning bar shift usage"
                  value={cafeUseReason}
                  onChange={e => setCafeUseReason(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 6 }}>
                <Coffee size={14} /> Deduct from Cafe Balance
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 4. WAREHOUSE PURCHASE / DEDUCT MODAL (Single modal with 2 tabs inside) */}
      {whseAdjustProduct && (
        <div className="modal-backdrop" onClick={() => setWhseAdjustProduct(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Warehouse Stock Adjustment</h3>
              <button onClick={() => setWhseAdjustProduct(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#f5f3ff', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
              <div>Product: <strong>{whseAdjustProduct.name}</strong> ({whseAdjustProduct.sku})</div>
              <div>Current Warehouse Stock: <strong style={{ color: '#6941c6' }}>{formatNumber(whseAdjustProduct.warehouse_stock)} {whseAdjustProduct.unit}</strong></div>
            </div>

            <form onSubmit={handleWarehouseAdjust}>
              {/* Point 2: Segmented Switcher inside modal - distributed equally */}
              <div className="tab-pills" style={{ marginBottom: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', width: '100%' }}>
                <button
                  type="button"
                  className={`tab-pill ${whseAdjustType === 'add_purchase' ? 'active' : ''}`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, width: '100%', textAlign: 'center' }}
                  onClick={() => setWhseAdjustType('add_purchase')}
                >
                  + Add Purchase
                </button>
                <button
                  type="button"
                  className={`tab-pill ${whseAdjustType === 'deduct_adjustment' ? 'active' : ''}`}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, width: '100%', textAlign: 'center' }}
                  onClick={() => setWhseAdjustType('deduct_adjustment')}
                >
                  - Deduct / Damage
                </button>
              </div>

              <div className="form-field">
                <label className="form-label">
                  {whseAdjustType === 'add_purchase' ? 'Quantity Purchased / Inward' : 'Quantity to Deduct'}
                </label>
                <input
                  className="form-input"
                  type="number"
                  step="0.001"
                  min="0.001"
                  required
                  placeholder="e.g. 50"
                  value={whseAdjustQty}
                  onChange={e => setWhseAdjustQty(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Reference Note / Reason</label>
                <input
                  className="form-input"
                  placeholder={whseAdjustType === 'add_purchase' ? 'Supplier invoice #INV-881' : 'Damaged bags written off'}
                  value={whseAdjustReason}
                  onChange={e => setWhseAdjustReason(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', background: whseAdjustType === 'add_purchase' ? '#145c45' : '#d92d20', marginTop: 6 }}
              >
                {whseAdjustType === 'add_purchase' ? '+ Add to Warehouse Stock' : '- Deduct from Warehouse Stock'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 5. ADMIN REVIEW MODAL */}
      {actionReq && (
        <div className="modal-backdrop" onClick={() => setActionReq(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Admin Approval</h3>
              <button onClick={() => setActionReq(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#f8faf9', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
              <div>Item: <strong>{actionReq.product_name}</strong></div>
              <div>Requested: <strong>{formatNumber(actionReq.requested_quantity)} {actionReq.unit}</strong> by {actionReq.created_by_name}</div>
              {actionReq.reason && <div style={{ color: '#718279', marginTop: 3 }}>"{actionReq.reason}"</div>}
            </div>

            <div className="form-field">
              <label className="form-label">Approved Quantity</label>
              <input
                className="form-input"
                type="number"
                step="0.001"
                value={adminApprovedQty}
                onChange={e => setAdminApprovedQty(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">Notes for Warehouse Manager</label>
              <textarea
                className="form-textarea"
                placeholder="e.g. Approved in full from Lot #4"
                value={adminNote}
                onChange={e => setAdminNote(e.target.value)}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
              <button className="btn btn-danger" onClick={handleAdminReject}>
                Decline
              </button>
              <button className="btn btn-primary" onClick={handleAdminApprove}>
                Approve & Whse
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. WAREHOUSE DISPATCH MODAL (Deducts Whse Stock) */}
      {dispatchReq && (
        <div className="modal-backdrop" onClick={() => setDispatchReq(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Dispatch & Deduct Stock</h3>
              <button onClick={() => setDispatchReq(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            {(() => {
              const prod = products.find(p => p.product_id === dispatchReq.product_id);
              const shipQty = dispatchReq.approved_quantity || dispatchReq.requested_quantity;
              const currentStock = prod?.warehouse_stock ?? 0;
              const afterStock = Math.max(0, currentStock - shipQty);

              return (
                <div style={{ background: '#f5f3ff', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
                  <div>Product: <strong>{dispatchReq.product_name}</strong></div>
                  <div>Quantity to Dispatch: <strong style={{ color: '#d92d20' }}>-{formatNumber(shipQty)} {dispatchReq.unit}</strong></div>
                  <div style={{ marginTop: 4, color: '#6941c6' }}>
                    Current Whse Stock: <strong>{formatNumber(currentStock)}</strong> ➔ Remaining: <strong>{formatNumber(afterStock)} {dispatchReq.unit}</strong>
                  </div>
                  <div style={{ marginTop: 4, color: '#475467', fontSize: 11 }}>Destination: {dispatchReq.cafe_name}</div>
                </div>
              );
            })()}

            <div className="form-field">
              <label className="form-label">Tracking / Delivery Reference</label>
              <input
                className="form-input"
                placeholder="e.g. TRK-VAN-8821"
                value={trackingCode}
                onChange={e => setTrackingCode(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">Dispatch Notes</label>
              <textarea
                className="form-textarea"
                placeholder="e.g. Dispatched with driver Mike, van #2"
                value={dispatchNote}
                onChange={e => setDispatchNote(e.target.value)}
              />
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%', background: '#6941c6', marginTop: 6 }}
              onClick={handleWarehouseDispatch}
            >
              <Truck size={14} /> Dispatch & Deduct from Warehouse
            </button>
          </div>
        </div>
      )}

      {/* 7. CAFE CONFIRM DELIVERY REPORT MODAL */}
      {deliveryReq && (
        <div className="modal-backdrop" onClick={() => setDeliveryReq(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Delivery Report</h3>
              <button onClick={() => setDeliveryReq(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#f8faf9', padding: '10px 12px', borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
              <div>Received Item: <strong>{deliveryReq.product_name}</strong></div>
              <div>Dispatched Qty: <strong>{formatNumber(deliveryReq.approved_quantity || deliveryReq.requested_quantity)} {deliveryReq.unit}</strong></div>
              <div>Tracking Ref: {deliveryReq.dispatch_tracking_ref}</div>
            </div>

            <div className="form-field">
              <label className="form-label">Actual Quantity in Hand</label>
              <input
                className="form-input"
                type="number"
                step="0.001"
                value={receivedQty}
                onChange={e => setReceivedQty(e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="form-label">Package Condition</label>
              <select
                className="form-select"
                value={deliveryCondition}
                onChange={e => setDeliveryCondition(e.target.value as any)}
              >
                <option value="good">Intact & Sealed (Good)</option>
                <option value="damaged">Damaged / Leaking</option>
                <option value="partial">Partial Shipment</option>
              </select>
            </div>

            <div className="form-field">
              <label className="form-label">Delivery Report Notes</label>
              <textarea
                className="form-textarea"
                placeholder="e.g. Verified on bar, good condition"
                value={deliveryNotes}
                onChange={e => setDeliveryNotes(e.target.value)}
              />
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%', background: '#087443', marginTop: 6 }}
              onClick={handleConfirmDelivery}
            >
              <FileCheck size={14} /> Sign & Complete Delivery (+ Stock)
            </button>
          </div>
        </div>
      )}

      {/* 8. ORDER DETAILS MODAL */}
      {detailsReq && (
        <div className="modal-backdrop" onClick={() => setDetailsReq(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Order {detailsReq.id}</h3>
              <button onClick={() => setDetailsReq(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8, fontSize: 12 }}>
              <div style={{ background: '#f8faf9', padding: 10, borderRadius: 8 }}>
                <strong>1. Request:</strong> {formatNumber(detailsReq.requested_quantity)} {detailsReq.unit} of {detailsReq.product_name}
                <div style={{ color: '#718279', fontSize: 11 }}>By {detailsReq.created_by_name} ({detailsReq.cafe_name})</div>
              </div>

              <div style={{ background: '#f0f9ff', padding: 10, borderRadius: 8 }}>
                <strong>2. Admin:</strong> {detailsReq.admin_approved_by ? `Approved by ${detailsReq.admin_approved_by} (${formatNumber(detailsReq.approved_quantity)} ${detailsReq.unit})` : 'Pending'}
                {detailsReq.admin_notes && <div style={{ color: '#026aa2', fontSize: 11 }}>"{detailsReq.admin_notes}"</div>}
              </div>

              <div style={{ background: '#faf5ff', padding: 10, borderRadius: 8 }}>
                <strong>3. Warehouse:</strong> {detailsReq.dispatched_by ? `Dispatched by ${detailsReq.dispatched_by} · ${detailsReq.dispatch_tracking_ref}` : 'In queue'}
                <div style={{ color: '#6941c6', fontSize: 11 }}>Warehouse stock was automatically deducted upon dispatch.</div>
              </div>

              <div style={{ background: '#ecfdf3', padding: 10, borderRadius: 8 }}>
                <strong>4. Delivery:</strong> {detailsReq.received_by ? `Signed by ${detailsReq.received_by} (${detailsReq.delivery_condition})` : 'Pending reception'}
                {detailsReq.delivery_report_notes && <div style={{ color: '#087443', fontSize: 11 }}>"{detailsReq.delivery_report_notes}"</div>}
              </div>
            </div>

            <button
              className="btn btn-outline"
              style={{ width: '100%', marginTop: 12 }}
              onClick={() => setDetailsReq(null)}
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* 9. ADMIN ADD PRODUCT MODAL */}
      {showAddProduct && (
        <div className="modal-backdrop" onClick={() => setShowAddProduct(false)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Add New Product</h3>
              <button onClick={() => setShowAddProduct(false)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                if (!currentUser) return;
                try {
                  createNewProduct(
                    newSku,
                    newName,
                    newUnit,
                    Number(newMinStock) || 0,
                    newCategory,
                    'admin',
                    Number(newWhseStock) || 0
                  );
                  loadData();
                  setShowAddProduct(false);
                  setNewSku('');
                  setNewName('');
                  showToast('Product created!', 'success');
                } catch (err: any) {
                  showToast(err.message, 'error');
                }
              }}
            >
              <div className="form-field">
                <label className="form-label">SKU</label>
                <input
                  className="form-input"
                  required
                  placeholder="e.g. BEV-ROAST-01"
                  value={newSku}
                  onChange={e => setNewSku(e.target.value.toUpperCase())}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Product Name</label>
                <input
                  className="form-input"
                  required
                  placeholder="e.g. Ethiopian Roast 1kg"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="form-field">
                  <label className="form-label">Unit</label>
                  <input
                    className="form-input"
                    required
                    placeholder="bag, case, tin"
                    value={newUnit}
                    onChange={e => setNewUnit(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">Min Stock</label>
                  <input
                    className="form-input"
                    type="number"
                    value={newMinStock}
                    onChange={e => setNewMinStock(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-field">
                <label className="form-label">Initial Warehouse Stock</label>
                <input
                  className="form-input"
                  type="number"
                  value={newWhseStock}
                  onChange={e => setNewWhseStock(e.target.value)}
                />
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 8 }}>
                Save Product
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 10. ADMIN ADD USER BY CHAT ID MODAL */}
      {showAddUser && (
        <div className="modal-backdrop" onClick={() => setShowAddUser(false)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Add User by Telegram User ID</h3>
              <button onClick={() => setShowAddUser(false)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                try {
                  addApprovedUser(newChatId, newUsername, newDisplayName, newRole, newBranch);
                  loadData();
                  setShowAddUser(false);
                  setNewChatId('');
                  setNewDisplayName('');
                  showToast('Staff authorized!', 'success');
                } catch (err: any) {
                  showToast(err.message, 'error');
                }
              }}
            >
              <div className="form-field">
                <label className="form-label">Telegram Telegram User ID (Number)</label>
                <input
                  className="form-input"
                  required
                  placeholder="e.g. 582910394"
                  value={newChatId}
                  onChange={e => setNewChatId(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Staff Full Name</label>
                <input
                  className="form-input"
                  required
                  placeholder="e.g. Jordan Smith"
                  value={newDisplayName}
                  onChange={e => setNewDisplayName(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="form-field">
                  <label className="form-label">Role</label>
                  <select
                    className="form-select"
                    value={newRole}
                    onChange={e => setNewRole(e.target.value as any)}
                  >
                    <option value="cafe_manager">Cafe Manager</option>
                    <option value="warehouse_manager">Warehouse Mgr</option>
                    <option value="cafe_staff">Cafe Staff</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <div className="form-field">
                  <label className="form-label">Location</label>
                  <input
                    className="form-input"
                    value={newBranch}
                    onChange={e => setNewBranch(e.target.value)}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 8 }}>
                Authorize Staff
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 11. ADMIN EDIT PRODUCT MODAL */}
      {editingProduct && (
        <div className="modal-backdrop" onClick={() => setEditingProduct(null)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Edit {editingProduct.name}</h3>
              <button onClick={() => setEditingProduct(null)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={e => {
                e.preventDefault();
                if (!currentUser) return;
                try {
                  updateProductDetails(
                    editingProduct.product_id,
                    {
                      name: editingProduct.name,
                      sku: editingProduct.sku,
                      unit: editingProduct.unit,
                      min_stock: editingProduct.min_stock,
                      warehouse_stock: editingProduct.warehouse_stock,
                    },
                    currentUser.role
                  );
                  loadData();
                  setEditingProduct(null);
                  showToast('Updated!', 'success');
                } catch (err: any) {
                  showToast(err.message, 'error');
                }
              }}
            >
              <div className="form-field">
                <label className="form-label">Product Name</label>
                <input
                  className="form-input"
                  required
                  value={editingProduct.name}
                  onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="form-field">
                  <label className="form-label">SKU</label>
                  <input
                    className="form-input"
                    required
                    value={editingProduct.sku}
                    onChange={e => setEditingProduct({ ...editingProduct, sku: e.target.value.toUpperCase() })}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">Unit</label>
                  <input
                    className="form-input"
                    required
                    value={editingProduct.unit}
                    onChange={e => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div className="form-field">
                  <label className="form-label">Minimum Stock</label>
                  <input
                    className="form-input"
                    type="number"
                    required
                    value={editingProduct.min_stock}
                    onChange={e => setEditingProduct({ ...editingProduct, min_stock: Number(e.target.value) })}
                  />
                </div>
                <div className="form-field">
                  <label className="form-label">Warehouse Stock</label>
                  <input
                    className="form-input"
                    type="number"
                    required
                    value={editingProduct.warehouse_stock ?? 0}
                    onChange={e => setEditingProduct({ ...editingProduct, warehouse_stock: Number(e.target.value) })}
                  />
                </div>
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: '100%', marginTop: 8 }}>
                Save Changes
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 11. SUPABASE CREDENTIALS MODAL */}
      {showSupabaseModal && (
        <div className="modal-backdrop" onClick={() => setShowSupabaseModal(false)}>
          <div className="bottom-sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-grabber" />
            <div className="sheet-head">
              <h3 className="sheet-title">Configure Supabase Project</h3>
              <button onClick={() => setShowSupabaseModal(false)} style={{ background: 'none', border: 'none' }}>
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: 12, color: '#718279', marginBottom: 12, lineHeight: 1.4 }}>
              Enter your project credentials from <strong>Supabase Dashboard → Project Settings → API</strong>. In production on Render, setting environment variables is recommended.
            </p>

            <form
              onSubmit={e => {
                e.preventDefault();
                saveManualSupabaseCredentials(sbInputUrl, sbInputKey);
                setSupabaseConfig(getSupabaseCredentials());
                setShowSupabaseModal(false);
                showToast('Supabase settings updated. Syncing now...', 'success');
                handleCloudSync(false);
              }}
            >
              <div className="form-field">
                <label className="form-label">Supabase Project URL</label>
                <input
                  className="form-input"
                  placeholder="https://xyzabcdefg.supabase.co"
                  value={sbInputUrl}
                  onChange={e => setSbInputUrl(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">Supabase Anon Public API Key</label>
                <textarea
                  className="form-textarea"
                  style={{ minHeight: 70, fontSize: 11, fontFamily: 'monospace' }}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  value={sbInputKey}
                  onChange={e => setSbInputKey(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    saveManualSupabaseCredentials('', '');
                    setSbInputUrl('');
                    setSbInputKey('');
                    setSupabaseConfig(getSupabaseCredentials());
                    setShowSupabaseModal(false);
                    showToast('Reset to local offline mode', 'info');
                  }}
                >
                  Clear Keys
                </button>
                <button type="submit" className="btn btn-primary">
                  Save & Connect
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
