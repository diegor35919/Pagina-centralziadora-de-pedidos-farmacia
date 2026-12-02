"""
Gava (www.gava.cl) — tienda Odoo 18 (Odoo.sh).

Sin captcha ni Cloudflare: se usa la API JSON-RPC de Odoo con la cuenta de
cliente (usuario portal), sin navegador.

1. /web/database/list → nombre de la base (o GAVA_DB).
2. /web/session/authenticate (correo + contraseña) → cookie de sesión.
   Si falla, NO se reintenta (evita bloquear la cuenta).
3. product.product search_read (vendibles con EAN), en páginas de 500.
4. /website_sale/get_combination_info por producto → precio de cliente
   (el mismo que muestra la tienda) y stock disponible (free_qty).
   Pocas consultas en paralelo (GAVA_CONCURRENCY, por defecto 6).
"""

import asyncio
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import requests

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper

PAGINA = 500


def registro_desde_combinacion(
    producto: dict[str, Any], combinacion: dict[str, Any] | None
) -> dict[str, Any] | None:
    """Arma el registro del ETL; None si el producto no se puede cotizar."""
    barcode = str(producto.get("barcode") or "").strip().split()
    nombre = str(producto.get("name") or "").strip()
    if not barcode or not nombre or not combinacion:
        return None
    if combinacion.get("is_combination_possible") is False:
        return None
    try:
        precio = float(combinacion.get("price") or 0)
    except (TypeError, ValueError):
        return None
    if precio <= 0:
        return None
    try:
        stock = max(int(float(combinacion.get("free_qty") or 0)), 0)
    except (TypeError, ValueError):
        stock = 0
    return {
        "codigo": barcode[0],
        "nombre_producto": nombre,
        "precio": precio,
        "stock": stock,
    }


class GavaScraper(BaseScraper):
    """Extractor para Gava (id_proveedor = 4) vía Odoo JSON-RPC."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("GAVA_PROVEEDOR_ID", "4")),
            provider_name="Gava",
            portal_url=os.getenv("GAVA_URL", "https://www.gava.cl").rstrip("/"),
            barcode_prefix="",
        )
        # El correo de la cuenta puede venir como GAVA_USER o GAVA_GMAIL.
        self.user = (os.getenv("GAVA_USER") or os.getenv("GAVA_GMAIL") or "").strip()
        self.password = os.getenv("GAVA_PASSWORD", "").strip()
        self.db = os.getenv("GAVA_DB", "").strip()
        self.concurrency = max(1, int(os.getenv("GAVA_CONCURRENCY", "6")))
        self.session = requests.Session()
        self.session.headers["User-Agent"] = (
            "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        )

    # ------------------------------------------------------------------ RPC
    def _rpc(self, path: str, params: dict[str, Any]) -> Any:
        r = self.session.post(
            f"{self.portal_url}{path}",
            json={"jsonrpc": "2.0", "method": "call", "params": params},
            timeout=30,
        )
        r.raise_for_status()
        data = r.json()
        if "error" in data:
            err = data["error"]
            detalle = (err.get("data") or {}).get("message") or err.get("message")
            raise RuntimeError(str(detalle)[:200])
        return data.get("result")

    def _call_kw(self, model: str, method: str, args: list, kwargs: dict) -> Any:
        return self._rpc(
            "/web/dataset/call_kw",
            {"model": model, "method": method, "args": args, "kwargs": kwargs},
        )

    # ---------------------------------------------------------------- pasos
    def _login(self) -> bool:
        if not self.db:
            dbs = self._rpc("/web/database/list", {}) or []
            if len(dbs) != 1:
                print(
                    f"[{self.provider_name}] ❌ No se pudo determinar la base Odoo ({len(dbs)} encontradas). Definir GAVA_DB."
                )
                return False
            self.db = dbs[0]
        try:
            res = self._rpc(
                "/web/session/authenticate",
                {"db": self.db, "login": self.user, "password": self.password},
            )
        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ❌ Login rechazado (no se reintenta): {e}")
            return False
        if not res or not res.get("uid"):
            print(f"[{self.provider_name}] ❌ Login rechazado (no se reintenta).")
            return False
        print(f"[{self.provider_name}] ✅ Sesión iniciada en Odoo ({self.db}).")
        return True

    def _listar_productos(self) -> list[dict[str, Any]]:
        dominio = [["sale_ok", "=", True], ["barcode", "!=", False]]
        campos = ["name", "barcode", "product_tmpl_id"]
        productos: list[dict[str, Any]] = []
        offset = 0
        while True:
            lote = self._call_kw(
                "product.product",
                "search_read",
                [dominio],
                {"fields": campos, "limit": PAGINA, "offset": offset, "order": "id"},
            )
            productos.extend(lote or [])
            if not lote or len(lote) < PAGINA:
                return productos
            offset += PAGINA

    def _combinacion(self, producto: dict[str, Any]) -> dict[str, Any] | None:
        tmpl = producto.get("product_tmpl_id")
        if not tmpl:
            return None
        try:
            return self._rpc(
                "/website_sale/get_combination_info",
                {
                    "product_template_id": tmpl[0],
                    "product_id": producto["id"],
                    "combination": [],
                    "add_qty": 1,
                },
            )
        except Exception:  # noqa: BLE001
            return None

    def _extraer(self) -> list[dict[str, Any]]:
        if not self._login():
            return []

        productos = self._listar_productos()
        print(
            f"[{self.provider_name}] 📦 {len(productos)} productos vendibles con EAN. "
            f"Consultando precio y stock ({self.concurrency} en paralelo)..."
        )

        registros: list[dict[str, Any]] = []
        fallidos = 0
        with ThreadPoolExecutor(max_workers=self.concurrency) as pool:
            for i, (producto, comb) in enumerate(
                zip(productos, pool.map(self._combinacion, productos), strict=True), 1
            ):
                if comb is None:
                    fallidos += 1
                reg = registro_desde_combinacion(producto, comb)
                if reg:
                    registros.append(reg)
                if i % 500 == 0 or i == len(productos):
                    print(
                        f"[{self.provider_name}] 📄 {i}/{len(productos)} consultados | válidos: {len(registros)}"
                    )

        if fallidos:
            print(
                f"[{self.provider_name}] ⚠️ {fallidos} productos sin respuesta de precio."
            )
        return registros

    async def extract(self) -> list[dict[str, Any]]:
        if not self.user or not self.password:
            print(
                f"[{self.provider_name}] ℹ️ Credenciales (GAVA_USER / GAVA_PASSWORD) no configuradas. Omitiendo."
            )
            return []
        return await asyncio.to_thread(self._extraer)


if __name__ == "__main__":
    items = asyncio.run(GavaScraper().extract())
    print(f"Total extraídos: {len(items)}")
