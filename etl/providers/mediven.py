"""
Mediven B2B Scraper implementation.

Usa la API del portal B2B v4 (https://b2b.mediven.cl:8387), la misma que usa
el navegador:

1. POST {API}/B2BAuthService.Login   body [usuario, contraseña, rol=0 (Cliente)]
   -> JwtToken + IdSuc (sucursal del cliente)
2. POST {API}/B2BService/GetInventario  body [IdSuc]  header Bearer <token>
   -> catálogo completo con los precios de ESTE cliente (incluye descuentos)

La API antigua pública (puerto 8890, GetOrderInventory) no se usa: entrega
precios de lista que difieren de los del cliente (~700 productos distintos)
y le faltan productos.
"""

import os
from typing import Any

import requests
import urllib3

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper

# El puerto 9389 de Mediven usa un certificado que no valida la cadena completa.
urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

ROL_CLIENTE = 0
# La API no informa stock: todo lo que aparece en el inventario se considera
# disponible. Se usa 100 (convención previa) para que el frontend no lo muestre
# como "Sin stock".
STOCK_DISPONIBLE = 100


class MedivenScraper(BaseScraper):
    """Extractor para el portal B2B de Mediven (id_proveedor = 1)."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("MEDIVEN_PROVEEDOR_ID", "1")),
            provider_name="Mediven",
            portal_url="https://b2b.mediven.cl:8387",
            barcode_prefix="",
        )
        self.user = os.getenv("MEDIVEN_USER", "").strip()
        self.password = os.getenv("MEDIVEN_PASSWORD", "").strip()
        self.api_base_url = os.getenv(
            "MEDIVEN_API_URL", "https://b2b.mediven.cl:9389/b2bv4ws/"
        )
        self.headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Origin": self.portal_url,
            "Referer": f"{self.portal_url}/",
        }

    def _post(
        self, session: requests.Session, service: str, body: list, timeout: int
    ) -> Any:
        resp = session.post(
            self.api_base_url + service,
            json=body,
            timeout=timeout,
            verify=False,  # nosec B501 - certificado del puerto 9389 de Mediven
        )
        resp.raise_for_status()
        data = resp.json()
        # Las respuestas vienen envueltas como {"result": [<payload>]}
        if (
            isinstance(data, dict)
            and isinstance(data.get("result"), list)
            and data["result"]
        ):
            return data["result"][0]
        return data

    def _login(self, session: requests.Session) -> int | None:
        """Autentica y deja el token en la sesión. Retorna el IdSuc o None si falla."""
        print(f"[{self.provider_name}] 🔑 Autenticando en API B2B v4...")
        info = self._post(
            session,
            "B2BAuthService.Login",
            [self.user, self.password, ROL_CLIENTE],
            timeout=30,
        )
        token = (info or {}).get("JwtToken") or ""
        if not token or int(info.get("IdCli", -1)) < 0:
            print(
                f"[{self.provider_name}] ❌ Login rechazado (IdCli={info.get('IdCli')}). "
                "Revisa MEDIVEN_USER / MEDIVEN_PASSWORD."
            )
            return None
        session.headers["Authorization"] = f"Bearer {token}"
        print(
            f"[{self.provider_name}] ✅ Sesión iniciada: {info.get('Sucursal')} (IdSuc={info.get('IdSuc')})."
        )
        return int(info["IdSuc"])

    async def extract(self) -> list[dict[str, Any]]:
        if not self.user or not self.password:
            print(
                f"[{self.provider_name}] ❌ Credenciales (MEDIVEN_USER / MEDIVEN_PASSWORD) no configuradas."
            )
            return []

        session = requests.Session()
        session.headers.update(self.headers)
        try:
            id_suc = self._login(session)
            if id_suc is None:
                return []

            print(f"[{self.provider_name}] 📥 Descargando inventario completo...")
            items = self._post(
                session, "B2BService/GetInventario", [id_suc], timeout=120
            )
        except (requests.RequestException, ValueError) as e:
            print(f"[{self.provider_name}] ❌ Error consultando la API: {e}")
            return []

        if not isinstance(items, list):
            print(
                f"[{self.provider_name}] ❌ Respuesta inesperada de GetInventario: {type(items).__name__}"
            )
            return []

        print(f"[{self.provider_name}] 📦 Inventario recibido: {len(items)} productos.")
        # Mapeo explícito a las columnas canónicas: el normalizador tomaría "Precio"
        # (lista) antes que "PrecioFinal" (con descuento) si se le pasan crudas.
        return [
            {
                "codigo": str(p.get("Barcode") or "").strip(),
                "nombre_producto": str(p.get("Descripcion") or "").strip(),
                "precio": p.get("PrecioFinal") or p.get("Precio") or 0,
                "stock": STOCK_DISPONIBLE,
            }
            for p in items
        ]


if __name__ == "__main__":
    import asyncio

    scraper = MedivenScraper()
    data = asyncio.run(scraper.extract())
    print(f"Total extraídos: {len(data)}")
