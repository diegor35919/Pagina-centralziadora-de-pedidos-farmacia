"""Argumentos del orquestador y detección de fallos."""

import argparse

import pytest
from main import FUERA_DE_ALL, PROVIDERS, _has_credentials, _parse_providers


def test_all_devuelve_todos_en_orden_salvo_los_de_respaldo():
    assert _parse_providers("all") == [k for k in PROVIDERS if k not in FUERA_DE_ALL]
    assert "global_pharma_portal" not in _parse_providers("all")


def test_portal_de_global_pharma_se_puede_pedir_explicitamente():
    assert _parse_providers("global_pharma_portal") == ["global_pharma_portal"]


def test_varios_separados_por_coma():
    assert _parse_providers("mediven, provefarma") == ["mediven", "provefarma"]


def test_proveedor_desconocido_es_error():
    with pytest.raises(argparse.ArgumentTypeError):
        _parse_providers("mediven,inventado")


def test_sin_credenciales_no_es_fallo(monkeypatch):
    monkeypatch.delenv("GAVA_USER", raising=False)
    monkeypatch.delenv("GAVA_PASSWORD", raising=False)
    assert _has_credentials(PROVIDERS["gava"]()) is False


def test_con_credenciales(monkeypatch):
    monkeypatch.setenv("GAVA_USER", "u")
    monkeypatch.setenv("GAVA_PASSWORD", "p")
    assert _has_credentials(PROVIDERS["gava"]()) is True
