"""
Data cleaning and normalization utilities for pharmaceutical product catalogs.
"""

import re
from typing import Any

import pandas as pd


def clean_price(raw: Any) -> float:
    """
    Convierte strings de precios tipo '$1.234', '1.234,56', '$ 1.410' o enteros a float.
    Maneja formatos chilenos y estándar.
    """
    if raw is None:
        return 0.0
    if isinstance(raw, (int, float)):
        return float(raw)

    cleaned = re.sub(r"[^\d,.]", "", str(raw))
    if "," in cleaned and "." in cleaned:
        cleaned = cleaned.replace(".", "").replace(",", ".")
    elif "." in cleaned and "," not in cleaned:
        # Formato chileno con separador de miles: $ 1.410 -> 1410
        cleaned = cleaned.replace(".", "")
    elif "," in cleaned:
        cleaned = cleaned.replace(",", ".")

    try:
        return float(cleaned)
    except ValueError:
        return 0.0


def clean_stock(raw: Any) -> int:
    """
    Normaliza representaciones de stock a un entero (ej: 'Mas de 1000', 'NO', int, None).
    """
    if raw is None or raw == "" or str(raw).strip().upper() == "NO":
        return 0
    if isinstance(raw, (int, float)):
        try:
            return int(raw)
        except (ValueError, OverflowError):
            return 0

    raw_str = str(raw).strip()
    digits = re.sub(r"[^\d]", "", raw_str)
    if digits:
        return int(digits)

    if "MAS" in raw_str.upper():
        return 500

    return 0


def normalize_products_dataframe(
    raw: list[dict],
    barcode_prefix: str = "",
) -> pd.DataFrame:
    """
    Toma una lista de diccionarios crudos extraídos de un portal B2B,
    estandariza los nombres de columnas a la convención canónica del sistema,
    limpia formatos de precio y stock, elimina duplicados y descarta filas inválidas.

    Columnas canónicas resultantes:
    - barcode (str)
    - nombre_comercial (str)
    - precio_final (float)
    - stock (int)
    """
    canonical_cols = ["barcode", "nombre_comercial", "precio_final", "stock"]

    if not raw:
        return pd.DataFrame(columns=canonical_cols)

    df = pd.DataFrame(raw)

    # Mapeo de variantes de columnas a nombres canónicos
    col_map = {
        "barcode": ["codigo", "Barcode", "barcode", "ean", "code", "cod_barra"],
        "nombre_comercial": [
            "nombre_producto",
            "Descripcion",
            "descripcion",
            "nombre",
            "producto",
            "item",
        ],
        "precio_final": [
            "precio",
            "Precio_Final",
            "precio_final",
            "Precio",
            "valor",
            "neto",
        ],
        "stock": ["stock", "Stock", "disponible", "cantidad", "cant"],
    }

    rename_map = {}
    for canonical, candidates in col_map.items():
        for c in candidates:
            if c in df.columns:
                rename_map[c] = canonical
                break

    df = df.rename(columns=rename_map)

    # Asegurar que existan las columnas canónicas
    for col in canonical_cols:
        if col not in df.columns:
            df[col] = None

    # Tipado y limpieza
    df["barcode"] = df["barcode"].astype(str).str.strip()
    df["nombre_comercial"] = (
        df["nombre_comercial"].astype(str).str.strip().str.slice(0, 255)
    )
    df["precio_final"] = df["precio_final"].apply(clean_price)
    df["stock"] = df["stock"].apply(clean_stock)

    # Prefijo opcional para códigos internos cortos (ej. GP-1234)
    if barcode_prefix:
        short_mask = df["barcode"].str.match(r"^\d{1,7}$", na=False)
        if short_mask.any():
            df.loc[short_mask, "barcode"] = f"{barcode_prefix}-" + df.loc[
                short_mask, "barcode"
            ].astype(str)

    # Filtros de integridad de datos
    df = df[df["barcode"].str.len() > 0]
    df = df[~df["barcode"].isin(["None", "nan", "0"])]
    df = df[df["nombre_comercial"].str.len() > 0]
    df = df[~df["nombre_comercial"].isin(["None", "nan"])]
    df = df[df["precio_final"] > 0]

    # Ordenar y desduplicar por código de barra (priorizando precio menor)
    df = df.sort_values("precio_final", ascending=True)
    df = df.drop_duplicates(subset=["barcode"], keep="first")
    df = df.reset_index(drop=True)

    return df
