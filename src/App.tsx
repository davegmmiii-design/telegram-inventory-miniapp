import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Product,
  StockMovement,
  ApprovedUser,
  PendingMovementRecord,
  UserRole,
} from './types';
import {
  getStoredProducts,
  getStoredMovements,
  getStoredUsers,
  isLocalStorageAvailable,
  getPendingMovement,
  savePendingMovement,
  clearPendingMovement,
  recordStockMovement,
  createNewProduct,
  updateProductDetails,
} from './storage';

type TabType = 'inventory' | 'movement' | 'history' | 'products';

interface StatusState {
  message: string;
  kind: 'error' | 'success' | '';
}

export function App() {
  // User & Authentication state
  const [users, setUsers] = useState<ApprovedUser[]>([]);
  const [currentUser, setCurrentUser] = useState<ApprovedUser | null>(null);
  const [isTelegramEnv, setIsTelegramEnv] = useState<boolean>(false);

  // Core data
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<TabType>('inventory');
  const [status, setStatus] = useState<StatusState>({
    message: 'Loading ZingStock inventory…',
    kind: '',
  });
  const [isBusy, setIsBusy] = useState<boolean>(false);

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterType, setFilterType] = useState<string>('active');

  // Movement Form state
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [movementType, setMovementType] = useState<'stock_in' | 'stock_out'>('stock_in');
  const [movementQty, setMovementQty] = useState<string>('');
  const [movementNote, setMovementNote] = useState<string>('');

  // Pending movement safety
  const [pendingMovement, setPendingMovement] = useState<PendingMovementRecord | null>(null);
  const [pendingSafetyProblem, setPendingSafetyProblem] = useState<string>('');
  const [storageReady, setStorageReady] = useState<boolean>(true);

  // Edit Product state
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editSku, setEditSku] = useState<string>('');
  const [editName, setEditName] = useState<string>('');
  const [editUnit, setEditUnit] = useState<string>('');
  const [editMinStock, setEditMinStock] = useState<string>('0');

  // Add Product state
  const [newSku, setNewSku] = useState<string>('');
  const [newName, setNewName] = useState<string>('');
  const [newUnit, setNewUnit] = useState<string>('');
  const [newMinStock, setNewMinStock] = useState<string>('0');

  // Number formatting helper matching original app
  const formatNumber = useCallback((val: number | string | undefined | null) => {
    if (val === undefined || val === null) return '—';
    const n = Number(val);
    return Number.isFinite(n)
      ? n.toLocaleString(undefined, { maximumFractionDigits: 3 })
      : '—';
  }, []);

  // Format date helper
  const formatDate = useCallback((dateStr: string | undefined) => {
    if (!dateStr) return '—';
    try {
      return new Date(dateStr).toLocaleString();
    } catch {
      return dateStr;
    }
  }, []);

  // Refresh products and movements from storage
  const loadData = useCallback(() => {
    const loadedProducts = getStoredProducts();
    const loadedMovements = getStoredMovements();
    setProducts(loadedProducts);
    setMovements(loadedMovements);
    return { loadedProducts, loadedMovements };
  }, []);

  // Refresh pending movement record for user
  const refreshPendingMovement = useCallback((user: ApprovedUser | null) => {
    if (!isLocalStorageAvailable()) {
      setStorageReady(false);
      setPendingSafetyProblem(
        'Safe local storage is unavailable. Stock movements are disabled because a pending request cannot be safely preserved across connection failures or reloads.'
      );
      return;
    }

    setStorageReady(true);
    if (!user) {
      setPendingSafetyProblem(
        'Unable to identify your user account for safe local request storage. No stock movement can be submitted safely in this session.'
      );
      setPendingMovement(null);
      return;
    }

    setPendingSafetyProblem('');
    const pending = getPendingMovement(user.telegram_user_id);
    setPendingMovement(pending);
  }, []);

  // Initialize App on mount
  useEffect(() => {
    const loadedUsers = getStoredUsers();
    setUsers(loadedUsers);

    // Telegram WebApp detection
    const tg = (window as any).Telegram?.WebApp;
    if (tg && tg.initData) {
      setIsTelegramEnv(true);
      tg.ready();
      tg.expand();

      try {
        const params = new URLSearchParams(tg.initData);
        const rawUser = params.get('user');
        if (rawUser) {
          const parsed = JSON.parse(rawUser);
          const matched = loadedUsers.find(
            u => String(u.telegram_user_id) === String(parsed.id)
          );
          if (matched) {
            setCurrentUser(matched);
            setStatus({
              message: `Signed in as ${matched.display_name}. Your access is approved.`,
              kind: 'success',
            });
            refreshPendingMovement(matched);
          } else {
            // Unapproved Telegram user
            setStatus({
              message: 'Your Telegram account is not approved for ZingStock.',
              kind: 'error',
            });
            setCurrentUser(null);
          }
        } else {
          // Default to first user if parsed.id is missing
          const defaultUser = loadedUsers[0];
          setCurrentUser(defaultUser);
          setStatus({
            message: `Signed in as ${defaultUser.display_name}.`,
            kind: 'success',
          });
          refreshPendingMovement(defaultUser);
        }
      } catch {
        const defaultUser = loadedUsers[0];
        setCurrentUser(defaultUser);
        refreshPendingMovement(defaultUser);
      }
    } else {
      // In standalone web browser preview mode
      const defaultUser = loadedUsers[0]; // Admin by default
      setCurrentUser(defaultUser);
      setStatus({
        message: `Signed in as ${defaultUser.display_name}. Your access is approved.`,
        kind: 'success',
      });
      refreshPendingMovement(defaultUser);
    }

    loadData();
  }, [loadData, refreshPendingMovement]);

  // Sync selected product in movement dropdown
  useEffect(() => {
    const activeProducts = products.filter(p => p.is_active);
    if (activeProducts.length > 0 && !activeProducts.some(p => p.product_id === selectedProductId)) {
      setSelectedProductId(activeProducts[0].product_id);
    }
  }, [products, selectedProductId]);

  // Switch demo persona
  const handleUserChange = (userIdStr: string) => {
    const user = users.find(u => String(u.telegram_user_id) === userIdStr);
    if (user) {
      setCurrentUser(user);
      setStatus({
        message: `Switched user to ${user.display_name} (${user.role}).`,
        kind: 'success',
      });
      refreshPendingMovement(user);
      // Close manage tab if not authorized
      if (!['admin', 'manager'].includes(user.role) && activeTab === 'products') {
        setActiveTab('inventory');
      }
    }
  };

  // Calculations for stats
  const activeProducts = useMemo(() => products.filter(p => p.is_active), [products]);
  const lowStockCount = useMemo(() => activeProducts.filter(p => p.low_stock).length, [activeProducts]);
  const canManageProducts = useMemo(
    () => ['admin', 'manager'].includes(currentUser?.role || ''),
    [currentUser]
  );

  // Filtered products list
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter(p => {
      const matchesQuery =
        !q ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q));

      if (!matchesQuery) return false;

      if (filterType === 'active') return p.is_active;
      if (filterType === 'inactive') return !p.is_active;
      if (filterType === 'low') return p.is_active && p.low_stock;
      return true; // 'all'
    });
  }, [products, searchQuery, filterType]);

  // Tab switching handler
  const handleTabChange = (tab: TabType) => {
    setEditingProduct(null);
    setActiveTab(tab);
    if (tab === 'inventory' || tab === 'history') {
      loadData();
    }
    if (tab === 'movement' && currentUser) {
      refreshPendingMovement(currentUser);
    }
  };

  // Submit stock movement
  const handleSubmitMovement = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !currentUser) return;

    if (pendingSafetyProblem || !storageReady) {
      setStatus({
        message: 'Stock movement is disabled because safe pending-request storage is not available.',
        kind: 'error',
      });
      return;
    }

    if (pendingMovement) {
      setStatus({
        message: 'A movement is awaiting confirmation. Use "Retry same request" instead of submitting another movement.',
        kind: 'error',
      });
      return;
    }

    const prod = products.find(p => p.product_id === selectedProductId);
    if (!prod) {
      setStatus({ message: 'Add an active product before recording a movement.', kind: 'error' });
      return;
    }

    const qty = Number(movementQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setStatus({ message: 'Enter a quantity greater than zero.', kind: 'error' });
      return;
    }

    const action = movementType === 'stock_in' ? 'receive' : 'issue';
    const confirmed = window.confirm(
      `Confirm ${action} of ${formatNumber(qty)} ${prod.unit} for ${prod.name}?`
    );
    if (!confirmed) return;

    let requestId: string;
    try {
      requestId = crypto.randomUUID ? crypto.randomUUID() : `req-${Date.now()}-${Math.random()}`;
    } catch {
      setStatus({
        message: 'This browser cannot generate a secure request ID. No movement was submitted.',
        kind: 'error',
      });
      return;
    }

    const record: PendingMovementRecord = {
      created_at: new Date().toISOString(),
      payload: {
        product_id: selectedProductId,
        movement_type: movementType,
        quantity: String(qty),
        request_id: requestId,
        note: movementNote.trim() || null,
      },
    };

    // Save pending marker to storage first for durability
    const saved = savePendingMovement(currentUser.telegram_user_id, record);
    if (!saved) {
      setStatus({
        message: 'Could not save a safe pending request locally. No movement was submitted. Check browser storage and try again later.',
        kind: 'error',
      });
      return;
    }

    setPendingMovement(record);
    executeMovement(record);
  };

  // Execute movement with idempotency and error safety
  const executeMovement = (record: PendingMovementRecord) => {
    if (!currentUser) return;
    setIsBusy(true);

    try {
      const result = recordStockMovement(
        record.payload,
        currentUser.telegram_user_id,
        currentUser.role
      );

      // Movement recorded successfully; clear pending record
      clearPendingMovement(currentUser.telegram_user_id);
      setPendingMovement(null);
      setMovementQty('');
      setMovementNote('');

      loadData();

      if (result.duplicate) {
        setStatus({
          message: 'This request was already recorded. Confirmed without adding a duplicate movement.',
          kind: 'success',
        });
      } else {
        setStatus({
          message: `Stock movement saved successfully (${record.payload.movement_type === 'stock_in' ? 'Stock in' : 'Stock out'}).`,
          kind: 'success',
        });
      }
      setActiveTab('inventory');
    } catch (err: any) {
      // Rejection or failure
      const isDefiniteRejection = [400, 404, 409, 422].includes(err.status);
      if (isDefiniteRejection) {
        clearPendingMovement(currentUser.telegram_user_id);
        setPendingMovement(null);
        setStatus({
          message: `Movement rejected: ${err.message}`,
          kind: 'error',
        });
      } else {
        setStatus({
          message: `The movement outcome is uncertain. Do not submit a new movement. Use "Retry same request" to resend the identical request ID. Details: ${err.message}`,
          kind: 'error',
        });
      }
    } finally {
      setIsBusy(false);
    }
  };

  // Retry pending movement
  const handleRetryMovement = () => {
    if (isBusy || !pendingMovement || pendingSafetyProblem || !currentUser) return;
    const confirmed = window.confirm(
      'Retry the exact same stock movement request? The same request ID will be reused to prevent duplicates.'
    );
    if (!confirmed) return;
    executeMovement(pendingMovement);
  };

  // Open Edit Product
  const handleOpenEdit = (p: Product) => {
    if (!canManageProducts) return;
    setEditingProduct(p);
    setEditSku(p.sku);
    setEditName(p.name);
    setEditUnit(p.unit);
    setEditMinStock(String(p.min_stock));
  };

  // Save Edit Product
  const handleSaveEditProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !editingProduct || !currentUser) return;

    const minStockNum = Number(editMinStock);
    if (isNaN(minStockNum) || minStockNum < 0) {
      setStatus({
        message: 'Enter a valid SKU, product name, unit, and non-negative minimum stock level.',
        kind: 'error',
      });
      return;
    }

    setIsBusy(true);
    try {
      updateProductDetails(
        editingProduct.product_id,
        {
          sku: editSku,
          name: editName,
          unit: editUnit,
          min_stock: minStockNum,
        },
        currentUser.role
      );

      setEditingProduct(null);
      loadData();
      setStatus({
        message: 'Product details updated. Stock balance and movement history were preserved.',
        kind: 'success',
      });
    } catch (err: any) {
      setStatus({ message: err.message, kind: 'error' });
    } finally {
      setIsBusy(false);
    }
  };

  // Toggle Product Active / Inactive
  const handleToggleProductActive = (p: Product) => {
    if (!canManageProducts || isBusy || !currentUser) return;
    const action = p.is_active ? 'deactivate' : 'activate';
    const message = p.is_active
      ? `Deactivate ${p.name}? Its stock and movement history will be preserved. It will no longer be selectable for new movements.`
      : `Activate ${p.name}? Its existing stock balance and history will be preserved.`;

    if (!window.confirm(message)) return;

    setIsBusy(true);
    try {
      updateProductDetails(
        p.product_id,
        { is_active: !p.is_active },
        currentUser.role
      );
      loadData();
      setStatus({
        message: `Product ${action}d successfully. Stock balances and history were preserved.`,
        kind: 'success',
      });
    } catch (err: any) {
      setStatus({ message: err.message, kind: 'error' });
    } finally {
      setIsBusy(false);
    }
  };

  // Add Product form submission
  const handleAddProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy || !currentUser) return;

    const minStockNum = Number(newMinStock);
    if (isNaN(minStockNum) || minStockNum < 0) {
      setStatus({ message: 'Minimum stock must be a non-negative number.', kind: 'error' });
      return;
    }

    setIsBusy(true);
    try {
      createNewProduct(
        newSku,
        newName,
        newUnit,
        minStockNum,
        currentUser.role
      );

      setNewSku('');
      setNewName('');
      setNewUnit('');
      setNewMinStock('0');
      loadData();

      setStatus({ message: 'Product added successfully.', kind: 'success' });
      setActiveTab('inventory');
    } catch (err: any) {
      setStatus({ message: err.message, kind: 'error' });
    } finally {
      setIsBusy(false);
    }
  };

  // Find product for pending movement display
  const pendingProduct = useMemo(() => {
    if (!pendingMovement) return null;
    return products.find(p => p.product_id === pendingMovement.payload.product_id);
  }, [pendingMovement, products]);

  return (
    <div>
      {/* Topbar */}
      <header className="topbar">
        <div className="brand">
          <div className="brand-main">
            <div className="logo" aria-hidden="true">Z</div>
            <div>
              <h1>ZingStock</h1>
              <p id="welcome">
                {currentUser ? `Welcome, ${currentUser.display_name}` : 'Inventory management'}
              </p>
            </div>
          </div>

          {/* Persona selector for browser preview & testing roles */}
          {!isTelegramEnv && users.length > 0 && (
            <div className="demo-role-switcher" title="Test role-based access">
              <span style={{ color: '#d9e9df' }}>Role:</span>
              <select
                value={String(currentUser?.telegram_user_id || '')}
                onChange={e => handleUserChange(e.target.value)}
                aria-label="Select demo role persona"
              >
                {users.map(u => (
                  <option key={u.telegram_user_id} value={String(u.telegram_user_id)}>
                    {u.display_name} ({u.role})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </header>

      <main>
        {/* Status banner */}
        {status.message && (
          <div
            id="status"
            className={`status ${status.kind ? status.kind : ''}`}
            role="status"
          >
            <span>{status.message}</span>
            <button
              onClick={() => setStatus({ message: '', kind: '' })}
              style={{
                background: 'none',
                border: 'none',
                color: 'inherit',
                cursor: 'pointer',
                fontWeight: 700,
                padding: '2px 6px',
                fontSize: 16,
              }}
              aria-label="Dismiss alert"
            >
              ×
            </button>
          </div>
        )}

        <section id="appContent">
          {/* Stats Bar */}
          <div className="stats">
            <div className="stat">
              <div className="stat-label">Active products</div>
              <div className="stat-value" id="productCount">
                {activeProducts.length}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">Low-stock items</div>
              <div
                className={`stat-value ${lowStockCount > 0 ? 'warning' : ''}`}
                id="lowCount"
              >
                {lowStockCount}
              </div>
            </div>
            <div className="stat">
              <div className="stat-label">Your role</div>
              <div
                className="stat-value"
                id="roleValue"
                style={{ fontSize: 18, textTransform: 'capitalize' }}
              >
                {currentUser ? currentUser.role : 'Guest'}
              </div>
            </div>
          </div>

          {/* Navigation Tabs */}
          <nav className="tabs" aria-label="Inventory sections">
            <button
              className={`tab ${activeTab === 'inventory' ? 'active' : ''}`}
              onClick={() => handleTabChange('inventory')}
            >
              Inventory
            </button>
            <button
              className={`tab ${activeTab === 'movement' ? 'active' : ''}`}
              onClick={() => handleTabChange('movement')}
            >
              Stock movement
            </button>
            <button
              className={`tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => handleTabChange('history')}
            >
              History
            </button>
            {canManageProducts && (
              <button
                className={`tab ${activeTab === 'products' ? 'active' : ''}`}
                id="productsTab"
                onClick={() => handleTabChange('products')}
              >
                Manage products
              </button>
            )}
          </nav>

          {/* Current Inventory Panel */}
          {activeTab === 'inventory' && (
            <section className="panel" id="inventoryPanel">
              <div className="toolbar">
                <div>
                  <h2>Current inventory</h2>
                  <p className="subtext">Live balances from your database.</p>
                </div>
                <button
                  className="btn btn-secondary"
                  id="refreshBtn"
                  disabled={isBusy}
                  onClick={() => {
                    loadData();
                    setStatus({ message: 'Inventory refreshed.', kind: 'success' });
                  }}
                >
                  Refresh
                </button>
              </div>

              <div className="inventory-tools">
                <div className="field search-field">
                  <label htmlFor="productSearch">Search products</label>
                  <input
                    id="productSearch"
                    type="search"
                    placeholder="Search by product name or SKU…"
                    autoComplete="off"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                  />
                </div>
                <div className="field filter-field">
                  <label htmlFor="productFilter">Show</label>
                  <select
                    id="productFilter"
                    value={filterType}
                    onChange={e => setFilterType(e.target.value)}
                  >
                    <option value="active">Active products</option>
                    <option value="low">Low stock only</option>
                    <option value="all">All products, including inactive</option>
                    <option value="inactive">Inactive products only</option>
                  </select>
                </div>
              </div>

              <p className="hint" id="inventoryResultCount" aria-live="polite">
                {filteredProducts.length} of {products.length} products shown
              </p>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>SKU</th>
                      <th>Balance</th>
                      <th>Minimum</th>
                      <th>Status</th>
                      {canManageProducts && (
                        <th id="productActionsHeader">Actions</th>
                      )}
                    </tr>
                  </thead>
                  <tbody id="productsBody">
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={canManageProducts ? 6 : 5} className="empty">
                          No products match this search or filter.
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map(p => {
                        const low = p.is_active && p.low_stock;
                        return (
                          <tr key={p.product_id}>
                            <td>{p.name}</td>
                            <td>{p.sku}</td>
                            <td>
                              <strong>{formatNumber(p.balance)}</strong> {p.unit}
                            </td>
                            <td>{formatNumber(p.min_stock)}</td>
                            <td>
                              {!p.is_active ? (
                                <span className="pill inactive">Inactive</span>
                              ) : low ? (
                                <span className="pill low">Low stock</span>
                              ) : (
                                <span className="pill">In stock</span>
                              )}
                            </td>
                            {canManageProducts && (
                              <td>
                                <div className="action-buttons">
                                  <button
                                    className="btn btn-secondary"
                                    type="button"
                                    onClick={() => handleOpenEdit(p)}
                                  >
                                    Edit
                                  </button>
                                  <button
                                    className={`btn ${p.is_active ? 'btn-danger' : 'btn-secondary'}`}
                                    type="button"
                                    onClick={() => handleToggleProductActive(p)}
                                    disabled={isBusy}
                                  >
                                    {p.is_active ? 'Deactivate' : 'Activate'}
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Edit Product Panel */}
          {editingProduct && (
            <section className="panel" id="editProductPanel">
              <div className="toolbar">
                <div>
                  <h2 id="editProductHeading">Edit product: {editingProduct.name}</h2>
                  <p className="subtext">
                    Changes to product details do not change stock or movement history.
                  </p>
                </div>
                <button
                  className="btn btn-secondary"
                  id="cancelEditProduct"
                  type="button"
                  onClick={() => setEditingProduct(null)}
                >
                  Cancel
                </button>
              </div>

              <form id="editProductForm" onSubmit={handleSaveEditProduct}>
                <div className="grid">
                  <div className="field">
                    <label htmlFor="editSku">SKU / item code</label>
                    <input
                      id="editSku"
                      maxLength={60}
                      required
                      value={editSku}
                      onChange={e => setEditSku(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="editProductName">Product name</label>
                    <input
                      id="editProductName"
                      maxLength={160}
                      required
                      value={editName}
                      onChange={e => setEditName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid">
                  <div className="field">
                    <label htmlFor="editUnit">Unit of measure</label>
                    <input
                      id="editUnit"
                      maxLength={30}
                      required
                      value={editUnit}
                      onChange={e => setEditUnit(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="editMinStock">Minimum stock level</label>
                    <input
                      id="editMinStock"
                      type="number"
                      min="0"
                      step="0.001"
                      required
                      value={editMinStock}
                      onChange={e => setEditMinStock(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  className="btn btn-primary"
                  id="saveProductChanges"
                  type="submit"
                  disabled={isBusy}
                >
                  {isBusy ? 'Saving…' : 'Save changes'}
                </button>
              </form>
            </section>
          )}

          {/* Record Stock Movement Panel */}
          {activeTab === 'movement' && (
            <section className="panel" id="movementPanel">
              <h2>Record stock movement</h2>
              <p className="subtext">Every submission is checked by the backend.</p>

              <form id="movementForm" onSubmit={handleSubmitMovement}>
                <div className="field">
                  <label htmlFor="movementProduct">Product</label>
                  <select
                    id="movementProduct"
                    required
                    value={selectedProductId}
                    onChange={e => setSelectedProductId(e.target.value)}
                    disabled={activeProducts.length === 0}
                  >
                    {activeProducts.length === 0 ? (
                      <option value="">No active products</option>
                    ) : (
                      activeProducts.map(p => (
                        <option key={p.product_id} value={p.product_id}>
                          {p.name} — {p.sku} ({p.unit}) [Balance: {formatNumber(p.balance)}]
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="grid">
                  <div className="field">
                    <label htmlFor="movementType">Movement type</label>
                    <select
                      id="movementType"
                      required
                      value={movementType}
                      onChange={e => setMovementType(e.target.value as 'stock_in' | 'stock_out')}
                    >
                      <option value="stock_in">Stock in — receive</option>
                      <option value="stock_out">Stock out — issue</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="quantity">Quantity</label>
                    <input
                      id="quantity"
                      type="number"
                      min="0.001"
                      step="0.001"
                      inputMode="decimal"
                      required
                      placeholder="0.000"
                      value={movementQty}
                      onChange={e => setMovementQty(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="note">Note / reference (optional)</label>
                  <textarea
                    id="note"
                    maxLength={500}
                    placeholder="e.g. Supplier delivery, invoice or issue reference"
                    value={movementNote}
                    onChange={e => setMovementNote(e.target.value)}
                  />
                </div>

                <button
                  className="btn btn-primary"
                  id="submitMovement"
                  type="submit"
                  disabled={
                    isBusy ||
                    Boolean(pendingSafetyProblem) ||
                    Boolean(pendingMovement) ||
                    !storageReady ||
                    activeProducts.length === 0
                  }
                >
                  {isBusy ? 'Processing…' : 'Save movement'}
                </button>
                <p className="hint">Please verify the product and quantity before saving.</p>
              </form>

              {/* Pending Movement Confirmation / Safety Panel */}
              {(Boolean(pendingSafetyProblem) || Boolean(pendingMovement)) && (
                <div id="pendingMovementPanel" className="pending-box" aria-live="polite">
                  <h3 id="pendingTitle">
                    {pendingSafetyProblem
                      ? 'Movement safety check needed'
                      : 'Movement awaiting confirmation'}
                  </h3>
                  <p id="pendingMovementText">
                    {pendingSafetyProblem
                      ? pendingSafetyProblem
                      : pendingMovement
                      ? `${
                          pendingMovement.payload.movement_type === 'stock_in'
                            ? 'Stock in'
                            : 'Stock out'
                        }: ${formatNumber(pendingMovement.payload.quantity)} ${
                          pendingProduct?.unit || ''
                        } — ${pendingProduct?.name || 'Product ID ' + pendingMovement.payload.product_id}. Request ID: ${
                          pendingMovement.payload.request_id
                        }`
                      : ''}
                  </p>
                  <p id="pendingMovementHelp">
                    {pendingSafetyProblem
                      ? 'Do not submit another movement until this safety issue is resolved.'
                      : 'The previous result was not confirmed. Retry uses the exact same request ID and payload. Do not create a replacement movement.'}
                  </p>
                  {pendingMovement && !pendingSafetyProblem && (
                    <div className="pending-actions">
                      <button
                        className="btn btn-primary"
                        id="retryMovementBtn"
                        type="button"
                        onClick={handleRetryMovement}
                        disabled={isBusy}
                      >
                        {isBusy ? 'Retrying…' : 'Retry same request'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          {/* Movement History Panel */}
          {activeTab === 'history' && (
            <section className="panel" id="historyPanel">
              <div className="toolbar">
                <div>
                  <h2>Movement history</h2>
                  <p className="subtext">Latest 50 recorded movements.</p>
                </div>
                <button
                  className="btn btn-secondary"
                  id="historyRefresh"
                  disabled={isBusy}
                  onClick={() => {
                    loadData();
                    setStatus({ message: 'History refreshed.', kind: 'success' });
                  }}
                >
                  Refresh
                </button>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Product</th>
                      <th>Type</th>
                      <th>Quantity</th>
                      <th>Note</th>
                    </tr>
                  </thead>
                  <tbody id="historyBody">
                    {movements.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="empty">
                          No movements recorded yet.
                        </td>
                      </tr>
                    ) : (
                      movements.slice(0, 50).map(m => {
                        const incoming = m.movement_type === 'stock_in';
                        return (
                          <tr key={m.id}>
                            <td>{formatDate(m.created_at)}</td>
                            <td>{m.product_name}</td>
                            <td>
                              <span className={`pill ${incoming ? '' : 'low'}`}>
                                {incoming ? 'Stock in' : 'Stock out'}
                              </span>
                            </td>
                            <td>
                              <strong>{formatNumber(Math.abs(m.quantity_delta))}</strong>{' '}
                              {m.unit}
                            </td>
                            <td>{m.note || '—'}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Manage Products (Add Product) Panel */}
          {activeTab === 'products' && canManageProducts && (
            <section className="panel" id="productsPanel">
              <h2>Add product</h2>
              <p className="subtext">Available to administrators and managers.</p>

              <form id="productForm" onSubmit={handleAddProduct}>
                <div className="grid">
                  <div className="field">
                    <label htmlFor="sku">SKU / item code</label>
                    <input
                      id="sku"
                      maxLength={60}
                      required
                      placeholder="e.g. RAW-MAT-01"
                      value={newSku}
                      onChange={e => setNewSku(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="productName">Product name</label>
                    <input
                      id="productName"
                      maxLength={160}
                      required
                      placeholder="e.g. Industrial Grade Arabica"
                      value={newName}
                      onChange={e => setNewName(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid">
                  <div className="field">
                    <label htmlFor="unit">Unit of measure</label>
                    <input
                      id="unit"
                      maxLength={30}
                      placeholder="e.g. kg, bag, carton, piece"
                      required
                      value={newUnit}
                      onChange={e => setNewUnit(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="minStock">Minimum stock level</label>
                    <input
                      id="minStock"
                      type="number"
                      min="0"
                      step="0.001"
                      required
                      value={newMinStock}
                      onChange={e => setNewMinStock(e.target.value)}
                    />
                  </div>
                </div>

                <button
                  className="btn btn-primary"
                  id="addProductBtn"
                  type="submit"
                  disabled={isBusy}
                >
                  {isBusy ? 'Adding…' : 'Add product'}
                </button>
              </form>
            </section>
          )}
        </section>

        <footer>ZingStock · Secure inventory management</footer>
      </main>
    </div>
  );
}
export default App;
