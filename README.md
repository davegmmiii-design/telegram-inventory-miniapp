# ZingStock Inventory — Telegram Mini App (React)

Rewritten as a modern React + TypeScript application for Telegram Mini Apps and web preview, preserving all core inventory management features, idempotency safety, and role-based permissions.

## Features

- **Live Inventory Dashboard**: View current stock balances, minimum thresholds, and stock status indicators ("In stock", "Low stock", "Inactive").
- **Search & Filter**: Search products dynamically by name or SKU, and filter by Active, Low Stock, Inactive, or All.
- **Stock Movement Recording**: Record stock in (receipt) and stock out (dispatch) movements with decimal precision and notes.
- **Strict Idempotency & Safety**: Persistent pending-movement safety check with client request UUIDs and retry handling to prevent duplicate movements across disconnections or reloads.
- **Stock Validation**: Validates sufficient stock levels prior to authorizing stock out (issue) movements.
- **Product Management**: Create, edit (SKU, name, unit, minimum stock), and activate/deactivate products with role restrictions (Admin and Manager roles).
- **Movement History**: Chronological audit trail of up to 50 recent stock movements.
- **Telegram & Web Support**: Integrates with Telegram WebApp SDK (`window.Telegram.WebApp`) when opened inside Telegram, and provides role persona testing for standalone browser review.

## Development

```bash
npm install
npm run dev
```

Build for production:
```bash
npm run build
```
