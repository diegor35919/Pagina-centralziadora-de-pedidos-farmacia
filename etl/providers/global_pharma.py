"""
Global Pharma B2B Scraper implementation.

El catálogo de https://b2b.global-pharma.cl solo expone un código interno
(`codigo`), nunca el EAN. Sin embargo, su buscador sí resuelve EAN13 en el
servidor. Por eso el flujo es:

1. Login + selección de empresa (Playwright).
2. Descarga del catálogo completo paginado (código interno, nombre, precio, stock).
3. Búsqueda inversa: para cada EAN conocido (publicado por otros proveedores)
   que aún no esté mapeado, se busca en el portal y se guarda la relación
   EAN -> código interno en la tabla `proveedor_codigo_ean`.
4. Se emiten los productos del catálogo con su EAN real. Los productos sin EAN
   resuelto se descartan, porque no se pueden comparar con otros proveedores.

La primera ejecución es lenta (~12.000 EAN a ~3 EAN/s); luego solo se buscan
los EAN nuevos y los vencidos (GP_RECHECK_DAYS).
"""

import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from playwright.async_api import BrowserContext, Page, async_playwright
from playwright.async_api import Error as PlaywrightError

try:
    from core.base_scraper import BaseScraper
    from core.database import (
        fetch_known_barcodes,
        get_supabase_client,
        load_ean_map,
        save_ean_map,
    )
except (ImportError, ValueError):
    from etl.core.base_scraper import BaseScraper
    from etl.core.database import (
        fetch_known_barcodes,
        get_supabase_client,
        load_ean_map,
        save_ean_map,
    )


_SEARCH_JS = """async ({eans, concurrency}) => {
    const form = document.getElementById("formulario_busqueda");
    const out = {};
    let i = 0;
    async function worker() {
        while (i < eans.length) {
            const ean = eans[i++];
            const fd = new FormData(form);
            fd.set("busqueda", ean);
            try {
                const r = await fetch("/Buscar/ResultadosAjax?page=1", {method: "POST", body: fd});
                const j = await r.json();
                const prods = (j && j.datos && j.datos.busqueda && j.datos.busqueda.producto) || [];
                out[ean] = prods.map(p => String(p.codigo));
            } catch (e) {
                out[ean] = null;  // error de red: no se guarda, se reintenta en otra corrida
            }
        }
    }
    await Promise.all(Array.from({length: concurrency}, worker));
    return out;
}"""


