"""
Provefarma B2B Scraper implementation.
Extracts pharmaceutical products from https://b2b.provefarma.cl using direct Salesforce B2C REST API with requests.
Implements the 5-step strategy:
1. Login via Salesforce Apex execute endpoint and follow redirect to obtain session cookies (sid).
2. Iterate all categories (deduplicating products that appear in several).
3. Query search/products per page to extract product IDs (batched up to 20 per call).
4. Fetch product details from /products?ids=...
5. Query pricing from /pricing/products?productIds=... and combine with FS_Price_Promotion__c and FS_Quantity_PSL_Extern__c.

Stock: Provefarma informa unidades en bodega (FS_Quantity_PSL_Extern__c) incluso para
productos bloqueados para la venta. Solo FS_Status_Code__c = "VIGENT" se puede pedir
(NOCOMP, NOCOMI, ... muestran "No contamos con unidades disponibles" en el portal),
así que el resto se guarda con stock 0.

Además se guarda EAN -> ID de producto Salesforce en proveedor_codigo_ean para que
la web pueda consultar stock y precio en vivo (src/lib/provefarma.ts).
"""

import os
from typing import Any

import requests

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper


try:
    from core.database import save_ean_map
except (ImportError, ValueError):
    from etl.core.database import save_ean_map

ESTADO_VENDIBLE = "VIGENT"


def stock_vendible(fields: dict[str, Any]) -> float:
    """Unidades que realmente se pueden pedir: 0 si el producto no está vigente."""
    if str(fields.get("FS_Status_Code__c") or "").strip().upper() != ESTADO_VENDIBLE:
        return 0
    stock_val = fields.get("FS_Quantity_PSL_Extern__c")
    if stock_val is None:
        stock_val = fields.get("FS_Quantity_PSL_Intern__c")
    try:
        return max(float(stock_val or 0), 0)
    except (TypeError, ValueError):
        return 0


