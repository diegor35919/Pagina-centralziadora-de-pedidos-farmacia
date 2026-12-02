"""
Cotizador B2B - Farmacia
========================
Master ETL Orchestrator.
Executes distributor scrapers sequentially or selectively, normalizes data,
and synchronizes catalogs into Supabase PostgreSQL.

Usage:
    python main.py                     # Runs all configured providers
    python main.py --provider mediven  # Runs only Mediven
    python main.py --provider global_pharma
    python main.py --no-db             # Dry-run without database sync
"""

import argparse
import asyncio
import os
import sys
import time
from datetime import datetime

from dotenv import load_dotenv

# Asegurar que el path del proyecto esté disponible
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from core.base_scraper import BaseScraper
from core.database import get_supabase_client
from providers import (
    GavaScraper,
    GlobalPharmaScraper,
    MedivenScraper,
    MidnScraper,
    ProvefarmaScraper,
)

# Orden importante: Global Pharma resuelve sus EAN usando los barcodes que ya
# publicaron los proveedores con EAN real (Mediven, Provefarma), por eso va después.
PROVIDERS: dict[str, type[BaseScraper]] = {
    "mediven": MedivenScraper,
    "provefarma": ProvefarmaScraper,
    "global_pharma": GlobalPharmaScraper,
    "gava": GavaScraper,
    "midn": MidnScraper,
}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Orquestador ETL para Cotizador de Farmacias"
    )
    parser.add_argument(
        "--provider",
        choices=["all", *list(PROVIDERS.keys())],
        default="all",
        help="Distribuidor a sincronizar (por defecto: all)",
    )
    parser.add_argument(
        "--no-db",
        action="store_true",
        help="Modo simulación / dry-run: extrae y normaliza sin escribir en Supabase",
    )
    parser.add_argument(
        "--chunk-size",
        type=int,
        default=500,
        help="Tamaño del lote para upserts en Supabase (por defecto: 500)",
    )
    parser.add_argument(
        "--trace",
        action="store_true",
        help="Habilita Playwright trace viewer para debugging visual",
    )
    return parser.parse_args()


async def run_orchestrator() -> None:
    args = parse_args()

    if args.trace:
        os.environ["PWDEBUG_TRACE"] = "1"

    load_dotenv()
    etl_env = os.path.join(os.path.dirname(__file__), ".env")
    if os.path.exists(etl_env):
        load_dotenv(etl_env)

    print("=" * 70)
    print("  FARMACIA PEDIDOS | Orquestador ETL de Distribuidores B2B")
    print(f"  Inicio: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print(f"  Objetivo: {args.provider.upper()}")
    print("=" * 70)

    supabase_client = None
    if not args.no_db:
        try:
            supabase_client = get_supabase_client()
            print("[Orquestador] 🔌 Conexión con Supabase establecida.")
        except Exception as e:  # noqa: BLE001
            print(f"[Orquestador] ⚠️ No se pudo inicializar Supabase: {e}")
            print("[Orquestador] ℹ️ Continuando en modo dry-run (--no-db)...")

    selected_keys = (
        list(PROVIDERS.keys()) if args.provider == "all" else [args.provider]
    )

    summary_results: list[dict] = []
    total_start = time.perf_counter()

    for key in selected_keys:
        scraper_cls = PROVIDERS[key]
        scraper_instance = scraper_cls()

        t0 = time.perf_counter()
        try:
            df = await scraper_instance.run(
                supabase=supabase_client,
                chunk_size=args.chunk_size,
            )
            elapsed = time.perf_counter() - t0
            summary_results.append(
                {
                    "provider": scraper_instance.provider_name,
                    "id": scraper_instance.provider_id,
                    "items": len(df),
                    "status": "OK" if len(df) > 0 else "SIN DATOS / OMITIDO",
                    "time_sec": round(elapsed, 2),
                }
            )
        except Exception as e:  # noqa: BLE001
            elapsed = time.perf_counter() - t0
            print(
                f"[Orquestador] ❌ Error ejecutando scraper {scraper_instance.provider_name}: {e}"
            )
            summary_results.append(
                {
                    "provider": scraper_instance.provider_name,
                    "id": scraper_instance.provider_id,
                    "items": 0,
                    "status": f"ERROR: {e}",
                    "time_sec": round(elapsed, 2),
                }
            )

    total_time = time.perf_counter() - total_start

    print("\n" + "=" * 70)
    print("  RESUMEN DE EJECUCIÓN ETL")
    print("=" * 70)
    print(
        f"{'Proveedor':<18} | {'ID':<3} | {'Productos':<10} | {'Estado':<20} | {'Tiempo':<8}"
    )
    print("-" * 70)
    for r in summary_results:
        print(
            f"{r['provider']:<18} | {r['id']:<3} | {r['items']:<10} | {r['status']:<20} | {r['time_sec']}s"
        )
    print("=" * 70)
    print(f"Tiempo total: {round(total_time, 2)} segundos.")


if __name__ == "__main__":
    asyncio.run(run_orchestrator())
