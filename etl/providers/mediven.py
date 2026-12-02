"""
Mediven B2B Scraper implementation.
Extracts pharmaceutical products from https://b2b.mediven.cl using direct REST API or Playwright.
"""

import os
from typing import Any

import requests
import urllib3
from playwright.async_api import BrowserContext, Page, async_playwright
from playwright.async_api import Error as PlaywrightError

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper


class MedivenScraper(BaseScraper):
    """Extractor para el portal B2B de Mediven (id_proveedor = 1)."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("MEDIVEN_PROVEEDOR_ID", "1")),
            provider_name="Mediven",
            portal_url="https://b2b.mediven.cl",
            barcode_prefix="",
        )
        self.user = os.getenv("MEDIVEN_USER", "").strip()
        self.password = os.getenv("MEDIVEN_PASSWORD", "").strip()
        self.login_url = f"{self.portal_url}/#/Login"
        self.api_base_url = "https://b2b.mediven.cl:8890"
        self.api_inventory_url = (
            f"{self.api_base_url}/api/Orders/GetOrderInventory"
            "?ID_Sucursal=1&ID_Proveedor=-1&Solo_Ofertas=0&isMobile=false&Searching="
        )
        self.headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
            "Accept": "application/json, text/plain, */*",
            "Origin": "https://b2b.mediven.cl",
            "Referer": "https://b2b.mediven.cl/",
        }

    def _extract_direct_api(self) -> list[dict[str, Any]] | None:
        """Intento rápido de consulta a la API REST directa (puerto 8890)."""
        print(
            f"[{self.provider_name}] ⚡ Consultando API directa: {self.api_inventory_url}..."
        )
        try:
            # Nota: El puerto 8890 de Mediven utiliza certificado SSL interno (#nosec B501)
            response = requests.get(
                self.api_inventory_url,
                headers=self.headers,
                timeout=25,
                verify=False,  # nosec B501
            )
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, list) and len(data) > 0:
                    print(
                        f"[{self.provider_name}] 📦 API directa exitosa: {len(data)} productos."
                    )
                    return data
            print(
                f"[{self.provider_name}] ⚠️ API directa retornó status HTTP {response.status_code}"
            )
        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ Fallback a Playwright debido a: {e}")
        return None

    async def _extract_playwright(self) -> list[dict[str, Any]] | None:
        """Extracción asistida con Playwright navegando en portal headless."""
        print(
            f"[{self.provider_name}] 🌐 Iniciando extracción asistida por Playwright..."
        )
        trace_path = "trace_fallo_mediven.zip"

        try:
            async with async_playwright() as playwright:
                browser = await playwright.chromium.launch(headless=True)
                context: BrowserContext = await browser.new_context(
                    user_agent=self.headers["User-Agent"],
                    viewport={"width": 1280, "height": 800},
                )

                await context.tracing.start(
                    screenshots=True, snapshots=True, sources=True
                )
                page: Page = await context.new_page()

                captured_data: list[dict[str, Any]] = []

                async def handle_response(res):
                    if "GetOrderInventory" in res.url and res.status == 200:
                        try:
                            body = await res.json()
                            if isinstance(body, list) and len(body) > 0:
                                captured_data.extend(body)
                        except (ValueError, PlaywrightError):
                            return

                page.on("response", handle_response)

                print(f"[{self.provider_name}] Navegando a {self.login_url}...")
                await page.goto(
                    self.login_url, wait_until="networkidle", timeout=30_000
                )

                # Formulario de login si los campos están visibles
                user_input = page.locator("#textbox_0").first
                if (
                    await user_input.is_visible(timeout=5_000)
                    and self.user
                    and self.password
                ):
                    print(f"[{self.provider_name}] Autenticando usuario {self.user}...")
                    await user_input.fill(self.user)
                    await page.locator("#textbox_1").first.fill(self.password)

                    dropdown = page.locator("#UserTypeList").first
                    if await dropdown.is_visible():
                        await dropdown.click()
                        await page.wait_for_timeout(300)
                        cliente_opt = page.locator("li:has-text('Cliente')").first
                        if await cliente_opt.is_visible():
                            await cliente_opt.click()

                    btn = page.locator("button:has-text('Iniciar Sesión')").first
                    if await btn.is_visible():
                        await btn.click()
                        await page.wait_for_timeout(3_000)

                # Intentar extracción evaluando fetch en el contexto de página
                data_raw = await page.evaluate(f"""async () => {{
                    try {{
                        const res = await fetch('{self.api_inventory_url}', {{
                            headers: {{ 'Accept': 'application/json, text/plain, */*' }}
                        }});
                        if (res.ok) return await res.json();
                    }} catch (e) {{}}
                    return null;
                }}""")

                result: list[dict[str, Any]] | None = None
                if isinstance(data_raw, list) and len(data_raw) > 0:
                    result = data_raw
                elif captured_data:
                    result = captured_data

                if result:
                    if os.getenv("PWDEBUG_TRACE", "0") == "1":
                        await context.tracing.stop(path="trace_exito_mediven.zip")
                    else:
                        await context.tracing.stop()
                    await browser.close()
                    return result

                await context.tracing.stop(path=trace_path)
                await browser.close()
                return None

        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ Error en Playwright: {e}")
            return None

    async def extract(self) -> list[dict[str, Any]]:
        """Intenta primero la API directa (10x más rápida) y luego Playwright."""
        data = self._extract_direct_api()
        if data:
            return data

        pw_data = await self._extract_playwright()
        return pw_data or []
