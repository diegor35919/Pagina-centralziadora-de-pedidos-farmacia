"""
Cotizador B2B - Farmacia
==========================
Script ETL: Extracción de datos desde portal B2B de Mediven,
limpieza con Pandas e ingesta (Upsert) en Supabase.

Uso:
    pip install -r requirements.txt
    playwright install chromium
    cp .env.example .env   # y rellena tus credenciales
    python scraper_mediven.py

Nota: Este script utiliza Playwright en modo headless para autenticarse
en el portal B2B y extraer la lista de productos/precios. Si el portal
expone endpoints JSON (XHR), se los intercepta directamente; de lo
contrario se realiza scraping visual de la tabla HTML.
"""

import asyncio
import json
import os
import re
from datetime import datetime
from typing import Optional

import pandas as pd
from dotenv import load_dotenv
from playwright.async_api import (
    APIResponse,
    BrowserContext,
    Page,
    Playwright,
    async_playwright,
)
from supabase import Client, create_client

# ---------------------------------------------------------------------------
# Configuración
# ---------------------------------------------------------------------------
load_dotenv()

SUPABASE_URL: str = os.environ["SUPABASE_URL"]
SUPABASE_KEY: str = os.environ["SUPABASE_KEY"]
MEDIVEN_EMAIL: str = os.environ["MEDIVEN_EMAIL"]
MEDIVEN_PASSWORD: str = os.environ["MEDIVEN_PASSWORD"]
PROVEEDOR_ID: int = int(os.getenv("MEDIVEN_PROVEEDOR_ID", "1"))

PORTAL_URL = "https://b2b.mediven.cl"
LOGIN_URL = f"{PORTAL_URL}/login"
PRODUCTOS_URL = f"{PORTAL_URL}/productos"

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def clean_price(raw: str | float | int) -> float:
    """Convierte strings tipo '$1.234,56' o '1234.56' a float."""
    if isinstance(raw, (int, float)):
        return float(raw)
    cleaned = re.sub(r"[^\d,.]", "", str(raw))
    # Formato chileno: 1.234,56 → 1234.56
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", ".")
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def clean_stock(raw: str | int) -> int:
    """Extrae el entero de stock desde distintos formatos."""
    if isinstance(raw, int):
        return raw
    digits = re.sub(r"[^\d]", "", str(raw))
    return int(digits) if digits else 0


# ---------------------------------------------------------------------------
# Fase 1a: Autenticación en el portal
# ---------------------------------------------------------------------------

async def login(page: Page) -> bool:
    """
    Realiza el login en el portal B2B de Mediven.
    Retorna True si el login fue exitoso.
    """
    print(f"[ETL] Navegando a {LOGIN_URL} …")
    await page.goto(LOGIN_URL, wait_until="networkidle")

    # Espera que el formulario de login esté disponible
    await page.wait_for_selector("input[type='email'], input[name='email'], input[name='username']", timeout=15_000)

    # Ingresa credenciales (los selectores pueden variar según el portal real)
    email_input = page.locator(
        "input[type='email'], input[name='email'], input[name='username'], input[placeholder*='correo' i], input[placeholder*='email' i]"
    ).first
    password_input = page.locator(
        "input[type='password']"
    ).first

    await email_input.fill(MEDIVEN_EMAIL)
    await password_input.fill(MEDIVEN_PASSWORD)

    # Click en el botón de submit
    submit_btn = page.locator(
        "button[type='submit'], input[type='submit'], button:has-text('Iniciar'), button:has-text('Login'), button:has-text('Entrar')"
    ).first
    await submit_btn.click()

    # Espera redirección post-login
    try:
        await page.wait_for_url(lambda url: "login" not in url.lower(), timeout=15_000)
        print("[ETL] ✅ Login exitoso.")
        return True
    except Exception:
        print("[ETL] ⚠️  No se pudo confirmar el login (puede ser que ya esté autenticado).")
        return False


# ---------------------------------------------------------------------------
# Fase 1b: Intercepción XHR o scraping HTML de la tabla de productos
# ---------------------------------------------------------------------------

async def extract_products_xhr(page: Page) -> Optional[list[dict]]:
    """
    Intenta interceptar la respuesta JSON del endpoint de productos.
    Retorna una lista de dicts o None si no se detecta endpoint JSON.
    """
    captured_data: list[dict] = []

    async def handle_response(response: APIResponse):
        content_type = response.headers.get("content-type", "")
        if "json" in content_type and any(
            kw in response.url.lower() for kw in ["product", "catalog", "precio", "articul"]
        ):
            try:
                body = await response.json()
                # Soporta respuestas tipo: lista directa o {data: [...]}
                items = body if isinstance(body, list) else body.get("data", body.get("items", []))
                if isinstance(items, list) and len(items) > 0:
                    captured_data.extend(items)
                    print(f"[ETL] 📦 Interceptados {len(items)} productos via XHR de {response.url}")
            except Exception:
                pass

    page.on("response", handle_response)
    await page.goto(PRODUCTOS_URL, wait_until="networkidle")
    await page.wait_for_timeout(3_000)  # Espera requests adicionales
    page.remove_listener("response", handle_response)

    return captured_data if captured_data else None


