# 💊 Cotizador B2B para Farmacia

Compara los precios de las droguerías para la farmacia. Un ETL descarga dos veces al día los catálogos de los proveedores, los une por **código de barras (EAN)** y los guarda en Supabase. La web muestra, por producto, qué proveedor lo vende más barato.

**Producción:** https://pagina-centralziadora-de-pedidos-fa.vercel.app (requiere login)

---

## Arquitectura

```
 Portales de droguerías          ETL (Python, etl/)                 Supabase            Frontend (Next.js, src/)
 ──────────────────────    ──────────────────────────────    ─────────────────    ────────────────────────────
 Mediven (API v4)      ─┐                                                           Vercel · login obligatorio
 Provefarma (Salesforce)├─► extraer → normalizar → cargar ─► PostgreSQL + RLS ◄──  búsqueda por nombre o EAN,
 Gava (Odoo JSON-RPC)   │   (providers/) (pandas)  (upsert)   + Supabase Auth       resultados agrupados por producto
 Global Pharma (correo)─┘
        ▲
        └── GitHub Actions, lanzado por Supabase pg_cron: lunes a sábado 07:17 y 15:17 (Chile)
            · Todos en servidores de GitHub
            · Global Pharma además cada 2 h (09:17–23:17): carga el Excel diario solo si llegó uno nuevo
```

| Capa | Tecnología |
|---|---|
| Frontend | Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind 4 |
| Auth | Supabase Auth (correo + contraseña, sin registro público) |
| Base de datos | Supabase PostgreSQL con Row Level Security |
| ETL | Python 3.12, requests, Playwright, pandas |
| CI/CD | GitHub Actions (calidad + ETL programado), Vercel (deploy del frontend) |

### Base de datos

| Tabla | Contenido |
|---|---|
| `productos` | Catálogo maestro: `barcode` (EAN, clave) y nombre |
| `proveedores` | Mediven (1), Global Pharma (2), Provefarma (3), Gava (4), MIDN (5) |
| `producto_proveedor` | Precio y stock de cada producto en cada proveedor |
| `proveedor_codigo_ean` | EAN → código interno del proveedor: Global Pharma (su catálogo no trae EAN) y Provefarma (ID Salesforce, para el stock en vivo) |
| `usuarios_farmacia` | Usuarios autorizados a ver el cotizador |
| `pedidos`, `pedido_items`, `pedido_lineas` | Lista de pedido compartida: el borrador (un solo pedido abierto), sus productos y, al marcarlo como pedido, la foto final por proveedor |

Migraciones en `sql/`: `schema.sql` (base) y `migrations/002…` a `010…` (ejecutar en orden en el SQL Editor de Supabase).

### Seguridad

- **Login obligatorio:** `src/proxy.ts` redirige a `/login` sin sesión, y cada Server Action vuelve a validar la sesión.
- **RLS:** solo los usuarios en `usuarios_farmacia` pueden leer catálogo y precios. Una cuenta nueva no ve nada hasta que se agrega a esa tabla.
- **Claves:** el frontend usa solo la clave pública de Supabase. La `service_role` la usa únicamente el ETL (GitHub Secrets / `etl/.env`) y **nunca** va en Vercel.
- **Credenciales de proveedores en Vercel:** `PROVEFARMA_USER` / `PROVEFARMA_PASSWORD` y `GAVA_USER` / `GAVA_PASSWORD` se usan solo en el servidor (Server Action) para el stock en vivo; no llevan prefijo `NEXT_PUBLIC_` y nunca llegan al navegador.

---

## Proveedores

| Proveedor | Cómo se extrae | Dónde corre | Notas |
|---|---|---|---|
| **Mediven** | API del portal v4 (`B2BAuthService.Login` → JWT → `B2BService/GetInventario`) | GitHub | Precios del cliente con descuento. No informa stock: se guarda 100 = "Disponible" |
| **Provefarma** | API Salesforce Commerce (login → categorías → productos → precios) | GitHub | Todas las categorías. Solo el estado `VIGENT` se puede pedir: `NOCOMP`, `NOCOMI`, etc. se guardan con stock 0 aunque informen unidades. **Stock en vivo** en la web |
| **Global Pharma** | Excel diario del correo *"LISTA DE PRECIOS ACTUALIZADA GLOBAL PHARMA"* (IMAP, solo lectura) | GitHub | EAN, stock sumado por lotes y **precio final B2B** (con bonificaciones). Solo acepta correos de `@global-pharma.cl` y no carga si el Excel trae menos de 1.000 productos. Respaldo manual: `global_pharma_portal` (Playwright en el runner local) |
| Global Pharma (portal, respaldo) | Playwright (login + selección de empresa) y API interna | **Runner local** | Sin EAN en el catálogo: se resuelve buscando en el portal cada EAN conocido (búsqueda inversa) |
| **Gava** | API JSON-RPC de Odoo 18 (login → `product.product` con EAN → `/website_sale/get_combination_info` por producto) | GitHub | Precio de cliente (el de la tienda) y stock disponible (`free_qty`). ~3.000 productos en ~2 min, 6 consultas en paralelo |
| MIDN (Droguería Ñuñoa) | Desactivado | — | Cuenta de empresa bloqueada y login con reCAPTCHA: no intenta iniciar sesión. Pedir a la droguería un catálogo exportable |

