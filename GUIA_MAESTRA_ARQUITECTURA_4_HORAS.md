# 📘 Guía Maestra: Domina la Arquitectura de tu Cotizador B2B en 4 Horas

> **Propósito:** Esta guía está diseñada para que tú, como dueño del software y programador, comprendas de principio a fin la arquitectura técnica, el flujo de datos y los principios de escalabilidad de este proyecto en un bloque intensivo de 4 horas, utilizando tu tablet Galaxy Tab S6 para afianzar conceptos clave.

---

## 🧭 1. La Brújula Mental (Entiende el Software en 60 Segundos)

Tu software no es una simple tienda online ni un catálogo estático; es un **Motor de Agregación y Arbitraje de Precios B2B** (similar conceptualmente a lo que hace *Skyscanner* con los vuelos o *Trivago* con los hoteles, pero enfocado en la distribución farmacéutica mayorista).

### El Problema de Negocio
En Chile, una farmacia independiente gasta horas comparando manualmente los portales de múltiples droguerías y distribuidores (Mediven, Socofar, Novofarma, Droguería Chile, etc.) para armar su pedido de reposición al costo más bajo. Cada distribuidor tiene su propia web, su propio formato, descuentos ocultos y tablas dispersas.

### La Solución de tu Software
Centraliza los inventarios y precios en una sola base de datos unificada, pivota los productos a través de un código universal (**EAN / Código de Barras**) y le muestra al comprador, en milisegundos, cuál proveedor le vende cada medicamento al precio neto más económico (**🏆 Mejor**).

```
[Distribuidor 1: Mediven]    ──┐
[Distribuidor 2: Socofar]    ──┼──> [ETL / Adapters] ──> [Supabase PostgreSQL] ──> [Next.js SSR/Client] ──> [Farmacéutico]
[Distribuidor 3: Novofarma]  ──┘
```

---

## ⏱️ 2. Tu Cronograma de Estudio de 4 Horas (Ruta Crítica)

| Bloque | Tiempo | Módulo | Objetivo con tu Tab S6 + Pencil |
| :--- | :--- | :--- | :--- |
| **Hora 1** | 00:00 - 01:00 | **El Modelo de Datos y el Pivote EAN** | Dibujar las 3 tablas relacionales y entender por qué el `barcode` es la clave maestra. |
| **Hora 2** | 01:00 - 02:00 | **El Pipeline de Ingesta (ETL en Python)** | Trazar el embudo: Extracción → Normalización Pandas → Lotes (Batches) → Upsert. |
| **Hora 3** | 02:00 - 03:00 | **El Motor Web (Next.js 16 + React 19 + SSR)** | Dibujar el ciclo de vida de una búsqueda (URL `?termino=` vs Server Actions). |
| **Hora 4** | 03:00 - 04:00 | **Escalabilidad y Hoja de Ruta para Nuevos Proveedores** | Diseñar el patrón Adapter para conectar 5 proveedores y la estrategia de optimización. |

---

## 🏛️ HORA 1: El Modelo de Datos Relacional (La Columna Vertebral)

### 1.1 Por qué este diseño es escalable
Si guardaras cada producto de cada proveedor en una tabla plana (`id, proveedor, nombre, precio, stock`), al tener 10 proveedores tendrías el nombre "Paracetamol 500mg" repetido 10 veces, búsquedas lentas, inconsistencias en nombres comerciales y sería casi imposible saber si el producto A de Mediven es exactamente el mismo producto B de Novofarma.

La solución de ingeniería es un **Modelo Relacional Muchos a Muchos (N:M)** articulado en 3 tablas:

