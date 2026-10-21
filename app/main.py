
import hmac
import os
from contextlib import contextmanager

import psycopg
from psycopg.rows import dict_row
from fastapi import FastAPI, Header, HTTPException, Query

APP_NAME = os.getenv("APP_NAME", "Telegram Inventory")
DATABASE_URL = os.getenv("DATABASE_URL")
INVENTORY_API_TOKEN = os.getenv("INVENTORY_API_TOKEN")

app = FastAPI(title=APP_NAME, version="0.2.0")


@contextmanager
def db_connection():
    if not DATABASE_URL:
        raise HTTPException(
            status_code=503,
            detail="DATABASE_URL is not configured on the server.",
        )

    try:
        with psycopg.connect(
            DATABASE_URL,
            row_factory=dict_row,
            connect_timeout=10,
        ) as conn:
            yield conn
    except HTTPException:
        raise
    except Exception as exc:
        # The detailed error stays in the server logs.
        print(
    f"Database connection/operation error: "
    f"{type(exc).__name__}: {exc}"
)
        raise HTTPException(
            status_code=503,
            detail="Database operation failed. Check the server logs and connection settings.",
        ) from exc


def require_api_token(
    x_inventory_token: str | None = Header(default=None, alias="X-Inventory-Token"),
):
    if not INVENTORY_API_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="INVENTORY_API_TOKEN is not configured on the server.",
        )

    if not x_inventory_token or not hmac.compare_digest(
        x_inventory_token, INVENTORY_API_TOKEN
    ):
        raise HTTPException(status_code=401, detail="Invalid or missing API token.")


@app.get("/")
def home():
    return {
        "app": APP_NAME,
        "status": "running",
        "health_check": "/health",
        "database_check": "/db-health",
        "api_docs": "/docs",
    }


@app.get("/health")
def health():
    # Confirms that the web service is running, not that the database works.
    return {"status": "ok"}


@app.get("/db-health")
def db_health():
    # Does not return database credentials or other connection details.
    with db_connection() as conn:
        conn.execute("SELECT 1")

    return {"status": "ok", "database_connected": True}

@app.get("/schema-check")
def schema_check(
    x_inventory_token: str | None = Header(
        default=None, alias="X-Inventory-Token"
    ),
):
    require_api_token(x_inventory_token)

    with db_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                table_name,
                column_name,
                data_type,
                is_nullable
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name IN (
                  'products',
                  'approved_users',
                  'stock_movements',
                  'inventory_balances'
              )
            ORDER BY table_name, ordinal_position
            """
        ).fetchall()

    return {"columns": rows}

@app.get("/products")
def list_products(
    active_only: bool = True,
    x_inventory_token: str | None = Header(
        default=None, alias="X-Inventory-Token"
    ),
):
    require_api_token(x_inventory_token)

    with db_connection() as conn:
        rows = conn.execute(
            """
            SELECT product_id, sku, name, unit, min_stock,
                   is_active, balance, low_stock
            FROM public.inventory_balances
            WHERE (%s = FALSE OR is_active = TRUE)
            ORDER BY name
            """,
            (active_only,),
        ).fetchall()

    return {"items": rows}


@app.get("/movements")
def list_movements(
    limit: int = Query(default=50, ge=1, le=200),
    x_inventory_token: str | None = Header(
        default=None, alias="X-Inventory-Token"
    ),
):
    require_api_token(x_inventory_token)

    with db_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                m.id,
                m.product_id,
                p.sku,
                p.name AS product_name,
                p.unit,
                m.movement_type,
                m.quantity_delta,
                m.note,
                m.actor_telegram_id,
                m.request_id,
                m.created_at
            FROM public.stock_movements AS m
            JOIN public.products AS p ON p.id = m.product_id
            ORDER BY m.created_at DESC
            LIMIT %s
            """,
            (limit,),
        ).fetchall()

    return {"items": rows}
