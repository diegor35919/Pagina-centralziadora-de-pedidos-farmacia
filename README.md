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
 Global Pharma (web)   ─┘
        ▲
        └── GitHub Actions, lanzado por Supabase pg_cron: lunes a sábado 07:17 y 15:17 (Chile)
            · Mediven, Provefarma y Gava en servidores de GitHub
            · Global Pharma en el runner del PC de la farmacia (Cloudflare bloquea IPs de GitHub)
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

Migraciones en `sql/`: `schema.sql` (base) y `migrations/002…` a `009…` (ejecutar en orden en el SQL Editor de Supabase).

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
| **Global Pharma** | Playwright (login + selección de empresa) y API interna | **Runner local** | Sin EAN en el catálogo: se resuelve buscando en el portal cada EAN conocido (búsqueda inversa) |
| **Gava** | API JSON-RPC de Odoo 18 (login → `product.product` con EAN → `/website_sale/get_combination_info` por producto) | GitHub | Precio de cliente (el de la tienda) y stock disponible (`free_qty`). ~3.000 productos en ~2 min, 6 consultas en paralelo |
| MIDN (Droguería Ñuñoa) | Desactivado | — | Cuenta de empresa bloqueada y login con reCAPTCHA: no intenta iniciar sesión. Pedir a la droguería un catálogo exportable |

Cada proveedor es una clase en `etl/providers/` que hereda de `core/base_scraper.py`. El ciclo es siempre: **extraer → normalizar → cargar → limpiar**. La limpieza borra los precios de productos que el proveedor dejó de vender, pero **no borra nada** si la descarga trajo menos del 80 % de los precios previos o si falló algún lote de la carga.

### Stock en vivo
Al mostrar resultados, la web consulta en paralelo, y por separado, los portales de **Provefarma** y **Gava** (`verificarStockEnVivo` en `src/app/actions.ts` → `src/lib/provefarma.ts` y `src/lib/gava.ts`). Reemplaza su stock y precio por los actuales, marcados como **● en vivo**, y cada fila se actualiza apenas responde su proveedor. Las ofertas sin stock van al final y no compiten por "Mejor precio".
- Tope de tiempo: 4 s para Provefarma y 6 s para Gava, que consulta producto por producto (~0,5 s en una búsqueda normal, ~3 s con 60 productos). Si un proveedor falla, se demora o no tiene credenciales, se muestran los datos del ETL sin avisos al usuario. El motivo queda en Vercel → Logs (buscar `[Stock en vivo]`).
- Mediven no informa stock en su API, y Global Pharma bloquea las IPs de servidores (Cloudflare), así que esos dos siguen con los datos del ETL.

### Lista de pedido
Cada producto del cotizador tiene **+ Agregar** con su cantidad. En **/pedido** la lista se reparte sola por proveedor (`repartirPedido` en `src/lib/pedido.ts`), con el stock en vivo de Provefarma y Gava:
- Cada producto va al proveedor **más barato con stock suficiente**. Si ninguno tiene la cantidad completa, se divide entre proveedores; lo que falta, o lo que nadie tiene, queda en **Sin stock suficiente** y pasa al pedido siguiente al marcar el actual.
- Con precios iguales gana el proveedor que ya está en el pedido. Mediven, que no informa stock, cuenta como disponible y se marca «stock no informado».
- El proveedor se puede elegir a mano: se respeta aunque se quede sin stock (con aviso) y solo se reasigna si deja de ofrecer el producto.
- Avisos por línea: dato antiguo (más de 24 h sin actualizar), cambio de precio desde que se agregó y proveedor con un solo producto.
- **Copiar lista** por proveedor (EAN, producto y cantidad separados por tabulación) y **Exportar Excel** (`.xlsx` con resumen, una hoja por proveedor y otra con lo que quedó sin stock).
- **Marcar como pedido** guarda la foto en el historial (**/pedidos**, con su Excel). Si otro usuario cambió el pedido mientras se revisaba, no se cierra: se recarga para revisarlo de nuevo.
- **Pegar lista:** en /pedido se pegan columnas copiadas desde Excel (EAN o nombre, y cantidad; tabulación, `;` o `,`). Se revisa cada línea antes de agregar: los nombres con varias coincidencias se eligen de una lista, los repetidos se suman y lo que no existe se informa (`src/lib/lista.ts`).
- **Repetir pedido:** desde el historial agrega los mismos productos y cantidades al pedido actual, con los precios de hoy.
- **Historial:** muestra quién marcó cada pedido. Un pedido se puede **anular** (queda oculto, con quién y cuándo lo anuló) y **restaurar**.

