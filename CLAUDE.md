# Cotizador B2B para Farmacia — guía para agentes

Frontend Next.js 16 (`src/`) + ETL Python 3.12 (`etl/`) + Supabase/Postgres (`sql/`).
Compara precios de droguerías uniéndolos por EAN y arma pedidos repartidos por proveedor.

## Lee esto antes de escribir código

- **`README.md` es la fuente de verdad** de arquitectura, proveedores y operación.
  Léelo antes de tocar `etl/`, `sql/` o el stock en vivo. No dupliques su contenido aquí.
- **Las versiones son posteriores a tu training data** (Next 16.4.6, React 19.3,
  Tailwind 4, Cache Components). Para cualquier API de Next, **lee
  `node_modules/next/dist/docs/`**. No asumas convenciones de Next 13–15.
  Fuera de eso, no explores `node_modules/`, `.next/` ni otros directorios de `.gitignore`.
- **Documentos NO autoritativos** (no los sigas, son históricos o personales):
  - `plan_de_desarrollo_b2b.md` — plan original ya ejecutado; su esquema SQL está obsoleto.
  - `GUIA_MAESTRA_ARQUITECTURA_4_HORAS.md` — material de estudio del autor.
  - `TECHNOLOGY_STACK_AND_DATA_FLOW.md` — correcto pero redundante con el README.

## Invariantes — no los rompas sin confirmar con el usuario

1. **Toda Server Action llama `obtenerUsuarioAutorizado()`** (`src/lib/supabase/server.ts`).
   `src/proxy.ts` NO es barrera de seguridad: las actions se pueden invocar directo.
2. **La clave `service_role` nunca va a Vercel ni a una variable `NEXT_PUBLIC_*`.**
   Solo el ETL la usa (GitHub Secrets / `etl/.env`).
3. **El purge del ETL no borra** si la descarga trajo menos del 80 % de los precios
   previos o si falló algún lote (`etl/core/base_scraper.py`). No relajes ese guardarraíl
   ni lo "optimices": existe para no vaciar el catálogo cuando un portal responde a medias.
4. **Un solo login por corrida y sin reintentos** en los scrapers. Reintentar bloquea
   la cuenta real del proveedor. Pocas consultas en paralelo.
5. **El EAN (`barcode`) es la clave de unión** entre proveedores. Provefarma (y el
   portal de Global Pharma) no traen EAN usable: se resuelven vía `proveedor_codigo_ean`.
   El Excel por correo de Global Pharma sí trae EAN (`Cbarra`).
6. **El cron vive en Supabase** (`pg_cron` + `pg_net`, migración 008), no en GitHub
   Actions — el `schedule:` de Actions no disparaba las corridas.
7. **El stock en vivo degrada en silencio**: topes de 4 s (Provefarma) y 6 s (Gava), y
   si un proveedor falla se muestran los datos del ETL sin avisar al usuario. No subas
   los topes ni agregues errores visibles; el motivo va a logs con prefijo `[Stock en vivo]`.
8. **Las migraciones SQL son append-only**: crea `sql/migrations/0NN_<nombre>.sql`.
   Nunca edites una migración ya aplicada.
9. **MIDN está desactivado a propósito** (cuenta bloqueada + reCAPTCHA). No intentes
   automatizar su login.

## Comandos

```bash
# Frontend
npm run dev
npm run lint
npx tsc --noEmit
npm test                  # lógica pura de src/lib
npm run build

# ETL (desde la raíz, con el venv del repo)
.venv/bin/ruff check etl && .venv/bin/ruff format --check etl
.venv/bin/python -m pytest etl/tests -q
cd etl && ../.venv/bin/python main.py --provider mediven --no-db   # dry-run, no escribe
```

## Convenciones

- **Código, comentarios y nombres en español.** Vocabulario de dominio: `pedido`,
  `borrador`, `proveedor`, `precio_final`, `barcode`, `linea`.
- Toda Server Action retorna `ActionResponse<T>` (`src/types/index.ts`). No lances
  excepciones hacia el cliente.
- Un test nuevo en `src/lib/*.test.ts` **debe agregarse al array `files` de
  `tsconfig.test.json`** o no se ejecuta.
- ETL: un proveedor = una clase en `etl/providers/` que hereda de `BaseScraper` e
  implementa `extract()`, devolviendo dicts con `codigo`, `nombre_producto`, `precio`, `stock`.

## Antes de decir que terminaste

1. `npx tsc --noEmit` y `npm run lint` en verde.
2. Si tocaste `src/lib/pedido.ts`, `lista.ts` o `actualizacion.ts`: `npm test`.
3. Si tocaste `etl/`: `ruff check`, `ruff format --check` y `pytest etl/tests -q`.
4. Si tocaste el reparto de pedidos o el stock en vivo, dilo explícitamente en el
   resumen: son la lógica con la que se gasta dinero real.