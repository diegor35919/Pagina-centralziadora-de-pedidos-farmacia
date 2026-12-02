"""
Core module for ETL processes.
Contains base classes, database management, and data normalization tools.
"""

from .base_scraper import BaseScraper
from .database import batch_upsert_products, ensure_provider_exists, get_supabase_client
from .normalizer import clean_price, clean_stock, normalize_products_dataframe

__all__ = [
    "BaseScraper",
    "batch_upsert_products",
    "clean_price",
    "clean_stock",
    "ensure_provider_exists",
    "get_supabase_client",
    "normalize_products_dataframe",
]