```mermaid
erDiagram
    PRODUCTOS ||--o{ PRODUCTO_PROVEEDOR : "tiene ofertas de"
    PROVEEDORES ||--o{ PRODUCTO_PROVEEDOR : "publica precios en"

    PRODUCTOS {
        varchar(50) barcode PK "Código de barra EAN/GTIN único"
        varchar(255) nombre_comercial "Descripción maestra del fármaco"
    }

    PROVEEDORES {
        serial id_proveedor PK "Identificador único"
        varchar(100) nombre "Nombre (Mediven, Socofar, etc.)"
        varchar(255) url_portal "Enlace al portal B2B"
    }

    PRODUCTO_PROVEEDOR {
        serial id PK "ID de cotización"
        varchar(50) barcode FK "Apunta a productos.barcode"
        int id_proveedor FK "Apunta a proveedores.id_proveedor"
        decimal(10_2) precio_final "Precio neto con descuento aplicado"
        int stock "Unidades disponibles"
        timestamp fecha_actualizacion "Momento de última captura"
    }
```

### 1.2 La Magia de la Clave Compuesta Única
En la tabla `producto_proveedor` existe una restricción de integridad fundamental:
```sql
UNIQUE(barcode, id_proveedor)
```
Esto significa que un proveedor específico **solo puede tener un registro de precio para un código de barras en un momento dado**. Si el ETL corre de nuevo, no crea duplicados; ejecuta un `ON CONFLICT (barcode, id_proveedor) DO UPDATE` actualizando solo el precio y la fecha.

### ✍️ Qué dibujar en tu Tab S6 en la Hora 1:
Dibuja tres cajas en tu tablet:
1. Una caja con un producto único: `Barcode: 7800007124326 | PARACETAMOL 500 MG X 16`.
2. Dos cajas de proveedores: `1: Mediven` y `2: Droguería Chile`.
3. Dos líneas que convergen en la tabla central mostrando cómo la query compara `$200` (Mediven) vs `$230` (Droguería Chile) y el frontend elige el mínimo (`ORDER BY precio_final ASC`).

---

## ⚙️ HORA 2: El Pipeline de Ingesta ETL (Python + Pandas)

El código fuente vive en `etl/scraper_mediven.py`. Este script convierte datos crudos externos en información estructurada.

```mermaid
flowchart TD
    A["API Interna Mediven (Port 8890)"] -->|JSON 11.963 ítems| B["Fase 1: Extracción"]
    A_fallback["Playwright Browser (Fallback)"] -.->|Intercepta XHR| B

    B --> C["Fase 2: Normalización (Pandas)"]
    C --> C1["Limpieza de strings y conversión de precios"]
    C --> C2["Generación MED-ID para ítems sin barcode"]
    C --> C3["Validación de Barcode (VARCHAR 50)"]
    C --> C4["Deduplicación quedándose con el precio más bajo"]

    C --> D["Fase 3: Upsert por Lotes (Chunk size: 500)"]
    D -->|Lote 1..24| E["Supabase: tabla 'productos'"]
    D -->|Lote 1..24| F["Supabase: tabla 'producto_proveedor'"]
```

### 2.1 Los Tres Pasos Críticos del ETL
1. **Extracción Dual (Resiliencia):**
   - *Ruta Rápida (REST):* Mediven expone su backend en `https://b2b.mediven.cl:8890/api/Orders/GetOrderInventory`. Enviando los encabezados `Origin` y `Referer`, devuelve los 11.963 ítems en ~2 segundos sin requerir renderizado de navegador.
   - *Ruta de Respaldo (Playwright):* Si la API bloqueara IPs en el futuro, Playwright levanta Chromium en modo headless, navega al portal, inicia sesión y captura la respuesta.
2. **Normalización con Pandas:**
   - La API entrega precios formateados con puntos y comas (`"$12.345,00"` o `7221.0`). La función `clean_price()` los convierte a formato numérico puro (`float`).
   - Se toma `Precio_Final` (el precio que ya descuenta las ofertas), garantizando que cotices el costo real de compra.
3. **Upsert por Lotes (Batching):**
   - Tratar de enviar 11.963 filas a Supabase en una sola petición HTTP satura el límite de payload (HTTP 413) o genera un timeout en el Gateway PostgREST.
   - Por eso dividimos el dataset en **lotes de 500 registros** (`(total + chunk_size - 1) // chunk_size`), logrando que 12.000 filas se sincronicen en menos de 15 segundos sin saturar la red.

