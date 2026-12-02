"""Argumentos del orquestador y detección de fallos."""

import argparse

import pytest
from main import PROVIDERS, _has_credentials, _parse_providers


def test_all_devuelve_todos_en_orden():
    assert _parse_providers("all") == list(PROVIDERS)


def test_global_pharma_corre_despues_de_mediven_y_provefarma():
    orden = list(PROVIDERS)
    assert orden.index("global_pharma") > orden.index("mediven")
    assert orden.index("global_pharma") > orden.index("provefarma")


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
