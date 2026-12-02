"""
MIDN — Droguería Ñuñoa (www.midn.cl, Magento 2).

DESACTIVADO: no intenta iniciar sesión.
- La cuenta de empresa figura bloqueada ("comuníquese con su ejecutivo de ventas").
- El login usa reCAPTCHA v3 y, tras un intento fallido, muestra un desafío
  reCAPTCHA que no se debe automatizar.

Cuando la droguería reactive la cuenta, lo ideal es pedir un catálogo exportable
(Excel o API para clientes) en vez de automatizar el portal. Mientras tanto este
scraper se omite siempre, para no arriesgar bloqueos por intentos de login.
"""

import os
from typing import Any

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper


class MidnScraper(BaseScraper):
    """MIDN (id_proveedor = 5): pendiente, se omite sin intentar login."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("MIDN_PROVEEDOR_ID", "5")),
            provider_name="MIDN",
            portal_url="https://www.midn.cl",
            barcode_prefix="",
        )
        # Sin credenciales a propósito: main.py lo marca como OMITIDO.
        self.user = ""
        self.password = ""

    async def extract(self) -> list[dict[str, Any]]:
        print(
            f"[{self.provider_name}] ℹ️ Desactivado (cuenta bloqueada y reCAPTCHA). Omitiendo."
        )
        return []
