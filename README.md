# 💊 Cotizador B2B para Farmacia

Sistema de cotización centralizada que compara precios de medicamentos entre distintos proveedores (droguerías/laboratorios) en tiempo real, unificando el catálogo estrictamente por **código de barras EAN**.

---

## 🏗 Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Frontend | React, Next.js 14 (App Router), TypeScript |
| Estilos | Tailwind CSS |
| Backend | Next.js Server Actions |
| Base de datos | PostgreSQL vía **Supabase** |
| ETL / Scraping | Python 3.11+, Playwright (async), Pandas |

---

## 📁 Estructura del Proyecto

```
farmaciaPedidos/
├── sql/
│   └── schema.sql              # Schema PostgreSQL + datos de ejemplo
├── etl/
│   ├── scraper_mediven.py      # Script ETL principal (Playwright + Supabase)
│   ├── requirements.txt        # Dependencias Python
│   └── .env.example            # Variables de entorno ETL
├── src/
│   ├── types/
│   │   └── index.ts            # Interfaces TypeScript globales
│   ├── lib/
│   │   └── supabase/
│   │       ├── server.ts       # Cliente Supabase para Server Components
│   │       └── client.ts       # Cliente Supabase para Client Components
│   └── app/
│       ├── layout.tsx          # Layout raíz
│       ├── globals.css         # Estilos globales
│       ├── page.tsx            # Página principal (Server Component)
│       ├── actions.ts          # Server Actions (búsqueda con JOIN SQL)
│       └── components/
│           ├── CotizadorClient.tsx  # Orquestador de estado (Client)
│           ├── SearchBar.tsx        # Campo de búsqueda
│           ├── ResultsTable.tsx     # Tabla de resultados
│           ├── StatsBar.tsx         # Estadísticas del catálogo
│           └── LoadingSpinner.tsx   # Indicador de carga
└── .env.local.example          # Variables de entorno Next.js
```

---

## 🚀 Configuración Inicial

### 1. Configurar Supabase

1. Crea un proyecto en [supabase.com](https://supabase.com)
2. Ve a **SQL Editor** y ejecuta el schema:

```bash
# Copiar y pegar el contenido de sql/schema.sql en el SQL Editor de Supabase
```

3. Copia las credenciales desde **Project Settings → API**

### 2. Configurar el Frontend (Next.js)

```bash
# Instalar dependencias (ya instaladas si clonaste el repo)
npm install

# Crear archivo de variables de entorno
cp .env.local.example .env.local
```

Edita `.env.local` con tus credenciales de Supabase:

```env
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu_anon_key_aqui
```

### 3. Ejecutar en desarrollo

```bash
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000) en tu navegador.

---

## 🐍 Configurar el ETL Python

### 1. Crear entorno virtual e instalar dependencias

```bash
cd etl/
python -m venv venv
source venv/bin/activate   # Linux/macOS
# venv\Scripts\activate   # Windows

pip install -r requirements.txt
playwright install chromium
```

### 2. Configurar variables de entorno

```bash
cp .env.example .env
```

Edita `etl/.env`:

```env
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_KEY=tu_service_role_key   # Usar service_role para ETL
MEDIVEN_EMAIL=tu_email@farmacia.com
MEDIVEN_PASSWORD=tu_password
MEDIVEN_PROVEEDOR_ID=1
```

### 3. Ejecutar el script ETL

```bash
# Modo normal (requiere acceso al portal Mediven)
python scraper_mediven.py

# Modo demo/prueba con datos simulados
MOCK_DATA=1 python scraper_mediven.py
```

---

## 🗄 Schema de Base de Datos

```sql
-- Catálogo maestro (clave primaria: EAN)
productos (barcode PK, nombre_comercial)

-- Proveedores registrados
proveedores (id_proveedor PK, nombre, url_portal)

-- Precios y stock por proveedor (relación N:M)
producto_proveedor (id PK, barcode FK, id_proveedor FK, precio_final, stock, fecha_actualizacion)
  UNIQUE(barcode, id_proveedor)
```

### Query de cotización (referencia)

```sql
SELECT
    prod.nombre_comercial,
    prov.nombre          AS nombre_proveedor,
    pp.precio_final,
    pp.stock,
    pp.fecha_actualizacion
FROM producto_proveedor pp
JOIN productos   prod ON pp.barcode       = prod.barcode
JOIN proveedores prov ON pp.id_proveedor  = prov.id_proveedor
WHERE prod.barcode           = '7801234567890'   -- Búsqueda exacta EAN
   OR prod.nombre_comercial ILIKE '%paracetamol%' -- Búsqueda por nombre
ORDER BY pp.precio_final ASC;
```

---

## 📊 Lógica de Upsert (ETL)

El script ETL realiza un **upsert inteligente** en dos pasos:

1. **`productos`** → `ON CONFLICT (barcode) DO NOTHING`  
   Inserta nuevos productos sin sobrescribir descripciones existentes.

2. **`producto_proveedor`** → `ON CONFLICT (barcode, id_proveedor) DO UPDATE`  
   Actualiza precio, stock y fecha de actualización si el producto ya existía para ese proveedor.

---

## ✨ Funcionalidades

- 🔍 **Búsqueda dual**: por nombre comercial (ILIKE) o código EAN exacto
- 🏆 **Precio más bajo destacado**: la primera fila siempre es el proveedor más económico
- 📱 **Responsive**: vista de tabla en escritorio y tarjetas en móvil
- 📊 **Estadísticas en tiempo real**: total de productos, proveedores y última actualización
- ♿ **Accesible**: semántica HTML correcta, foco visible, roles ARIA
- 🔄 **Multiproveedor**: arquitectura lista para agregar nuevos proveedores

---

## 🔧 Scripts disponibles

```bash
npm run dev      # Servidor de desarrollo con hot reload
npm run build    # Build de producción
npm run start    # Servidor de producción
npm run lint     # Linting con ESLint
```

---

## 📈 Agregar un Nuevo Proveedor

1. Insertar en la tabla `proveedores`:
```sql
INSERT INTO proveedores (nombre, url_portal)
VALUES ('Nuevo Proveedor', 'https://portal.nuevoproveedor.cl');
```

2. Duplicar `etl/scraper_mediven.py` como `etl/scraper_<proveedor>.py`
3. Ajustar los selectores de login y tabla según el portal del proveedor
4. Configurar `.env` con las nuevas credenciales y el `PROVEEDOR_ID` correspondiente

---

## 🛡 Seguridad

- Las claves `service_role` de Supabase **nunca** se exponen al cliente
- El frontend usa únicamente la clave `anon` (segura para el browser)
- Las Server Actions ejecutan en el servidor, evitando exposición de queries SQL
- Las Row Level Security (RLS) de Supabase pueden activarse para mayor seguridad

---

*Desarrollado para uso interno de farmacia — Sistema B2B de comparación de precios.*