async def extract_products_html(page: Page) -> list[dict]:
    """
    Realiza scraping visual de la tabla HTML de productos.
    Extrae columnas Barcode, Descripción, Precio y Stock.
    """
    print("[ETL] Extrayendo tabla HTML de productos …")
    await page.goto(PRODUCTOS_URL, wait_until="networkidle")

    # Espera a que la tabla cargue
    await page.wait_for_selector("table", timeout=20_000)

    rows = await page.query_selector_all("table tbody tr")
    records: list[dict] = []

    for row in rows:
        cells = await row.query_selector_all("td")
        if len(cells) < 4:
            continue
        texts = [await c.inner_text() for c in cells]

        # Heurística: buscar la columna que parece un barcode (solo dígitos, 8-14 chars)
        barcode_col = next(
            (i for i, t in enumerate(texts) if re.match(r"^\d{8,14}$", t.strip())),
            0,
        )
        desc_col = barcode_col + 1 if barcode_col + 1 < len(texts) else 1
        price_col = next(
            (i for i, t in enumerate(texts) if re.search(r"[\d.,]+", t) and i != barcode_col),
            barcode_col + 2,
        )
        stock_col = price_col + 1 if price_col + 1 < len(texts) else price_col

        records.append({
            "Barcode":      texts[barcode_col].strip(),
            "Descripcion":  texts[desc_col].strip(),
            "Precio":       texts[price_col].strip(),
            "Stock":        texts[stock_col].strip() if stock_col < len(texts) else "0",
        })

    print(f"[ETL] 📋 Extraídas {len(records)} filas de la tabla HTML.")
    return records


# ---------------------------------------------------------------------------
# Fase 1c: Generación de datos simulados (para pruebas sin portal real)
# ---------------------------------------------------------------------------

def generate_mock_data() -> list[dict]:
    """
    Genera datos de prueba cuando no hay acceso al portal real.
    Se activa si MEDIVEN_EMAIL contiene 'demo' o la variable MOCK_DATA=1.
    """
    print("[ETL] ⚡ Modo MOCK activado — generando datos de prueba …")
    return [
        {"Barcode": "7801234567890", "Descripcion": "Paracetamol 500mg Comprimidos x20",   "Precio": "1250.00", "Stock": "150"},
        {"Barcode": "7809123456789", "Descripcion": "Ibuprofeno 400mg Comprimidos x30",    "Precio": "3490.00", "Stock": "80"},
        {"Barcode": "7801357924680", "Descripcion": "Amoxicilina 500mg Cápsulas x21",      "Precio": "5800.00", "Stock": "45"},
        {"Barcode": "7807654321098", "Descripcion": "Loratadina 10mg Comprimidos x10",     "Precio": "2100.00", "Stock": "200"},
        {"Barcode": "7802468013579", "Descripcion": "Omeprazol 20mg Cápsulas x28",         "Precio": "3200.00", "Stock": "60"},
        {"Barcode": "7800112233445", "Descripcion": "Atorvastatina 20mg Comprimidos x30",  "Precio": "4750.00", "Stock": "120"},
        {"Barcode": "7806655443322", "Descripcion": "Metformina 850mg Comprimidos x60",    "Precio": "2890.00", "Stock": "95"},
        {"Barcode": "7801122334456", "Descripcion": "Enalapril 10mg Comprimidos x30",      "Precio": "1980.00", "Stock": "175"},
    ]


# ---------------------------------------------------------------------------
# Fase 1d: Limpieza con Pandas
# ---------------------------------------------------------------------------

