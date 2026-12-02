"""
Database operations for the farmaciaPedidos ETL pipeline using Supabase / PostgreSQL.
"""

import os
from datetime import UTC, datetime
from typing import Any

import pandas as pd
from dotenv import load_dotenv
from supabase import Client, create_client


def get_supabase_client(env_path: str | None = None) -> Client:
    """
    Inicializa y retorna un cliente autenticado de Supabase.
    Busca variables en os.environ o carga archivos .env.
    """
    load_dotenv(override=False)

    if env_path and os.path.exists(env_path):
        load_dotenv(env_path, override=False)
    else:
        # Fallback a ubicación estándar en etl/.env o root .env
        default_etl_env = os.path.join(
            os.path.dirname(os.path.dirname(__file__)), ".env"
        )
        if os.path.exists(default_etl_env):
            load_dotenv(default_etl_env, override=False)

    supabase_url: str = os.getenv("SUPABASE_URL", "") or os.getenv(
        "NEXT_PUBLIC_SUPABASE_URL", ""
    )
    supabase_key: str = (
        os.getenv("SUPABASE_KEY", "")
        or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")
        or os.getenv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "")
    )

    if not supabase_url or not supabase_key:
        raise ValueError(
            "SUPABASE_URL y SUPABASE_KEY deben estar definidos en las variables de entorno."
        )

    return create_client(supabase_url, supabase_key)


def ensure_provider_exists(
    supabase: Client,
    provider_id: int,
    provider_name: str,
    portal_url: str,
) -> None:
    """
    Verifica si el proveedor existe en la tabla 'proveedores'. Si no, lo crea con su ID explícito.
    """
    try:
        res = (
            supabase.table("proveedores")
            .select("id_proveedor")
            .eq("id_proveedor", provider_id)
            .execute()
        )
        if not res.data:
            print(
                f"[Database] ℹ️ Registrando proveedor '{provider_name}' (ID: {provider_id})..."
            )
            supabase.table("proveedores").upsert(
                {
                    "id_proveedor": provider_id,
                    "nombre": provider_name,
                    "url_portal": portal_url,
                },
                on_conflict="id_proveedor",
            ).execute()
    except Exception as e:  # noqa: BLE001
        print(
            f"[Database] ⚠️ Advertencia al verificar/registrar proveedor {provider_name}: {e}"
        )


def batch_upsert_products(
    supabase: Client,
    df: pd.DataFrame,
    provider_id: int,
    chunk_size: int = 500,
) -> dict[str, Any]:
    """
    Ejecuta el upsert en 2 etapas:
    1. Catálogo maestro 'productos' (barcode, nombre_comercial) con ignore_duplicates=True.
    2. Tabla de relación 'producto_proveedor' (barcode, id_proveedor, precio_final, stock, fecha_actualizacion).

    Retorna estadísticas del proceso.
    """
    if df.empty:
        print("[Database] ⚠️ DataFrame vacío, no hay registros para sincronizar.")
        return {"productos_procesados": 0, "precios_procesados": 0, "status": "empty"}

    total_records = len(df)
    total_chunks = (total_records + chunk_size - 1) // chunk_size
    ahora_iso = datetime.now(UTC).isoformat()

    print(
        f"[Database] 📤 Procesando {total_records} productos en {total_chunks} lotes (chunk_size={chunk_size})..."
    )

    # 1. Catálogo maestro 'productos'
    productos_payload = df[["barcode", "nombre_comercial"]].to_dict(orient="records")
    p_afectados = 0
    for i in range(0, total_records, chunk_size):
        chunk = productos_payload[i : i + chunk_size]
        try:
            resp = (
                supabase.table("productos")
                .upsert(
                    chunk,
                    on_conflict="barcode",
                    ignore_duplicates=True,
                    returning="minimal",
                    count="exact",
                )
                .execute()
            )
            p_afectados += resp.count if resp.count is not None else len(chunk)
        except Exception as e:  # noqa: BLE001
            print(f"[Database] ⚠️ Error en lote 'productos' [{i}:{i + len(chunk)}]: {e}")

    # 2. Precios por proveedor 'producto_proveedor'
    pp_payload = [
        {
            "barcode": row["barcode"],
            "id_proveedor": provider_id,
            "precio_final": float(row["precio_final"]),
            "stock": int(row["stock"]),
            "fecha_actualizacion": ahora_iso,
        }
        for _, row in df.iterrows()
    ]

    pp_afectados = 0
    for i in range(0, total_records, chunk_size):
        chunk = pp_payload[i : i + chunk_size]
        try:
            resp2 = (
                supabase.table("producto_proveedor")
                .upsert(
                    chunk,
                    on_conflict="barcode,id_proveedor",
                    returning="minimal",
                    count="exact",
                )
                .execute()
            )
            pp_afectados += resp2.count if resp2.count is not None else len(chunk)
        except Exception as e:  # noqa: BLE001
            print(
                f"[Database] ⚠️ Error en lote 'producto_proveedor' [{i}:{i + len(chunk)}]: {e}"
            )

    print(
        f"[Database] ✅ Sincronización completada: {p_afectados} productos en catálogo maestro, "
        f"{pp_afectados} cotizaciones actualizadas."
    )

    return {
        "total_filas": total_records,
        "productos_procesados": p_afectados,
        "precios_procesados": pp_afectados,
        "status": "success",
    }


