
import hmac
import os
from contextlib import contextmanager
from decimal import Decimal
from typing import Literal
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from pydantic import BaseModel, Field
from fastapi import FastAPI, Header, HTTPException, Query


APP_NAME = os.getenv("APP_NAME", "Telegram Inventory")
DATABASE_URL = os.getenv("DATABASE_URL")
INVENTORY_API_TOKEN = os.getenv("INVENTORY_API_TOKEN")

app = FastAPI(title=APP_NAME, version="0.3.0")


# --------------------------------------------------
# Database connection
# --------------------------------------------------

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

    except psycopg.Error as exc:
        # Avoid printing connection strings or credentials.
        print(f"Database error type: {type(exc).__name__}")

        if (
            exc.sqlstate == "P0001"
            and "Insufficient stock" in str(exc)
        ):
            raise HTTPException(
                status_code=409,
                detail="Insufficient stock for this movement.",
            ) from exc

        if exc.sqlstate == "23505":
            raise HTTPException(
                status_code=409,
                detail="A record with this unique value already exists.",
            ) from exc

        raise HTTPException(
            status_code=503,
            detail="Database operation failed. Check server logs.",
        ) from exc

    except Exception as exc:
        print(f"Application error type: {type(exc).__name__}")
        raise HTTPException(
            status_code=503,
            detail="Database operation failed. Check server logs.",
        ) from exc


# --------------------------------------------------
# API token protection
# --------------------------------------------------

def require_api_token(
    x_inventory_token: str | None,
):
    if not INVENTORY_API_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="API token is not configured on the server.",
        )

    if (
        not x_inventory_token
        or not hmac.compare_digest(
            x_inventory_token,
            INVENTORY_API_TOKEN,
        )
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid or missing API token.",
        )


# --------------------------------------------------
# Request models
# --------------------------------------------------

class ProductCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=160)
    unit: str = Field(min_length=1, max_length=30)
    min_stock: Decimal = Field(
        default=Decimal("0"),
        ge=0,
        max_digits=14,
        decimal_places=3,
    )


class StockMovementCreate(BaseModel):
    product_id: UUID
    movement_type: Literal["stock_in", "stock_out"]
    quantity: Decimal = Field(
        gt=0,
        max_digits=14,
        decimal_places=3,
    )
    request_id: UUID
    note: str | None = Field(
        default=None,
        max_length=500,
    )


# --------------------------------------------------
# Basic health endpoints
# --------------------------------------------------

@app.get("/")
def root():
    return {
        "app": APP_NAME,
        "status": "ok",
        "docs": "/docs",
        "health": "/health",
        "database_health": "/db-health",
    }


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/db-health")
def db_health():
    with db_connection() as conn:
        conn.execute("SELECT 1").fetchone()

    return {
        "status": "ok",
        "database_connected": True,
    }


# --------------------------------------------------
# Database schema inspection
# --------------------------------------------------

