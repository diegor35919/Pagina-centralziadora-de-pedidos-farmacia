"""Plan de búsqueda inversa de EAN en Global Pharma."""

from datetime import UTC, datetime, timedelta

import pytest
from providers.global_pharma import GlobalPharmaScraper


@pytest.fixture
def scraper(monkeypatch):
    monkeypatch.setenv("GP_MAX_LOOKUPS", "5")
    monkeypatch.setenv("GP_RECHECK_DAYS", "30")
    return GlobalPharmaScraper()


def _hace(dias: int) -> str:
    return (datetime.now(UTC) - timedelta(days=dias)).isoformat()


def test_primero_los_nunca_consultados_y_luego_los_vencidos(scraper):
    known = {"A", "B", "C", "D"}
    mapeados = [
        {
            "barcode": "C",
            "codigo_proveedor": None,
            "verificado_en": _hace(40),
        },  # vencido
        {
            "barcode": "D",
            "codigo_proveedor": "123",
            "verificado_en": _hace(1),
        },  # reciente
    ]
    plan = scraper._plan_lookups(known, mapeados)
    assert plan == ["A", "B", "C"]


def test_respeta_el_maximo_por_corrida(scraper):
    known = {f"78000000000{i:02d}" for i in range(20)}
    assert len(scraper._plan_lookups(known, [])) == 5


def test_vencidos_mas_antiguos_primero(scraper):
    known = {"X", "Y"}
    mapeados = [
        {"barcode": "X", "codigo_proveedor": None, "verificado_en": _hace(35)},
        {"barcode": "Y", "codigo_proveedor": None, "verificado_en": _hace(90)},
    ]
    assert scraper._plan_lookups(known, mapeados) == ["Y", "X"]


def test_ignora_mapeos_de_ean_que_ya_no_existen(scraper):
    mapeados = [
        {"barcode": "VIEJO", "codigo_proveedor": None, "verificado_en": _hace(100)}
    ]
    assert scraper._plan_lookups({"NUEVO"}, mapeados) == ["NUEVO"]