# ------------------------------------------------------------
# Mapeo EAN -> código interno por proveedor (tabla proveedor_codigo_ean)
# ------------------------------------------------------------
_PAGE = 1000


def _fetch_all(query_factory) -> list[dict[str, Any]]:
    """Pagina una consulta PostgREST (límite de 1000 filas por request)."""
    rows: list[dict[str, Any]] = []
    start = 0
    while True:
        batch = query_factory().range(start, start + _PAGE - 1).execute().data or []
        rows.extend(batch)
        if len(batch) < _PAGE:
            return rows
        start += _PAGE


def fetch_known_barcodes(supabase: Client, exclude_provider_id: int) -> set[str]:
    """
    EANs reales conocidos: los barcodes publicados por los demás proveedores
    (que sí exponen EAN en su catálogo).
    """
    rows = _fetch_all(
        lambda: (
            supabase.table("producto_proveedor")
            .select("barcode")
            .neq("id_proveedor", exclude_provider_id)
            .order("id")
        )
    )
    return {
        r["barcode"]
        for r in rows
        if r.get("barcode", "").isdigit() and len(r["barcode"]) >= 8
    }


def load_ean_map(supabase: Client, provider_id: int) -> list[dict[str, Any]]:
    """Retorna todas las filas de mapeo (barcode, codigo_proveedor, verificado_en) del proveedor."""
    return _fetch_all(
        lambda: (
            supabase.table("proveedor_codigo_ean")
            .select("barcode,codigo_proveedor,verificado_en")
            .eq("id_proveedor", provider_id)
            .order("barcode")
        )
    )


def save_ean_map(
    supabase: Client,
    provider_id: int,
    results: dict[str, str | None],
    chunk_size: int = 500,
) -> int:
    """Upsert de resultados de búsqueda inversa {barcode: codigo_proveedor | None}."""
    ahora_iso = datetime.now(UTC).isoformat()
    payload = [
        {
            "id_proveedor": provider_id,
            "barcode": barcode,
            "codigo_proveedor": codigo,
            "verificado_en": ahora_iso,
        }
        for barcode, codigo in results.items()
    ]
    saved = 0
    for i in range(0, len(payload), chunk_size):
        chunk = payload[i : i + chunk_size]
        try:
            supabase.table("proveedor_codigo_ean").upsert(
                chunk, on_conflict="id_proveedor,barcode", returning="minimal"
            ).execute()
            saved += len(chunk)
        except Exception as e:  # noqa: BLE001
            print(f"[Database] ⚠️ Error guardando mapeo EAN [{i}:{i + len(chunk)}]: {e}")
    return saved


def count_provider_prices(supabase: Client, provider_id: int) -> int:
    """Cantidad de precios cargados para un proveedor."""
    res = (
        supabase.table("producto_proveedor")
        .select("id", count="exact")
        .eq("id_proveedor", provider_id)
        .limit(1)
        .execute()
    )
    return res.count or 0


def purge_stale_prices(
    supabase: Client,
    provider_id: int,
    synced_before_iso: str,
    extracted_count: int,
    previous_count: int,
    min_ratio: float = 0.8,
) -> int:
    """
    Borra los precios del proveedor que no se actualizaron en la corrida actual
    (fecha_actualizacion < inicio de la sincronización): productos que el
    proveedor dejó de ofrecer.

    Protección: si la extracción trajo menos de `min_ratio` de los precios que
    había antes de la corrida, se asume una descarga incompleta y no se borra nada.
    """
    if previous_count and extracted_count < min_ratio * previous_count:
        print(
            f"[Database] ⚠️ Limpieza omitida: se extrajeron {extracted_count} precios y había "
            f"{previous_count} (< {int(min_ratio * 100)}%). Posible descarga incompleta."
        )
        return 0
    stale = _fetch_all(
        lambda: (
            supabase.table("producto_proveedor")
            .select("id")
            .eq("id_proveedor", provider_id)
            .lt("fecha_actualizacion", synced_before_iso)
            .order("id")
        )
    )
    ids = [r["id"] for r in stale]
    for i in range(0, len(ids), 200):
        supabase.table("producto_proveedor").delete().in_(
            "id", ids[i : i + 200]
        ).execute()
    if ids:
        print(
            f"[Database] 🧹 {len(ids)} precios obsoletos eliminados (ya no están en el catálogo del proveedor)."
        )
    return len(ids)