class ProvefarmaScraper(BaseScraper):
    """Extractor para el portal B2B de Provefarma (id_proveedor = 3) basado en API REST Salesforce."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("PROVEFARMA_PROVEEDOR_ID", "3")),
            provider_name="Provefarma",
            portal_url="https://b2b.provefarma.cl",
            barcode_prefix="PF",
        )
        self.user = os.getenv("PROVEFARMA_USER", "").strip()
        self.password = os.getenv("PROVEFARMA_PASSWORD", "").strip()
        self.webstore_id = os.getenv("PROVEFARMA_WEBSTORE_ID", "0ZE5d000000blLKGAY")
        self.category_medicamentos = os.getenv(
            "PROVEFARMA_CATEGORY_ID", "0ZG5d000000XZAMGA4"
        )
        # EAN -> ID de producto Salesforce (para la consulta en vivo desde la web).
        self.ean_map: dict[str, str] = {}
        self.headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
            "Accept": "application/json, text/plain, */*",
            "Content-Type": "application/json",
        }

    def _login(self, session: requests.Session) -> bool:
        """
        Paso 1: Autenticación en Salesforce Experience Cloud.
        Ejecuta el método Apex de login y sigue el frontdoor.jsp para establecer cookies de sesión (sid).
        """
        print(
            f"[{self.provider_name}] 🔑 Paso 1: Autenticando usuario {self.user} en Salesforce..."
        )
        login_url = (
            f"{self.portal_url}/webruntime/api/apex/execute"
            "?language=es-CL&asGuest=true&htmlEncode=false"
        )
        payload = {
            "namespace": "",
            "classname": "@udd/01pVY000004GFNN",
            "method": "login",
            "isContinuation": False,
            "params": {
                "username": self.user,
                "password": self.password,
            },
            "cacheable": False,
        }

        try:
            resp = session.post(login_url, json=payload, timeout=25)
            if resp.status_code != 200:
                print(
                    f"[{self.provider_name}] ❌ Error en petición de login HTTP {resp.status_code}"
                )
                return False

            data = resp.json()
            return_val = data.get("returnValue", {})
            if not return_val.get("isLoggedIn"):
                print(
                    f"[{self.provider_name}] ❌ Credenciales inválidas o inicio de sesión rechazado: {data}"
                )
                return False

            redirect_url = return_val.get("redirectUrl")
            if not redirect_url:
                print(
                    f"[{self.provider_name}] ❌ No se recibió redirectUrl de Salesforce."
                )
                return False

            # Seguir frontdoor.jsp para fijar las cookies de sesión (sid, __Secure-has-sid)
            redir_resp = session.get(redirect_url, allow_redirects=True, timeout=25)
            if (
                "sid" not in session.cookies
                and "__Secure-has-sid" not in session.cookies
            ):
                print(
                    f"[{self.provider_name}] ⚠️ Advertencia: cookie sid no encontrada tras redirección."
                )

            print(
                f"[{self.provider_name}] ✅ Sesión establecida exitosamente (HTTP {redir_resp.status_code})."
            )
            return True

        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ❌ Excepción durante login: {e}")
            return False

    def _get_categories(self, session: requests.Session) -> list[dict[str, str]]:
        """
        Paso 2: Obtener catálogo de categorías de la tienda.
        """
        print(f"[{self.provider_name}] 📂 Paso 2: Obteniendo árbol de categorías...")
        menu_url = (
            f"{self.portal_url}/webruntime/api/services/data/v68.0/commerce/webstores/"
            f"{self.webstore_id}/category-menu-items"
            "?addHomeMenuItem=true&includeImageUrl=false&maxLevels=5&maxItems=2500"
            "&publishStatus=Live&language=es-CL&asGuest=false"
        )
        try:
            r = session.get(menu_url, timeout=20)
            if r.status_code == 200:
                menu_items = r.json().get("menuItems", [])
                categories = []
                for item in menu_items:
                    act = item.get("actionValue", "")
                    if "/category/" in act:
                        cat_id = act.rstrip("/").split("/")[-1]
                        categories.append(
                            {
                                "name": item.get("label", ""),
                                "id": cat_id,
                                "url": act,
                            }
                        )
                print(
                    f"[{self.provider_name}] ℹ️ {len(categories)} categorías encontradas."
                )
                return categories
        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ Error consultando menú de categorías: {e}")

        # Fallback predeterminado a Medicamentos
        return [
            {
                "name": "Medicamentos",
                "id": self.category_medicamentos,
                "url": f"/category/medicamentos/{self.category_medicamentos}",
            }
        ]

    def _fetch_product_details_and_prices(
        self, session: requests.Session, product_ids: list[str]
    ) -> list[dict[str, Any]]:
        """
        Pasos 3, 4 y 5:
        - Consulta /products?ids=... (lotes de max 20)
        - Consulta /pricing/products?productIds=... (lotes de max 20)
        - Mapea FS_Price_Promotion__c (precio promocional) y FS_Quantity_PSL_Extern__c (stock externo).
        """
        items_extracted: list[dict[str, Any]] = []

        # Salesforce B2C limita a máximo 20 IDs por petición
        batch_size = 20
        for i in range(0, len(product_ids), batch_size):
            chunk_ids = product_ids[i : i + batch_size]
            encoded_ids = "%2C".join(chunk_ids)

            # 4. Detalle de productos
            prod_url = (
                f"{self.portal_url}/webruntime/api/services/data/v68.0/commerce/webstores/"
                f"{self.webstore_id}/products?ids={encoded_ids}"
                "&includeAttributeSetInfo=true&includeQuantityRule=true"
                "&includeProductSellingModels=true&includeGroupByAttributeVariationInfo=true"
                "&language=es-CL&asGuest=false&htmlEncode=false"
            )

            # 5. Precios de lista/catálogo
            pricing_url = (
                f"{self.portal_url}/webruntime/api/services/data/v68.0/commerce/webstores/"
                f"{self.webstore_id}/pricing/products?productIds={encoded_ids}"
                "&language=es-CL&asGuest=false&htmlEncode=false"
            )

            products_raw = []
            try:
                r_prod = session.get(prod_url, timeout=25)
                if r_prod.status_code == 200:
                    products_raw = r_prod.json().get("products", [])
            except Exception as e:  # noqa: BLE001
                print(
                    f"[{self.provider_name}] ⚠️ Error obteniendo detalles de productos {chunk_ids[:3]}: {e}"
                )

            pricing_by_id: dict[str, float] = {}
            try:
                r_price = session.get(pricing_url, timeout=25)
                if r_price.status_code == 200:
                    pricing_items = r_price.json().get("pricingLineItemResults", [])
                    for p_item in pricing_items:
                        if p_item.get("success") and p_item.get("unitPrice"):
                            pricing_by_id[p_item["productId"]] = float(
                                p_item["unitPrice"]
                            )
            except Exception as e:  # noqa: BLE001
                print(
                    f"[{self.provider_name}] ⚠️ Error obteniendo precios de {chunk_ids[:3]}: {e}"
                )

            # Mapeo y combinación de datos
            for prod in products_raw:
                pid = prod.get("id")
                fields = prod.get("fields", {})

                # Nombre comercial
                name = (
                    fields.get("FS_Descriptor_Web__c")
                    or prod.get("name")
                    or fields.get("Name")
                    or fields.get("Description")
                    or ""
                ).strip()

                # Código de barra EAN (puede venir con múltiples valores separados por espacio)
                ean_field = (
                    fields.get("FS_EAN__c")
                    or fields.get("StockKeepingUnit")
                    or fields.get("ProductCode")
                    or ""
                )
                ean = str(ean_field).strip().split()[0] if ean_field else ""

                # Precio: prioridad a FS_Price_Promotion__c (precio promocional del cliente),
                # con fallback a unitPrice de la API de pricing
                price_promo = fields.get("FS_Price_Promotion__c")
                if price_promo is not None and float(price_promo) > 0:
                    precio = float(price_promo)
                elif pid in pricing_by_id:
                    precio = pricing_by_id[pid]
                else:
                    precio = 0.0

                stock_val = stock_vendible(fields)

                if ean and name and precio > 0:
                    if pid:
                        self.ean_map[ean] = pid
                    items_extracted.append(
                        {
                            "codigo": ean,
                            "nombre_producto": name,
                            "precio": precio,
                            "stock": stock_val,
                        }
                    )

        return items_extracted

    async def extract(self) -> list[dict[str, Any]]:
        """
        Ejecuta el ciclo de extracción completo de Provefarma mediante requests.
        """
        if not self.user or not self.password:
            print(f"[{self.provider_name}] ❌ Credenciales no configuradas en .env.")
            return []

        session = requests.Session()
        session.headers.update(self.headers)
        self.ean_map = {}

        # 1. Login
        if not self._login(session):
            return []

        # 2. Categorías
        categories = self._get_categories(session)

        # Todas las categorías del menú (Medicamentos, Belleza, Bienestar, Mascotas,
        # y temporales como Navidad/Liquidación, que repiten productos de las demás).
        if not categories:
            categories = [
                {"name": "Medicamentos", "id": self.category_medicamentos, "url": ""}
            ]

        all_records: list[dict[str, Any]] = []
        # Un producto puede estar en varias categorías: se consulta una sola vez.
        seen_ids: set[str] = set()

        # 3. y 4. Recorrer páginas por categoría
        for cat in categories:
            cat_id = cat["id"]
            cat_name = cat["name"]
            print(
                f"[{self.provider_name}] 📦 Extrayendo categoría '{cat_name}' (ID: {cat_id})..."
            )

            page = 0
            while True:
                search_url = (
                    f"{self.portal_url}/webruntime/api/services/data/v68.0/commerce/webstores/"
                    f"{self.webstore_id}/search/products?categoryId={cat_id}"
                    f"&page={page}&includeQuantityRule=false&skipDecoration=true"
                    "&language=es-CL&asGuest=false&htmlEncode=false"
                )

                try:
                    r_search = session.get(search_url, timeout=25)
                    if r_search.status_code != 200:
                        print(
                            f"[{self.provider_name}] ⚠️ Status {r_search.status_code} en página {page}."
                        )
                        break

                    data = r_search.json()
                    pp = data.get("productsPage", {})
                    products_list = pp.get("products", [])
                    total_prods = pp.get("total", 0)

                    if not products_list:
                        break

                    product_ids = [
                        p["id"]
                        for p in products_list
                        if p.get("id") and p["id"] not in seen_ids
                    ]
                    seen_ids.update(product_ids)
                    chunk_records = self._fetch_product_details_and_prices(
                        session, product_ids
                    )
                    all_records.extend(chunk_records)

                    total_pages = (total_prods + len(products_list) - 1) // len(
                        products_list
                    )
                    if page % 10 == 0 or (page + 1) >= total_pages:
                        print(
                            f"[{self.provider_name}] 📄 Pág {page + 1}/{total_pages} | "
                            f"Acumulado: {len(all_records)}/{total_prods} productos válidos."
                        )

                    page += 1
                    if (page * len(products_list)) >= total_prods:
                        break

                except Exception as e:  # noqa: BLE001
                    print(
                        f"[{self.provider_name}] ⚠️ Error procesando página {page}: {e}"
                    )
                    break

        print(
            f"[{self.provider_name}] ✅ Extracción finalizada: {len(all_records)} registros brutos obtenidos."
        )
        if self.supabase is not None and self.ean_map:
            guardados = save_ean_map(self.supabase, self.provider_id, self.ean_map)
            print(
                f"[{self.provider_name}] 🔗 Mapeo EAN -> ID Salesforce guardado: {guardados}."
            )
        return all_records


if __name__ == "__main__":
    import asyncio

    scraper = ProvefarmaScraper()
    items = asyncio.run(scraper.extract())
    print(f"Total extraídos: {len(items)}")