Cada proveedor es una clase en `etl/providers/` que hereda de `core/base_scraper.py`. El ciclo es siempre: **extraer → normalizar → cargar → limpiar**. La limpieza borra los precios de productos que el proveedor dejó de vender, pero **no borra nada** si la descarga trajo menos del 80 % de los precios previos o si falló algún lote de la carga.

**Historial de precios:** un trigger en `producto_proveedor` guarda en `precio_historial` cada vez que cambia el precio de un producto en un proveedor (no una fila por corrida). Parte con los precios del día en que se aplicó `sql/migrations/012_historial_precios.sql`; los precios en vivo no se registran.

### Stock en vivo
Al mostrar resultados, la web consulta en paralelo, y por separado, los portales de **Provefarma** y **Gava** (`verificarStockEnVivo` en `src/app/actions.ts` → `src/lib/provefarma.ts` y `src/lib/gava.ts`). Reemplaza su stock y precio por los actuales, marcados como **● en vivo**, y cada fila se actualiza apenas responde su proveedor. Las ofertas sin stock van al final y no compiten por "Mejor precio".
- Tope de tiempo: 4 s para Provefarma y 6 s para Gava, que consulta producto por producto (~0,5 s en una búsqueda normal, ~3 s con 60 productos). Si un proveedor falla, se demora o no tiene credenciales, se muestran los datos del ETL sin avisos al usuario. El motivo queda en Vercel → Logs (buscar `[Stock en vivo]`).
- Mediven no informa stock en su API, y Global Pharma se carga desde su Excel diario, así que esos dos siguen con los datos del ETL. El aviso de desactualizado le da a Global Pharma 48 h de margen porque el correo llega a horas variables.

### Global Pharma por correo
1. Una cuenta de Gmail dedicada (con verificación en 2 pasos) y una **contraseña de aplicación**.
2. En el Gmail de la farmacia, un filtro que reenvía a esa cuenta los correos de `global-pharma.cl` con asunto *"LISTA DE PRECIOS ACTUALIZADA GLOBAL PHARMA"*.
3. Secretos de GitHub: `GP_CORREO_USER` (la cuenta dedicada) y `GP_CORREO_APP_PASSWORD`.
4. `sql/migrations/009_global_pharma_correo.sql` programa la revisión cada 2 horas. Si no hay correo nuevo, la corrida termina como *SIN NOVEDADES* (no es error).
5. Global Pharma no siempre usa el mismo asunto ("ACTUALIZADA", "ACTUALIZADOS", "DE PRECIOS DE PRECIOS"), así que el filtro usa solo `LISTA PRECIOS`. Si un correo no se reenvía, se puede **reenviar a mano** desde una dirección autorizada en la variable de GitHub `GP_CORREO_REENVIADORES` (separadas por coma).

