"""Mapeo de productos de Gava (Odoo) a registros del ETL."""

import pytest
from providers.gava import GavaScraper, registro_desde_combinacion

PRODUCTO = {
    "id": 4809,
    "name": " ASPIRINA FORTE 650MG X80 COMP ",
    "barcode": "7793640002543",
    "product_tmpl_id": [9978, "x"],
}


def test_registro_valido():
    comb = {"price": 3446.0, "free_qty": 395.0, "is_combination_possible": True}
    assert registro_desde_combinacion(PRODUCTO, comb) == {
        "codigo": "7793640002543",
        "nombre_producto": "ASPIRINA FORTE 650MG X80 COMP",
        "precio": 3446.0,
        "stock": 395,
    }


def test_sin_stock_queda_en_cero():
    assert (
        registro_desde_combinacion(PRODUCTO, {"price": 100, "free_qty": -2})["stock"]
        == 0
    )
    assert (
        registro_desde_combinacion(PRODUCTO, {"price": 100, "free_qty": None})["stock"]
        == 0
    )


def test_primer_ean_si_vienen_varios():
    prod = {**PRODUCTO, "barcode": "7800000000001 7800000000002"}
    assert (
        registro_desde_combinacion(prod, {"price": 1, "free_qty": 1})["codigo"]
        == "7800000000001"
    )


@pytest.mark.parametrize(
    "comb",
    [
        None,
        {},
        {"price": 0},
        {"price": "x"},
        {"price": 10, "is_combination_possible": False},
    ],
)
def test_descarta_sin_precio_o_no_disponible(comb):
    assert registro_desde_combinacion(PRODUCTO, comb) is None


def test_descarta_sin_ean_o_nombre():
    assert (
        registro_desde_combinacion({**PRODUCTO, "barcode": False}, {"price": 1}) is None
    )
    assert registro_desde_combinacion({**PRODUCTO, "name": ""}, {"price": 1}) is None


def test_credenciales_desde_gava_gmail(monkeypatch):
    monkeypatch.delenv("GAVA_USER", raising=False)
    monkeypatch.setenv("GAVA_GMAIL", " compras@ejemplo.cl ")
    monkeypatch.setenv("GAVA_PASSWORD", "x")
    assert GavaScraper().user == "compras@ejemplo.cl"
