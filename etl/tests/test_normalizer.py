"""Limpieza de precios, stock y normalización del catálogo."""

import pytest
from core.normalizer import clean_price, clean_stock, normalize_products_dataframe


@pytest.mark.parametrize(
    ("raw", "esperado"),
    [
        ("$1.234", 1234.0),  # miles con punto (formato chileno)
        ("$ 1.410", 1410.0),
        ("1.234,56", 1234.56),  # miles con punto y decimales con coma
        ("12,5", 12.5),
        (1500, 1500.0),
        (99.9, 99.9),
        (None, 0.0),
        ("sin precio", 0.0),
        ("", 0.0),
    ],
)
def test_clean_price(raw, esperado):
    assert clean_price(raw) == esperado


@pytest.mark.parametrize(
    ("raw", "esperado"),
    [
        (25, 25),
        ("140", 140),
        ("Mas de 1000", 1000),
        ("NO", 0),
        ("", 0),
        (None, 0),
        ("disponible", 0),
    ],
)
def test_clean_stock(raw, esperado):
    assert clean_stock(raw) == esperado


def test_normaliza_columnas_de_distintos_proveedores():
    raw = [
        {
            "codigo": "7801234567890",
            "nombre_producto": "Paracetamol 500",
            "precio": "$1.250",
            "stock": "10",
        },
        {
            "Barcode": "7809999999999",
            "Descripcion": "Ibuprofeno 400",
            "Precio": 3490,
            "Stock": 5,
        },
    ]
    df = normalize_products_dataframe(raw)
    assert list(df.columns[:4]) == [
        "barcode",
        "nombre_comercial",
        "precio_final",
        "stock",
    ]
    fila = df.set_index("barcode").loc["7801234567890"]
    assert fila["nombre_comercial"] == "Paracetamol 500"
    assert fila["precio_final"] == 1250.0
    assert fila["stock"] == 10


def test_descarta_filas_invalidas():
    raw = [
        {"codigo": "", "nombre_producto": "Sin código", "precio": 100},
        {"codigo": "0", "nombre_producto": "Código cero", "precio": 100},
        {"codigo": "7801111111111", "nombre_producto": "Precio cero", "precio": 0},
        {"codigo": "7802222222222", "nombre_producto": "", "precio": 100},
        {"codigo": "7803333333333", "nombre_producto": "Válido", "precio": 100},
    ]
    df = normalize_products_dataframe(raw)
    assert df["barcode"].tolist() == ["7803333333333"]


def test_duplicados_conservan_el_precio_mas_bajo():
    raw = [
        {"codigo": "7801234567890", "nombre_producto": "A", "precio": 900},
        {"codigo": "7801234567890", "nombre_producto": "A", "precio": 700},
        {"codigo": "7801234567890", "nombre_producto": "A", "precio": 800},
    ]
    df = normalize_products_dataframe(raw)
    assert len(df) == 1
    assert df.iloc[0]["precio_final"] == 700


def test_prefijo_solo_para_codigos_internos_cortos():
    raw = [
        {"codigo": "12345", "nombre_producto": "Interno", "precio": 100},
        {"codigo": "7801234567890", "nombre_producto": "EAN", "precio": 100},
    ]
    df = normalize_products_dataframe(raw, barcode_prefix="PF")
    assert set(df["barcode"]) == {"PF-12345", "7801234567890"}


def test_lista_vacia_devuelve_dataframe_vacio_con_columnas():
    df = normalize_products_dataframe([])
    assert df.empty
    assert list(df.columns) == ["barcode", "nombre_comercial", "precio_final", "stock"]


def test_nombre_se_recorta_a_255():
    df = normalize_products_dataframe(
        [{"codigo": "7801234567890", "nombre_producto": "x" * 400, "precio": 1}]
    )
    assert len(df.iloc[0]["nombre_comercial"]) == 255