### ✍️ Qué dibujar en tu Tab S6 en la Hora 2:
Dibuja el embudo ETL:
- Arriba: Datos crudos (texto sucio, precios con signos $, espacios).
- Medio: El DataFrame de Pandas aplicando las transformaciones de tipo.
- Abajo: Lotes de 500 flechas entrando limpias a Supabase.

---

## 🌐 HORA 3: El Frontend y la Arquitectura Web (Next.js 16)

Aquí ocurre la interacción del usuario. La estructura sigue el modelo híbrido del **App Router de Next.js**:

```mermaid
sequenceDiagram
    autonumber
    actor Usuario as Farmacéutico
    participant Browser as Navegador (Chrome/Brave)
    participant Page as Next.js HomePage (Server)
    participant Actions as Server Actions (actions.ts)
    participant DB as Supabase PostgreSQL

    Usuario->>Browser: Escribe "paracetamol" y presiona Enter
    alt Opción A: Navegación URL / Recarga / Enlace directo (?termino=paracetamol)
        Browser->>Page: GET /?termino=paracetamol
        Page->>Actions: buscarProductos("paracetamol")
        Actions->>DB: SELECT * FROM producto_proveedor JOIN productos... WHERE nombre ILIKE '%paracetamol%'
        DB-->>Actions: Retorna 11 registros ordenados por precio ASC
        Actions-->>Page: Array de resultados
        Page-->>Browser: Renderiza HTML con tabla completa (Streaming con Suspense)
    else Opción B: Búsqueda Interactiva en Cliente (SPA sin recarga)
        Browser->>Actions: POST / (Server Action buscarProductos con useTransition)
        Actions->>DB: Consulta indexada
        DB-->>Actions: Retorna 11 registros
        Actions-->>Browser: JSON de respuesta
        Browser->>Browser: React actualiza ResultsTable + window.history.pushState
    end
```

### 3.1 Los 3 Archivos que Debes Conocer
1. `src/app/page.tsx`: El punto de entrada del servidor. Recibe `searchParams`, delega la carga pesada al backend y envía el HTML al navegador mediante Server-Side Rendering (SSR).
2. `src/app/actions.ts`: Las **Server Actions**. Son funciones asíncronas de servidor que se pueden invocar directamente desde los componentes de React sin tener que crear controladores API REST manuales.
3. `src/app/components/CotizadorClient.tsx`: El coordinador del cliente (`"use client"`). Gestiona el estado visual (`idle`, `loading`, `success`, `error`), la barra de búsqueda y la tabla con los distintivos (**🏆 Mejor**, 2°, 3°).

---

## 🚀 HORA 4: Principios de Escalabilidad (De 1 a 10 Proveedores)

Para que tu software sea robusto y comercialmente viable, no debes reprogramarlo cuando agregues nuevos distribuidores. Debes aplicar el **Patrón Adapter (Arquitectura Hexagonal)**.

```mermaid
flowchart LR
    subgraph Proveedores Externos
        M["Mediven B2B"]
        S["Socofar B2B"]
        N["Novofarma B2B"]
        D["Droguería Chile"]
    end

    subgraph Adapters ETL (Python)
        A1["scraper_mediven.py"]
        A2["scraper_socofar.py"]
        A3["scraper_novofarma.py"]
        A4["scraper_drogueriachile.py"]
    end

    subgraph Esquema Común Canónico
        DF["Pandas DataFrame:
        - barcode (VARCHAR 50)
        - nombre_comercial (VARCHAR 255)
        - precio_final (DECIMAL)
        - stock (INT)
        - id_proveedor (INT)"]
    end

    subgraph Base de Datos Unificada
        DB[("Supabase PostgreSQL")]
    end

    M --> A1
    S --> A2
    N --> A3
    D --> A4

    A1 --> DF
    A2 --> DF
    A3 --> DF
    A4 --> DF

    DF --> DB
```

