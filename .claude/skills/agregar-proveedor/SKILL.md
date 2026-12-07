---
name: agregar-proveedor
description: Agregar una droguería nueva al ETL del cotizador (clase scraper, registro, credenciales, cron y pruebas). Úsalo cuando el usuario quiera integrar un proveedor nuevo o reactivar uno desactivado.
---

# Agregar un proveedor al ETL

Integrar una droguería nueva al pipeline. Cada paso existe por un problema que ya
ocurrió: no te los salves.

## Paso 0 — Reconocimiento ANTES de tocar credenciales

Esto es lo primero y es bloqueante. Un login automatizado contra un portal con
antibots puede **bloquear la cuenta real de la farmacia**.

Sin credenciales, descarga la página de login y busca protecciones:

```bash
curl -s "<url_login>" | grep -oiE "recaptcha|hcaptcha|turnstile|cf-chl|datadome" | sort -u
```

- **Si encuentras algo**: detente y dilo al usuario. No automatices el login.
  La salida es pedirle a la droguería un catálogo exportable o acceso a API.
  Precedente: MIDN está desactivado por esto (`etl/providers/midn.py`).
- **Si está limpio**: sigue.

Después, averigua qué tipo de backend es antes de escribir código — determina todo
el diseño del scraper. Los cuatro patrones que ya existen en el repo:

| Patrón | Ejemplo | Cómo se ve |
|---|---|---|
| API REST del portal | `mediven.py` | login → JWT → endpoint de inventario |
| API Salesforce Commerce | `provefarma.py` | login → categorías → productos → precios |
| Odoo JSON-RPC | `gava.py` | login → `product.product` → `get_combination_info` |
| Excel por correo (IMAP) | `global_pharma_correo.py` | sin portal; se parsea el adjunto |

Lee el provider más parecido completo antes de escribir el nuevo.

## Paso 1 — La clase

Crea `etl/providers/<nombre>.py` con una clase que herede de `BaseScraper`
(`etl/core/base_scraper.py`) e implemente **solo** `extract()`.

`extract()` devuelve `list[dict]` con estas claves crudas:

- `codigo` — EAN. Si el proveedor no lo entrega, ese es un problema de diseño:
  revisa cómo lo resuelven `global_pharma.py` y la tabla `proveedor_codigo_ean`.
- `nombre_producto`
- `precio` — el **precio final B2B que paga la farmacia** (con descuentos y
  bonificaciones aplicados). No el precio de lista.
- `stock` — unidades disponibles. Si el proveedor no informa stock, usa `100` como
  convención de "disponible" (igual que Mediven) y documéntalo.

No implementes normalización, upsert ni purge: `BaseScraper.run()` ya hace
extraer → normalizar → cargar → limpiar, con el guardarraíl del 80 %.

Reglas duras dentro de `extract()`:
- Un solo login por corrida. **Sin reintentos** si el login falla.
- Paralelismo bajo (mira las 6 consultas concurrentes de `gava.py` como techo).
- Si el proveedor tiene estados de producto, mapea a stock 0 todo lo que no se
  pueda pedir (precedente: Provefarma solo permite `VIGENT`).

## Paso 2 — Registro

1. Expórtala en `etl/providers/__init__.py`.
2. Agrégala al dict `PROVIDERS` de `etl/main.py`.
3. Asígnale un `provider_id` nuevo que no choque con los existentes
   (Mediven 1, Global Pharma 2, Provefarma 3, Gava 4, MIDN 5).

## Paso 3 — Credenciales

1. `etl/.env.example`: agrega `<NOMBRE>_USER` / `<NOMBRE>_PASSWORD` (sin valores).
2. Dile al usuario qué secretos crear en GitHub Secrets — tú no los pones.
3. Agrega las variables al job correspondiente de `.github/workflows/scraper_cron.yml`.
4. Si además va a alimentar el stock en vivo del frontend, el par de variables va
   también a Vercel **sin prefijo `NEXT_PUBLIC_`**, y la lectura vive en
   `src/lib/<nombre>.ts` llamada desde una Server Action.

## Paso 4 — Probar sin escribir en la base

```bash
cd etl && ../.venv/bin/python main.py --provider <nombre> --no-db
```

Revisa a mano: cantidad de productos plausible, EANs de 13 dígitos, precios en pesos
sin decimales raros, stock coherente. Solo después, corrida real sin `--no-db`.

## Paso 5 — Tests y cierre

- Test en `etl/tests/test_<nombre>.py` con la respuesta del portal mockeada
  (mira `test_gava.py` como molde corto o `test_global_pharma_correo.py` como largo).
  Nunca pegues al portal real en los tests.
- `ruff check etl && ruff format --check etl && pytest etl/tests -q`
- Actualiza la **tabla de proveedores del `README.md`** con cómo se extrae, dónde
  corre y sus quirks. Si no queda documentado ahí, se pierde.
- Si el proveedor debe entrar al aviso de precios desactualizados, verifica
  `estado_proveedores` (migración 007).