### Lista de pedido
Cada producto del cotizador tiene **+ Agregar** con su cantidad. En **/pedido** la lista se reparte sola por proveedor (`repartirPedido` en `src/lib/pedido.ts`), con el stock en vivo de Provefarma y Gava:
- Cada producto va al proveedor **más barato con stock suficiente**. Si ninguno tiene la cantidad completa, se divide entre proveedores; lo que falta, o lo que nadie tiene, queda en **Sin stock suficiente** y pasa al pedido siguiente al marcar el actual.
- Con precios iguales gana el proveedor que ya está en el pedido. Mediven, que no informa stock, cuenta como disponible y se marca «stock no informado».
- El proveedor se puede elegir a mano: se respeta aunque se quede sin stock (con aviso) y solo se reasigna si deja de ofrecer el producto.
- Avisos por línea: dato antiguo (más de 24 h sin actualizar), cambio de precio desde que se agregó y proveedor con un solo producto.
- **Copiar lista** por proveedor (EAN, producto y cantidad separados por tabulación) y **Exportar Excel** (`.xlsx` con resumen, una hoja por proveedor y otra con lo que quedó sin stock).
- **Marcar como pedido** guarda la foto en el historial (**/pedidos**, con su Excel). Si otro usuario cambió el pedido mientras se revisaba, no se cierra: se recarga para revisarlo de nuevo.
- **Pegar lista:** en /pedido se pegan columnas copiadas desde Excel (EAN o nombre, y cantidad; tabulación, `;` o `,`). Se revisa cada línea antes de agregar: los nombres con varias coincidencias se eligen de una lista, los repetidos se suman y lo que no existe se informa (`src/lib/lista.ts`).
- **Añadir al carrito:** en /pedido, Gava y Provefarma tienen **🛒 Añadir al carrito**: pone los productos de ese proveedor en el carrito de su portal con la cantidad exacta (si ya estaban, la actualiza) y **no compra nada**; luego se revisa y confirma en el portal (`src/app/carrito-actions.ts`). Mediven guarda el pedido en el navegador, así que tiene **Copiar para Mediven** (columnas `BARCODE`, `DESCRIPCION`, `CANTIDAD`) para pegar en su pantalla de Pedido. Global Pharma no se puede desde el servidor (Cloudflare): se usa **Copiar lista**.
- **Una línea por producto y proveedor:** si el mismo producto se agrega eligiendo distintos proveedores, queda una línea en cada uno (y una más si se agrega en automático); agregarlo de nuevo con el mismo proveedor suma la cantidad (`sql/migrations/010_lineas_por_proveedor.sql`).
- **Repetir pedido:** desde el historial agrega los mismos productos y cantidades al pedido actual, **con el mismo proveedor de cada línea** y los precios de hoy.
- **Precios netos:** los 4 proveedores entregan precios sin IVA y así se comparan. El pedido, el historial y el Excel muestran además el total con IVA (19 %); el portal redondea el IVA por línea, así que puede diferir en uno o dos pesos.
- **Nombre del pedido (opcional):** se escribe arriba del pedido actual o con **✏️ Nombrar** en el historial; aparece en el título del Excel (`sql/migrations/011_nombre_pedidos.sql`).
- **Historial:** muestra quién marcó cada pedido. Un pedido se puede **anular** (queda oculto, con quién y cuándo lo anuló) y **restaurar**.

### Aviso de precios desactualizados
Bajo el encabezado aparece un aviso si un proveedor se saltó la última corrida programada del ETL (lunes a sábado 07:17 y 15:17, con 3 h de margen), según la fecha de su actualización más reciente (`estado_proveedores` en `sql/migrations/007_aviso_anular_autor.sql`, `src/lib/actualizacion.ts`). Los proveedores sin productos, como MIDN, no se avisan. Si el ETL falla, la Action queda en rojo y GitHub envía un correo.

### Búsqueda
`buscar_productos` (`sql/migrations/006_busqueda_tolerante.sql`) ignora tildes y mayúsculas (`unaccent`) y, si no hay coincidencias exactas, muestra los nombres más parecidos (`pg_trgm`), por ejemplo "ibuprofen" o "paracetamo". Si la migración no está aplicada, la web usa la búsqueda anterior.

---

## Operación diaria

### Agregar un usuario de la farmacia
1. Supabase → **Authentication → Users → Add user** (marcar *Auto Confirm User*).
2. Supabase → **SQL Editor**:
   ```sql
   INSERT INTO usuarios_farmacia (user_id, nombre)
   SELECT id, 'Nombre' FROM auth.users WHERE email = 'correo@ejemplo.cl';
   ```
Para quitar el acceso: `DELETE FROM usuarios_farmacia WHERE user_id = (SELECT id FROM auth.users WHERE email = '…');`

### Programación del ETL
El cron de GitHub Actions no disparaba las corridas programadas, así que las lanza **Supabase** (`pg_cron` + `pg_net`, `sql/migrations/008_cron_etl_supabase.sql`): lunes a sábado a las 10:17 y 18:17 UTC llama a la API de GitHub para iniciar el workflow.
- Necesita un token de GitHub *fine-grained* con acceso solo a este repositorio y permiso **Actions: Read and write**, guardado en Vault:
  ```sql
  SELECT vault.create_secret('<token>', 'github_etl_token');
  ```
- Para cambiarlo cuando venza: `SELECT vault.update_secret((SELECT id FROM vault.secrets WHERE name = 'github_etl_token'), '<token nuevo>');`
- Probar a mano: `SELECT lanzar_etl('gava');` y revisar que aparezca la corrida en Actions. La respuesta de GitHub queda en `net._http_response` (204 = aceptada).
- Ver las tareas y sus últimas ejecuciones: `SELECT * FROM cron.job;` y `SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;`