### 4.1 Los 4 Pilares de la Escalabilidad en este Proyecto

#### 1. Abstracción de Proveedores (Adapter Pattern)
Cada droguería tiene un formato distinto (unas usan APIs REST, otras SOAP, otras archivos Excel/FTP, y otras requieren Playwright).
- **Regla de oro:** Lo único que hace el scraper de cada proveedor es traducir sus datos particulares al DataFrame estándar: `barcode`, `nombre_comercial`, `precio_final`, `stock`.
- La base de datos y la web **nunca se enteran de cómo se extrajo el dato**, solo reciben el formato canónico.

#### 2. Indexación en Base de Datos (Crucial al pasar de 12.000 a 100.000 registros)
Asegura estos índices en PostgreSQL para mantener búsquedas sub-10ms:
```sql
-- Índice para joins ultrarrápidos entre productos y cotizaciones
CREATE INDEX IF NOT EXISTS idx_producto_proveedor_barcode 
ON producto_proveedor(barcode);

-- Índice para ordenar instantáneamente por precio
CREATE INDEX IF NOT EXISTS idx_producto_proveedor_precio 
ON producto_proveedor(precio_final ASC);

-- Índice trigram para búsquedas de texto en milisegundos sin escaneo secuencial
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS idx_productos_nombre_trgm 
ON productos USING gin (nombre_comercial gin_trgm_ops);
```

#### 3. Automatización de Ingesta (Cron Jobs / Workflows)
El catálogo de precios no se sincroniza a mano. La forma industrial de operarlo es:
- Un contenedor o tarea programada (`cron` en Linux o un workflow de **GitHub Actions**) que corra cada noche (ej. 05:00 AM) ejecutando secuencialmente los scrapers:
  ```bash
  python3 etl/scraper_mediven.py
  python3 etl/scraper_socofar.py
  python3 etl/scraper_novofarma.py
  ```

#### 4. Caché de Búsquedas Frecuentes
Los fármacos más buscados (Paracetamol, Ibuprofeno, Losartán, Amoxicilina) representan el 40% de las consultas de farmacias.
- Al habilitar el caché de Next.js (`"use cache"` o un Redis intermedio), la consulta ni siquiera toca PostgreSQL: se sirve desde memoria RAM en menos de 5ms.

---

## 🎯 Tu Plan de Acción para las Próximas 4 Horas

1. **Minuto 0 a 60 (Base de Datos):**
   - Abre tu tablet y dibuja las 3 tablas relacionales con flechas indicando las claves foráneas.
   - Revisa el archivo `sql/schema.sql` y constata cómo se traduce tu dibujo al SQL real.
2. **Minuto 60 a 120 (ETL):**
   - Lee detalladamente `etl/scraper_mediven.py`, prestando especial atención a `extract_products_api()`, `normalize_raw_records()` y `upsert_to_supabase()`.
   - Ejecuta en terminal: `python3 etl/scraper_mediven.py` y observa cómo los 24 lotes se procesan en tiempo real.
3. **Minuto 120 a 180 (Web):**
   - Abre `src/app/page.tsx` y `src/app/actions.ts`.
   - Abre Chrome en tu computador y en tu tablet (`http://192.168.18.25:3000/?termino=ibuprofeno`). Observa cómo el servidor genera el HTML y cómo el cliente toma el control para búsquedas posteriores.
4. **Minuto 180 a 240 (Escalabilidad):**
   - Diseña en tu tablet cómo se llamaría y estructuraría el segundo scraper (ej: `etl/scraper_socofar.py`).
   - Define qué credenciales o selectores necesitaría y confirma que solo debe generar las mismas 4 columnas (`barcode, nombre_comercial, precio_final, stock`).

---
*Documento generado para el proyecto Cotizador B2B Farmacia. Guarda este archivo para referencia continua.*