### Aviso de precios desactualizados
Bajo el encabezado aparece un aviso si un proveedor se saltó la última corrida programada del ETL (lunes a sábado 07:17 y 15:17, con 3 h de margen), según la fecha de su actualización más reciente (`estado_proveedores` en `sql/migrations/007_aviso_anular_autor.sql`, `src/lib/actualizacion.ts`). Los proveedores sin productos, como MIDN, no se avisan. Si el ETL falla, la Action queda en rojo y GitHub envía un correo.

### Búsqueda
`buscar_productos` (`sql/migrations/006_busqueda_tolerante.sql`) ignora tildes y mayúsculas (`unaccent`) y, si no hay coincidencias exactas, muestra los nombres más parecidos (`pg_trgm`), por ejemplo "ibuprofen" o "paracetamo". Si la migración no está aplicada, la web usa la búsqueda anterior.

---

## Operación diaria

### Usuarios y condiciones de despacho
Los administradores ven **Administración** (`/admin`) en el encabezado:
- **Usuarios:** cambiar nombre y rol (administrador o usuario) y quitar acceso. Siempre queda al menos un administrador y nadie se quita el acceso a sí mismo.
- **Dar acceso:** con el correo de la persona. Si ya tiene cuenta, el acceso es inmediato; si no, queda invitada y lo obtiene automáticamente cuando se crea su cuenta en Supabase → **Authentication → Users → Add user** (marcar *Auto Confirm User*).
- **Despacho y pedido mínimo por proveedor:** el pedido suma el despacho, avisa cuánto falta para el despacho gratis o el mínimo, y mueve productos sueltos a un proveedor que ya está en el pedido cuando el despacho cuesta más que la diferencia de precio (nunca los elegidos a mano).

Los usuarios que existían antes de la migración 009 quedan como administradores.

### Respaldo diario de la base
Supabase (`pg_cron`, migración 009) lanza todos los días a las 07:00 UTC el workflow **Respaldo de la base** (`.github/workflows/respaldo_db.yml`): vuelca el esquema `public`, verifica que estén las tablas principales, lo cifra con AES-256 y lo guarda como artifact por 30 días.
- Secretos de GitHub: `SUPABASE_DB_URL` (Supabase → **Connect → Session pooler**, la URI con la contraseña de la base) y `BACKUP_PASSPHRASE` (clave para cifrar; guárdala también fuera de GitHub, sin ella el respaldo no se puede abrir).
- Restaurar: descargar el artifact desde la corrida en Actions y luego
  ```bash
  gpg --decrypt respaldo-AAAA-MM-DD_HHMM.dump.gpg > respaldo.dump
  pg_restore --clean --if-exists --no-owner --no-privileges --dbname "$SUPABASE_DB_URL" respaldo.dump
  ```
  Las cuentas de usuario viven en Supabase Auth y no se incluyen: al restaurar en un proyecto nuevo hay que crearlas de nuevo.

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

### Runner local (Global Pharma)
El PC de la farmacia está registrado como runner `farmacia-pc` (etiqueta `farmacia-local`) y corre como servicio de systemd.
- **Tiene que estar prendido a las 07:17 y 15:17.** Si está apagado, el job queda en cola y GitHub lo cancela a las 24 h.
- Estado: `sudo systemctl status 'actions.runner.*'` o GitHub → Settings → Actions → Runners.
- Reiniciar: `cd ~/actions-runner && sudo ./svc.sh stop && sudo ./svc.sh start`.

### Cambiar una contraseña de proveedor
Actualizar el valor en `etl/.env` (local) **y** en GitHub → Settings → Secrets and variables → Actions (o `gh secret set NOMBRE`).

### Si los precios se ven viejos
La web marca en ámbar (⚠) todo precio con más de 24 h. Revisar en Actions la última corrida de ese proveedor y, para Global Pharma, que el PC y el runner estén encendidos.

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
3. **Frontend**: ESLint y `npm audit --audit-level=high`.
4. **Approval Gate**: solo pasa si todo lo anterior pasó.

Antes de abrir un PR:
```bash
.venv/bin/ruff check etl && .venv/bin/ruff format --check etl && .venv/bin/python -m pytest etl/tests -q
npm run lint && npx tsc --noEmit && npm run build
```

**Deploy:** Vercel publica automáticamente cada merge a `main` (`vercel.json`: un solo proyecto Next.js; `.vercelignore` excluye el ETL). Variables en Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` y, para el stock en vivo, `PROVEFARMA_USER`, `PROVEFARMA_PASSWORD`, `GAVA_USER` y `GAVA_PASSWORD` (después de agregarlas: Redeploy). **Nunca** la `service_role`.
