"""Permite importar los módulos del ETL (core, providers, main) desde los tests."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
