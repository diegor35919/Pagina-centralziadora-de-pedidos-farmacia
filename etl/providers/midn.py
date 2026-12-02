"""
MIDN Scraper implementation.
Extracts pharmaceutical products from https://midn.cl.
"""

import os
from typing import Any

from playwright.async_api import BrowserContext, Page, async_playwright

try:
    from core.base_scraper import BaseScraper
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper


class MidnScraper(BaseScraper):
    """Extractor para el portal de MIDN (id_proveedor = 5)."""

    def __init__(self):
        super().__init__(
            provider_id=int(os.getenv("MIDN_PROVEEDOR_ID", "5")),
            provider_name="MIDN",
            portal_url="https://midn.cl",
            barcode_prefix="MIDN",
        )
        self.user = os.getenv("MIDN_USER", "").strip()
        self.password = os.getenv("MIDN_PASSWORD", "").strip()
        self.login_url = f"{self.portal_url}/login"
        self.headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
        }

    async def extract(self) -> list[dict[str, Any]]:
        """
        Flujo de extracción automatizado para MIDN.
        """
        if not self.user or not self.password:
            print(
                f"[{self.provider_name}] ℹ️ Credenciales (MIDN_USER / MIDN_PASSWORD) no configuradas en .env. Omitiendo."
            )
            return []

        print(
            f"[{self.provider_name}] 🌐 Iniciando extracción asistida por Playwright..."
        )
        trace_path = "trace_fallo_midn.zip"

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

                print(f"[{self.provider_name}] Navegando a {self.login_url}...")
                await page.goto(
                    self.login_url, wait_until="domcontentloaded", timeout=30_000
                )

                # Detección y llenado de credenciales
                user_input = page.locator(
                    'input[type="email"], input[name="email"], input[name="username"]'
                ).first
                pass_input = page.locator('input[type="password"]').first

                if await user_input.is_visible(
                    timeout=5_000
                ) and await pass_input.is_visible(timeout=5_000):
                    await user_input.fill(self.user)
                    await pass_input.fill(self.password)
                    submit_btn = page.locator(
                        'button[type="submit"], input[type="submit"]'
                    ).first
                    if await submit_btn.is_visible():
                        await submit_btn.click()
                        await page.wait_for_timeout(3_000)

                # TODO: Mapear selectores específicos de MIDN una vez inspeccionado el catálogo autenticado
                results: list[dict[str, Any]] = []

                await context.tracing.stop(path=trace_path)
                await browser.close()
                return results

        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ Error en Playwright: {e}")
            return []