def normalize_raw_records(raw: list[dict]) -> pd.DataFrame:
    """
    Recibe la lista cruda (de XHR o HTML) y la normaliza:
    - Detecta automáticamente las columnas barcode, nombre, precio, stock.
    - Limpia tipos de datos.
    - Elimina filas inválidas.
    """
    if not raw:
        return pd.DataFrame(columns=["barcode", "nombre_comercial", "precio_final", "stock"])

    df = pd.DataFrame(raw)

    # Mapeo flexible de columnas (el portal puede usar distintos nombres)
    col_map = {
        "barcode":         ["barcode", "ean", "codigo_barras", "code", "codigobarras", "Barcode"],
        "nombre_comercial":["descripcion", "description", "nombre", "name", "producto", "Descripcion", "Descripción"],
        "precio_final":    ["precio", "price", "precio_final", "valor", "Precio", "PrecioFinal"],
        "stock":           ["stock", "disponible", "inventario", "cantidad", "Stock", "Cantidad"],
    }

    rename = {}
    for canonical, candidates in col_map.items():
        for c in candidates:
            if c in df.columns:
                rename[c] = canonical
                break

    df.rename(columns=rename, inplace=True)

    # Asegura que existan todas las columnas necesarias
    for col in ["barcode", "nombre_comercial", "precio_final", "stock"]:
        if col not in df.columns:
            df[col] = None

    df = df[["barcode", "nombre_comercial", "precio_final", "stock"]].copy()

    # Limpieza
    df["barcode"] = df["barcode"].astype(str).str.strip()
    df["nombre_comercial"] = df["nombre_comercial"].astype(str).str.strip()
    df["precio_final"] = df["precio_final"].apply(clean_price)
    df["stock"] = df["stock"].apply(clean_stock)

    # Elimina filas sin barcode válido o con precio 0
    df = df[df["barcode"].str.match(r"^\d{8,14}$")]
    df = df[df["precio_final"] > 0]
    df.drop_duplicates(subset=["barcode"], keep="last", inplace=True)
    df.reset_index(drop=True, inplace=True)

    print(f"[ETL] 🧹 DataFrame limpio: {len(df)} productos válidos.")
    return df


# ---------------------------------------------------------------------------
# Fase 1e: Upsert en Supabase
# ---------------------------------------------------------------------------

def upsert_to_supabase(df: pd.DataFrame, supabase: Client) -> None:
    """
    Realiza el upsert masivo en dos tablas:
    1. productos       → ON CONFLICT (barcode) DO NOTHING
    2. producto_proveedor → ON CONFLICT (barcode, id_proveedor) DO UPDATE
    """
    if df.empty:
        print("[ETL] ⚠️  DataFrame vacío, no hay datos para insertar.")
        return

    # --- 1. Upsert en tabla 'productos' ---
    productos_payload = df[["barcode", "nombre_comercial"]].to_dict(orient="records")
    print(f"[ETL] 📤 Insertando/actualizando {len(productos_payload)} productos …")

    resp = (
        supabase.table("productos")
        .upsert(productos_payload, on_conflict="barcode", ignore_duplicates=True)
        .execute()
    )
    print(f"[ETL] ✅ Tabla 'productos' → {len(resp.data or [])} filas afectadas.")

    # --- 2. Upsert en tabla 'producto_proveedor' ---
    ahora = datetime.utcnow().isoformat()
    pp_payload = [
        {
            "barcode":            row["barcode"],
            "id_proveedor":       PROVEEDOR_ID,
            "precio_final":       row["precio_final"],
            "stock":              row["stock"],
            "fecha_actualizacion": ahora,
        }
        for _, row in df.iterrows()
    ]

    print(f"[ETL] 📤 Upserting {len(pp_payload)} precios en producto_proveedor …")
    resp2 = (
        supabase.table("producto_proveedor")
        .upsert(
            pp_payload,
            on_conflict="barcode,id_proveedor",
        )
        .execute()
    )
    print(f"[ETL] ✅ Tabla 'producto_proveedor' → {len(resp2.data or [])} filas afectadas.")


# ---------------------------------------------------------------------------
# Entry point principal
# ---------------------------------------------------------------------------

async def main() -> None:
    """Orquesta todo el flujo ETL."""
    print("=" * 60)
    print("  Cotizador B2B - Farmacia | ETL Mediven")
    print(f"  Inicio: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print("=" * 60)

    # Inicializar cliente Supabase
    supabase: Client = create_client(SUPABASE_URL, SUPABASE_KEY)
    print(f"[ETL] 🔌 Supabase conectado → {SUPABASE_URL}")

    use_mock = os.getenv("MOCK_DATA", "0") == "1" or "demo" in MEDIVEN_EMAIL.lower()

    if use_mock:
        raw_data = generate_mock_data()
        df = normalize_raw_records(raw_data)
    else:
        async with async_playwright() as playwright:
            browser = await playwright.chromium.launch(headless=True)
            context: BrowserContext = await browser.new_context(
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/120.0.0.0 Safari/537.36"
                )
            )
            page: Page = await context.new_page()

            # Login
            await login(page)

            # Intentar extracción XHR primero
            raw_data = await extract_products_xhr(page)

            if not raw_data:
                print("[ETL] XHR sin datos — intentando scraping HTML …")
                raw_data = await extract_products_html(page)

            await browser.close()

        # Normalizar y limpiar con Pandas
        df = normalize_raw_records(raw_data)

    # Upsert en Supabase
    upsert_to_supabase(df, supabase)

    print("=" * 60)
    print(f"  Fin: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print("  ETL completado exitosamente ✅")
    print("=" * 60)


if __name__ == "__main__":
    asyncio.run(main())
