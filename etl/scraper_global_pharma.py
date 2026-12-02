"""
Cotizador B2B - Farmacia
========================
Script ETL: Extracción de datos desde portal B2B de Global Pharma,
limpieza y normalización con Pandas e ingesta (Upsert) por lotes en Supabase.

Compatible con ejecución directa:
    python scraper_global_pharma.py
"""

import asyncio
import os
import sys

from dotenv import load_dotenv

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from core.database import batch_upsert_products, get_supabase_client
from core.normalizer import clean_price, clean_stock, normalize_products_dataframe
from providers.global_pharma import GlobalPharmaScraper

__all__ = [
    "clean_price",
    "clean_stock",
    "main",
    "normalize_raw_records",
    "upsert_to_supabase",
]


def normalize_raw_records(raw: list[dict]):
    """Función de compatibilidad histórica."""
    return normalize_products_dataframe(raw, barcode_prefix="GP")


def upsert_to_supabase(df, supabase, chunk_size: int = 500):
    """Función de compatibilidad histórica."""
    prov_id = int(
        os.getenv("GLOBAL_PHARMA_PROVEEDOR_ID")
        or os.getenv("GLOBAL_FARMA_PROVEEDOR_ID")
        or "2"
    )
    return batch_upsert_products(
        supabase, df, provider_id=prov_id, chunk_size=chunk_size
    )


async def main() -> None:
    load_dotenv()
    env_path = os.path.join(os.path.dirname(__file__), ".env")
    if os.path.exists(env_path):
        load_dotenv(env_path)

    supabase = None
    try:
        supabase = get_supabase_client()
    except Exception as e:  # noqa: BLE001
        print(f"[Global Pharma] ⚠️ No se pudo inicializar Supabase: {e}")

    scraper = GlobalPharmaScraper()
    await scraper.run(supabase=supabase)


if __name__ == "__main__":
    asyncio.run(main())