class GlobalPharmaScraper(BaseScraper):
    """Extractor para el portal B2B de Global Pharma (id_proveedor = 2)."""

    def __init__(self):
        super().__init__(
            provider_id=int(
                os.getenv("GLOBAL_PHARMA_PROVEEDOR_ID")
                or os.getenv("GLOBAL_FARMA_PROVEEDOR_ID")
                or "2"
            ),
            provider_name="Global Pharma",
            portal_url="https://b2b.global-pharma.cl",
            barcode_prefix="",
        )
        self.user = (
            os.getenv("GLOBAL_FARMA_GMAIL")
            or os.getenv("GLOBAL_PHARMA_GMAIL")
            or os.getenv("GLOBAL_FARMA_USER")
            or os.getenv("GLOBAL_PHARMA_USER")
            or ""
        ).strip()
        self.password = (
            os.getenv("GLOBAL_FARMA_PASSWORD")
            or os.getenv("GLOBAL_PHARMA_PASSWORD")
            or ""
        ).strip()
        self.login_url = f"{self.portal_url}/Login/InicioSesion"
        self.catalogo_url = f"{self.portal_url}/Buscar/BuscarAjax"
        self.headers = {
            "User-Agent": (
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        }
        # Parámetros de la búsqueda inversa de EAN
        self.max_lookups = int(os.getenv("GP_MAX_LOOKUPS", "1000"))
        self.lookup_concurrency = int(os.getenv("GP_LOOKUP_CONCURRENCY", "10"))
        self.recheck_days = int(os.getenv("GP_RECHECK_DAYS", "30"))
        self.lookup_batch = 200

    # ------------------------------------------------------------------ portal
    async def _login(self, page: Page) -> None:
        print(f"[{self.provider_name}] Navegando a {self.login_url}...")
        await page.goto(self.login_url, wait_until="domcontentloaded", timeout=30_000)

        print(f"[{self.provider_name}] Autenticando usuario {self.user}...")
        await page.locator('input[name="usuario"]').first.fill(self.user)
        await page.locator('input[name="password"]').first.fill(self.password)
        await page.locator('#login button[type="submit"]').first.click()

        await page.wait_for_url("**/SeleccionarEmpresa**", timeout=15_000)
        print(
            f"[{self.provider_name}] ✅ Login exitoso. Seleccionando empresa de farmacia..."
        )
        await page.wait_for_timeout(1000)

        await page.locator("span.select2-selection").first.click()
        await page.wait_for_selector(".select2-results__option", timeout=5000)
        option = (
            page.locator("li.select2-results__option")
            .filter(has_text="AHORRABIEN")
            .first
        )
        if await option.is_visible():
            await option.click()
        else:
            await page.locator("li.select2-results__option").nth(1).click()
        await page.wait_for_timeout(2000)

        await page.locator("#seleccionar_empresa").click(force=True)
        await page.wait_for_timeout(3000)

        print(f"[{self.provider_name}] Accediendo a la consola de catálogo...")
        await page.goto(
            self.catalogo_url, wait_until="domcontentloaded", timeout=30_000
        )
        await page.wait_for_timeout(2500)

    async def _download_catalog(self, page: Page) -> list[dict[str, Any]]:
        meta = await page.evaluate("""async () => {
            const formData = new FormData(document.getElementById("formulario_busqueda"));
            const resp = await fetch("/Buscar/ResultadosAjax?page=1", {method: "POST", body: formData});
            const j = await resp.json();
            return {
                paginas: j.datos.paginacion,
                total: j.datos.resultados_totales,
                primera_pagina: j.datos.busqueda.producto
            };
        }""")

        total_paginas = meta.get("paginas", 0)
        total_registros = meta.get("total", 0)
        productos: list[dict[str, Any]] = list(meta.get("primera_pagina", []))
        print(
            f"[{self.provider_name}] 📊 Catálogo disponible: {total_registros} productos "
            f"en {total_paginas} páginas."
        )

        bloque_size = 20
        for start_p in range(2, total_paginas + 1, bloque_size):
            end_p = min(start_p + bloque_size, total_paginas + 1)
            try:
                bloque = await page.evaluate(
                    """async (pages) => {
                    const formData = new FormData(document.getElementById("formulario_busqueda"));
                    const results = await Promise.all(pages.map(async (p) => {
                        try {
                            const resp = await fetch("/Buscar/ResultadosAjax?page=" + p, {method: "POST", body: formData});
                            const j = await resp.json();
                            return (j && j.datos && j.datos.busqueda && j.datos.busqueda.producto) || [];
                        } catch (e) {
                            return [];
                        }
                    }));
                    return results.flat();
                }""",
                    list(range(start_p, end_p)),
                )
                productos.extend(bloque)
                if start_p % 100 < bloque_size or end_p > total_paginas:
                    print(
                        f"[{self.provider_name}] 📦 Progreso: {len(productos)}/{total_registros} "
                        f"productos (pág. {end_p - 1}/{total_paginas})..."
                    )
            except PlaywrightError as e:
                print(
                    f"[{self.provider_name}] ⚠️ Error en bloque {start_p}-{end_p}: {e}"
                )

        return productos

    # ------------------------------------------------------------ EAN mapping
    def _plan_lookups(
        self, known: set[str], mapped_rows: list[dict[str, Any]]
    ) -> list[str]:
        """EANs a buscar: primero los nunca consultados, luego los vencidos (más antiguos primero)."""
        cutoff = datetime.now(UTC) - timedelta(days=self.recheck_days)
        checked = {r["barcode"]: r for r in mapped_rows}

        never = sorted(known - checked.keys())
        stale = sorted(
            (
                r
                for b, r in checked.items()
                if b in known and datetime.fromisoformat(r["verificado_en"]) < cutoff
            ),
            key=lambda r: r["verificado_en"],
        )
        return (never + [r["barcode"] for r in stale])[: self.max_lookups]

    async def _reverse_lookup(
        self, page: Page, eans: list[str], db_write
    ) -> dict[str, str | None]:
        """Busca cada EAN en el portal. Guarda en BD por lotes para no perder avance si se corta."""
        found: dict[str, str | None] = {}
        for i in range(0, len(eans), self.lookup_batch):
            chunk = eans[i : i + self.lookup_batch]
            raw = await page.evaluate(
                _SEARCH_JS, {"eans": chunk, "concurrency": self.lookup_concurrency}
            )
            batch: dict[str, str | None] = {}
            for ean, codes in raw.items():
                if codes is None:
                    continue  # error de red, se reintenta en otra corrida
                # Solo se acepta un resultado único; varios resultados = ambiguo, se marca como no encontrado
                batch[ean] = codes[0] if len(codes) == 1 else None
            found.update(batch)
            if db_write is not None:
                save_ean_map(db_write, self.provider_id, batch)
            hits = sum(1 for v in found.values() if v)
            print(
                f"[{self.provider_name}] 🔎 Búsqueda inversa EAN: {min(i + len(chunk), len(eans))}/{len(eans)} "
                f"consultados, {hits} encontrados."
            )
        return found

    async def _dump_failure(self, page: Page, step: str) -> None:
        """Guarda captura, HTML y metadatos de la página para diagnosticar un fallo."""
        debug_dir = Path(
            os.getenv("ETL_DEBUG_DIR", Path(__file__).resolve().parents[1] / "debug")
        )
        try:
            debug_dir.mkdir(parents=True, exist_ok=True)
            base = debug_dir / f"global_pharma_{step}"
            await page.screenshot(path=f"{base}.png", full_page=True)
            base.with_suffix(".html").write_text(await page.content(), encoding="utf-8")
            title = await page.title()
            base.with_suffix(".txt").write_text(
                f"url: {page.url}\ntitle: {title}\n", encoding="utf-8"
            )
            print(
                f"[{self.provider_name}] 📸 Diagnóstico guardado en {base}.* (url={page.url}, title={title!r})"
            )
        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ No se pudo guardar el diagnóstico: {e}")

    # ----------------------------------------------------------------- extract
    async def extract(self) -> list[dict[str, Any]]:
        if not self.user or not self.password:
            print(f"[{self.provider_name}] ❌ Credenciales no configuradas en .env.")
            return []

        # Lectura: usamos el cliente del orquestador; en --no-db intentamos uno propio solo para leer.
        db_write = self.supabase
        db_read = self.supabase
        if db_read is None:
            try:
                db_read = get_supabase_client()
                print(
                    f"[{self.provider_name}] ℹ️ Modo --no-db: se lee el mapeo EAN de Supabase pero no se escribe."
                )
            except Exception as e:  # noqa: BLE001
                print(
                    f"[{self.provider_name}] ⚠️ Sin Supabase no se pueden resolver EAN: {e}"
                )
                return []

        try:
            known = fetch_known_barcodes(db_read, exclude_provider_id=self.provider_id)
        except Exception as e:  # noqa: BLE001
            print(
                f"[{self.provider_name}] ❌ No se pudieron leer los EAN conocidos: {e}"
            )
            return []
        try:
            mapped_rows = load_ean_map(db_read, self.provider_id)
        except Exception as e:  # noqa: BLE001
            msg = (
                f"[{self.provider_name}] ⚠️ No se pudo leer el mapeo EAN (¿falta ejecutar "
                f"sql/migrations/002_proveedor_codigo_ean.sql?): {str(e)[:200]}"
            )
            if db_write is not None:
                print(msg.replace("⚠️", "❌"))
                return []
            print(msg + " — se continúa con mapeo vacío (dry-run).")
            mapped_rows = []

        to_lookup = self._plan_lookups(known, mapped_rows)
        print(
            f"[{self.provider_name}] 🧭 EAN conocidos: {len(known)} | ya mapeados: {len(mapped_rows)} | "
            f"a consultar en esta corrida: {len(to_lookup)} (máx. {self.max_lookups})."
        )

        print(
            f"[{self.provider_name}] 🌐 Iniciando extracción asistida por Playwright..."
        )
        try:
            async with async_playwright() as playwright:
                browser = await playwright.chromium.launch(headless=True)
                context: BrowserContext = await browser.new_context(
                    user_agent=self.headers["User-Agent"],
                    viewport={"width": 1280, "height": 800},
                )
                page: Page = await context.new_page()

                try:
                    await self._login(page)
                except Exception:
                    await self._dump_failure(page, "login")
                    raise
                catalogo = await self._download_catalog(page)
                print(
                    f"[{self.provider_name}] ✅ Catálogo descargado: {len(catalogo)} productos."
                )

                new_results = (
                    await self._reverse_lookup(page, to_lookup, db_write)
                    if to_lookup
                    else {}
                )
                await browser.close()
        except Exception as e:  # noqa: BLE001
            print(f"[{self.provider_name}] ⚠️ Error en Playwright: {e}")
            return []

        # Índice código interno -> [EAN...] combinando mapeo previo y resultados nuevos
        ean_by_barcode: dict[str, str | None] = {
            r["barcode"]: r["codigo_proveedor"] for r in mapped_rows
        }
        ean_by_barcode.update(new_results)
        eans_by_code: dict[str, list[str]] = {}
        for ean, code in ean_by_barcode.items():
            if code:
                eans_by_code.setdefault(code, []).append(ean)

        records: list[dict[str, Any]] = []
        sin_ean = 0
        for p in catalogo:
            code = str(p.get("codigo", "")).strip()
            nombre = str(p.get("nombre_producto", "")).strip()
            if not code or not nombre:
                continue
            eans = eans_by_code.get(code)
            if not eans:
                sin_ean += 1
                continue
            for ean in eans:
                records.append(
                    {
                        "codigo": ean,
                        "nombre_producto": nombre,
                        "precio": p.get("precio", 0),
                        "stock": p.get("stock", 0),
                    }
                )

        print(
            f"[{self.provider_name}] 🔗 Productos con EAN resuelto: {len(catalogo) - sin_ean} | "
            f"sin EAN (descartados): {sin_ean} | registros emitidos: {len(records)}."
        )
        return records


if __name__ == "__main__":
    import asyncio

    scraper = GlobalPharmaScraper()
    items = asyncio.run(scraper.extract())
    print(f"Total extraídos: {len(items)}")