@app.get("/schema-check")
def schema_check(
    x_inventory_token: str | None = Header(
        default=None,
        alias="X-Inventory-Token",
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


# --------------------------------------------------
# List products and current balances
# --------------------------------------------------

@app.get("/products")
def list_products(
    active_only: bool = True,
    x_inventory_token: str | None = Header(
        default=None,
        alias="X-Inventory-Token",
    ),
):
    require_api_token(x_inventory_token)

    with db_connection() as conn:
        rows = conn.execute(
            """
            SELECT
                product_id,
                sku,
                name,
                unit,
                min_stock,
                is_active,
                balance,
                low_stock
            FROM public.inventory_balances
            WHERE (%s = FALSE OR is_active = TRUE)
            ORDER BY name
            """,
            (active_only,),
        ).fetchall()

    return {"items": rows}


# --------------------------------------------------
# Create a product
# --------------------------------------------------

@app.post("/products", status_code=201)
def create_product(
    product: ProductCreate,
    x_inventory_token: str | None = Header(
        default=None,
        alias="X-Inventory-Token",
    ),
):
    require_api_token(x_inventory_token)

    sku = product.sku.strip().upper()
    name = product.name.strip()
    unit = product.unit.strip()

    if not sku or not name or not unit:
        raise HTTPException(
            status_code=422,
            detail="SKU, name, and unit cannot be blank.",
        )

    with db_connection() as conn:
        existing = conn.execute(
            """
            SELECT id
            FROM public.products
            WHERE UPPER(sku) = %s
            """,
            (sku,),
        ).fetchone()

        if existing:
            raise HTTPException(
                status_code=409,
                detail="A product with this SKU already exists.",
            )

        row = conn.execute(
            """
            INSERT INTO public.products (
                sku,
                name,
                unit,
                min_stock
            )
            VALUES (%s, %s, %s, %s)
            RETURNING
                id,
                sku,
                name,
                unit,
                min_stock,
                is_active,
                created_at
            """,
            (
                sku,
                name,
                unit,
                product.min_stock,
            ),
        ).fetchone()

    return {"item": row}


# --------------------------------------------------
# Record stock-in or stock-out
# --------------------------------------------------

@app.post("/movements")
def create_stock_movement(
    movement: StockMovementCreate,
    x_inventory_token: str | None = Header(
        default=None,
        alias="X-Inventory-Token",
    ),
):
    require_api_token(x_inventory_token)

    quantity_delta = (
        movement.quantity
        if movement.movement_type == "stock_in"
        else -movement.quantity
    )

    note = movement.note.strip() if movement.note else None

    with db_connection() as conn:
        # Serialize requests that share the same request ID.
        conn.execute(
            """
            SELECT pg_advisory_xact_lock(
                hashtextextended(%s, 0)
            )
            """,
            (str(movement.request_id),),
        )

        # An identical retry returns the original movement.
        existing = conn.execute(
            """
            SELECT
                id,
                product_id,
                movement_type,
                quantity_delta,
                note,
                request_id,
                created_at
            FROM public.stock_movements
            WHERE request_id = %s
            """,
            (movement.request_id,),
        ).fetchone()

        if existing:
            same_request = (
                existing["product_id"] == movement.product_id
                and existing["movement_type"] == movement.movement_type
                and existing["quantity_delta"] == quantity_delta
                and existing["note"] == note
            )

            if not same_request:
                raise HTTPException(
                    status_code=409,
                    detail=(
                        "This request ID was already used "
                        "for a different movement."
                    ),
                )

            return {
                "status": "ok",
                "duplicate": True,
                "movement": existing,
            }

        # Only active products can receive new movements.
        product = conn.execute(
            """
            SELECT id
            FROM public.products
            WHERE id = %s
              AND is_active = TRUE
            """,
            (movement.product_id,),
        ).fetchone()

        if not product:
            raise HTTPException(
                status_code=404,
                detail="Active product not found.",
            )

        # The database trigger validates stock balance.
        row = conn.execute(
            """
            INSERT INTO public.stock_movements (
                product_id,
                movement_type,
                quantity_delta,
                note,
                request_id
            )
            VALUES (%s, %s, %s, %s, %s)
            RETURNING
                id,
                product_id,
                movement_type,
                quantity_delta,
                note,
                request_id,
                created_at
            """,
            (
                movement.product_id,
                movement.movement_type,
                quantity_delta,
                note,
                movement.request_id,
            ),
        ).fetchone()

    return {
        "status": "ok",
        "duplicate": False,
        "movement": row,
    }


# --------------------------------------------------
# Movement history
# --------------------------------------------------

@app.get("/movements")
def list_movements(
    limit: int = Query(default=50, ge=1, le=200),
    product_id: UUID | None = None,
    x_inventory_token: str | None = Header(
        default=None,
        alias="X-Inventory-Token",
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
                m.request_id,
                m.created_at
            FROM public.stock_movements AS m
            JOIN public.products AS p
              ON p.id = m.product_id
            WHERE (
                %s::uuid IS NULL
                OR m.product_id = %s::uuid
            )
            ORDER BY m.created_at DESC, m.id DESC
            LIMIT %s
            """,
            (product_id, product_id, limit),
        ).fetchall()

    return {"items": rows}
