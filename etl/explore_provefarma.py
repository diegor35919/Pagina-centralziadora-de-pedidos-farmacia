"""
Script de exploración para mapear el portal de Provefarma.
Toma screenshot y guarda HTML para análisis de selectores.
"""

import asyncio
import os
from pathlib import Path

from dotenv import load_dotenv
from playwright.async_api import async_playwright

load_dotenv(Path(__file__).parent / ".env")


async def explore_provefarma():
    user = os.getenv("PROVEFARMA_USER", "").strip()
    password = os.getenv("PROVEFARMA_PASSWORD", "").strip()

    print(f"[Provefarma Explorer] Usuario: {user}")
    print(f"[Provefarma Explorer] Password: {'*' * len(password)}")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            viewport={"width": 1280, "height": 800},
        )
        page = await context.new_page()

        all_responses = []

        async def capture_response(res):
            ct = res.headers.get("content-type", "")
            if "json" in ct and res.status == 200:
                try:
                    body = await res.text()
                    if len(body) > 100:
                        all_responses.append(
                            {"url": res.url, "size": len(body), "preview": body[:200]}
                        )
                except Exception:  # noqa: BLE001, S110
                    pass

        page.on("response", capture_response)

        # 1. Intentar homepage
        print("[Provefarma Explorer] Navegando a https://b2b.provefarma.cl ...")
        try:
            await page.goto(
                "https://b2b.provefarma.cl",
                wait_until="domcontentloaded",
                timeout=30_000,
            )
            await page.screenshot(path="explore_pf_home.png")
            print(f"[Provefarma Explorer] URL actual: {page.url}")
            print(f"[Provefarma Explorer] Título: {await page.title()}")

            # Buscar inputs de login
            inputs = await page.locator("input").all()
            for inp in inputs:
                t = await inp.get_attribute("type") or ""
                n = await inp.get_attribute("name") or ""
                p = await inp.get_attribute("placeholder") or ""
                print(f"  Input: type={t!r} name={n!r} placeholder={p!r}")

        except Exception as e:  # noqa: BLE001
            print(f"[Provefarma Explorer] Error en home: {e}")

        # 2. Intentar login directo
        print("[Provefarma Explorer] Intentando login en /login ...")
        try:
            await page.goto(
                "https://b2b.provefarma.cl/login",
                wait_until="domcontentloaded",
                timeout=30_000,
            )
            await page.screenshot(path="explore_pf_login.png")
            print(f"[Provefarma Explorer] URL actual: {page.url}")

            inputs = await page.locator("input").all()
            for inp in inputs:
                t = await inp.get_attribute("type") or ""
                n = await inp.get_attribute("name") or ""
                p = await inp.get_attribute("placeholder") or ""
                print(f"  Input: type={t!r} name={n!r} placeholder={p!r}")

            # Intentar autenticarse
            user_inp = page.locator(
                'input[type="email"], input[name="username"], input[name="usuario"], input[name="email"]'
            ).first
            pass_inp = page.locator('input[type="password"]').first

            if await user_inp.is_visible(timeout=5_000):
                await user_inp.fill(user)
                await pass_inp.fill(password)
                await page.screenshot(path="explore_pf_before_submit.png")

                submit = page.locator(
                    'button[type="submit"], input[type="submit"]'
                ).first
                if await submit.is_visible(timeout=3_000):
                    print("[Provefarma Explorer] Haciendo click en submit...")
                    await submit.click()
                    await page.wait_for_timeout(5_000)
                    await page.screenshot(path="explore_pf_after_login.png")
                    print(f"[Provefarma Explorer] URL tras login: {page.url}")
                    print(f"[Provefarma Explorer] Título: {await page.title()}")

                    # Guardar HTML de la página post-login
                    html = await page.content()
                    Path("explore_pf_post_login.html").write_text(html[:50000])

                    # Buscar enlaces a catálogo
                    links = await page.locator("a").all()
                    for link in links[:30]:
                        href = await link.get_attribute("href") or ""
                        txt = (await link.inner_text()).strip()[:50]
                        if txt or href:
                            print(f"  Link: href={href!r} text={txt!r}")

        except Exception as e:  # noqa: BLE001
            print(f"[Provefarma Explorer] Error en login: {e}")

        # 3. Mostrar respuestas JSON capturadas
        if all_responses:
            print(
                f"\n[Provefarma Explorer] Respuestas JSON interceptadas: {len(all_responses)}"
            )
            for r in all_responses:
                print(f"  URL: {r['url']}")
                print(f"  Size: {r['size']}")
                print(f"  Preview: {r['preview'][:150]}")
        else:
            print("[Provefarma Explorer] No se interceptaron respuestas JSON")

        await browser.close()


if __name__ == "__main__":
    asyncio.run(explore_provefarma())
