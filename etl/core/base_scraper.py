"""
Base class defining the contract and lifecycle for all distributor scrapers.
"""

from abc import ABC, abstractmethod
from typing import Any

import pandas as pd
from supabase import Client

from .database import batch_upsert_products, ensure_provider_exists
from .normalizer import normalize_products_dataframe


class BaseScraper(ABC):
    """
    Clase base para la implementación de scrapers/extractores de distribuidores farmacéuticos.
    Define el ciclo de vida ETL estándar:
    1. Extracción (portal web Playwright o REST API directa)
    2. Transformación (normalización y limpieza con Pandas)
    3. Carga (upsert por lotes en Supabase)
    """

    def __init__(
        self,
        provider_id: int,
        provider_name: str,
        portal_url: str,
        barcode_prefix: str = "",
    ):
        self.provider_id = provider_id
        self.provider_name = provider_name
        self.portal_url = portal_url
        self.barcode_prefix = barcode_prefix
        # Cliente Supabase disponible durante extract() (None en modo --no-db).
        self.supabase: Client | None = None

    @abstractmethod
    async def extract(self) -> list[dict[str, Any]]:
        """
        Método obligatorio que implementa la extracción específica del distribuidor.
        Debe retornar una lista de diccionarios con los campos crudos del catálogo.
        """
        raise NotImplementedError

    async def run(
        self,
        supabase: Client | None = None,
        chunk_size: int = 500,
    ) -> pd.DataFrame:
        """
        Ejecuta el ciclo de vida ETL completo:
        Extrae datos -> Normaliza con Pandas -> Carga en Supabase (si el cliente está presente).
        """
        print(f"\n[{self.provider_name}] 🚀 Iniciando pipeline ETL...")

        self.supabase = supabase
        raw_records = await self.extract()
        if not raw_records:
            print(
                f"[{self.provider_name}] ⚠️ No se obtuvieron registros durante la extracción."
            )
            return pd.DataFrame()

        print(
            f"[{self.provider_name}] 📦 Registros brutos extraídos: {len(raw_records)}"
        )

        df = normalize_products_dataframe(
            raw_records, barcode_prefix=self.barcode_prefix
        )
        print(
            f"[{self.provider_name}] 🧹 Catálogo limpio y validado: {len(df)} productos."
        )

        if supabase and not df.empty:
            ensure_provider_exists(
                supabase=supabase,
                provider_id=self.provider_id,
                provider_name=self.provider_name,
                portal_url=self.portal_url,
            )
            batch_upsert_products(
                supabase=supabase,
                df=df,
                provider_id=self.provider_id,
                chunk_size=chunk_size,
            )

        return df