### Ver o lanzar el ETL
- GitHub → **Actions → ETL Scrapers Cron**: historial, logs en vivo y **Run workflow** para lanzarlo a mano (todos o un proveedor).
- Si un proveedor con credenciales no trae datos, la corrida queda en **rojo** y GitHub avisa por correo.
- Si falla el login de Global Pharma, la corrida guarda una captura y el HTML de la página como artifact (`scraper-debug-…`).

### Runner local (respaldo de Global Pharma por el portal)
Solo se usa si se lanza a mano **Run workflow → `global_pharma_portal`**, por ejemplo si Global Pharma deja de enviar el correo. El PC de la farmacia está registrado como runner `farmacia-pc` (etiqueta `farmacia-local`) y corre como servicio de systemd; tiene que estar prendido mientras corre.
- Estado: `sudo systemctl status 'actions.runner.*'` o GitHub → Settings → Actions → Runners.
- Reiniciar: `cd ~/actions-runner && sudo ./svc.sh stop && sudo ./svc.sh start`.

### Cambiar una contraseña de proveedor
Actualizar el valor en `etl/.env` (local) **y** en GitHub → Settings → Secrets and variables → Actions (o `gh secret set NOMBRE`).

### Si los precios se ven viejos
La web marca en ámbar (⚠) todo precio con más de 24 h. Revisar en Actions la última corrida de ese proveedor y, para Global Pharma, que haya llegado el correo del día a la cuenta dedicada.

---

## Desarrollo local

```bash
# Frontend
cp .env.example .env        # completar con las claves públicas de Supabase
npm install
npm run dev                 # http://localhost:3000

# ETL
python3 -m venv .venv
.venv/bin/pip install -r etl/requirements-dev.txt
.venv/bin/playwright install chromium
cp etl/.env.example etl/.env  # completar credenciales
cd etl
../.venv/bin/python main.py --provider mediven --no-db   # prueba sin escribir en Supabase
../.venv/bin/python main.py --provider mediven,provefarma # carga real
```

Opciones de `main.py`: `--provider all|mediven|provefarma|global_pharma|gava|midn` (varios separados por coma), `--no-db` (dry-run), `--chunk-size N`.

### Agregar un proveedor nuevo
1. Crear `etl/providers/<nombre>.py` con una clase que herede de `BaseScraper` e implemente `extract()`, devolviendo dicts con `codigo` (EAN), `nombre_producto`, `precio` y `stock`.
2. Registrarla en `etl/providers/__init__.py` y en `PROVIDERS` de `etl/main.py`.
3. Agregar credenciales a `etl/.env.example`, a GitHub Secrets y al job correspondiente de `.github/workflows/scraper_cron.yml`.
4. **Antes del primer login**, revisar sin credenciales si el portal tiene captcha o protección antibots: descargar la página de login y buscar `recaptcha`, `hcaptcha`, `turnstile` o `cf-chl`. Si lo tiene, no automatizarlo: pedir al proveedor un catálogo exportable o una API.
5. Un solo login por corrida y **sin reintentos** si falla (evita bloquear la cuenta); pocas consultas en paralelo.
6. Probar con `--no-db` antes de la carga real.

---

## Calidad y CI/CD

**`devsecops-ci.yml`** corre en cada PR y push a `main`:

1. **Gitleaks**: secretos filtrados en el historial.
2. **Python**: Ruff (lint + formato), Bandit (SAST), pip-audit (CVEs) y **pytest** (`etl/tests`).
3. **Frontend**: `tsc --noEmit`, ESLint, `npm test` y `npm audit --audit-level=high`.
4. **Approval Gate**: solo pasa si todo lo anterior pasó.

`main` está protegida con un ruleset: no se puede hacer push directo, todo entra por PR y el merge exige que pasen los checks.

Antes de abrir un PR: `/pre-pr` en Claude Code (`.claude/commands/pre-pr.md`) corre todas las verificaciones locales, incluido `npm run build`. Para integrar un proveedor nuevo está la skill `agregar-proveedor` (`.claude/skills/`).

**Deploy:** Vercel publica automáticamente cada merge a `main` (`vercel.json`: un solo proyecto Next.js; `.vercelignore` excluye el ETL). Variables en Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` y, para el stock en vivo, `PROVEFARMA_USER`, `PROVEFARMA_PASSWORD`, `GAVA_USER` y `GAVA_PASSWORD` (después de agregarlas: Redeploy). **Nunca** la `service_role`.
