# Plan de Desarrollo: Cotizador Centralizado B2B para Farmacia 

**Objetivo del Proyecto**
Desarrollar una plataforma web interna que permita buscar medicamentos y calcular automáticamente qué proveedor (droguería o laboratorio) ofrece el precio más bajo. La unificación del catálogo se realizará estrictamente mediante el código de barras estándar (EAN / Barcode) presente en los portales de los proveedores, descartando el cruce por nombres comerciales o base de datos del ISP.

## 1. Stack Tecnológico Definido
*   **Frontend:** React, Next.js, TypeScript, Tailwind CSS.
*   **Backend & Base de Datos:** PostgreSQL (vía Supabase para aprovechar la API autogenerada y la autenticación).
*   **Extracción de Datos (Scraping/ETL):** Python usando Playwright (para navegación *headless* autenticada) y Pandas (para limpieza y estructuración de datos).

## 2. Arquitectura de Base de Datos (PostgreSQL)
El sistema se basa en una relación de "muchos a muchos" normalizada para evitar duplicidad de productos y mantener un registro histórico de precios por proveedor.

```sql
-- 1. Catálogo Maestro de Productos
CREATE TABLE productos (
    barcode VARCHAR(50) PRIMARY KEY, -- Identificador unívoco EAN
    nombre_comercial VARCHAR(255) NOT NULL
);

-- 2. Entidades de Proveedores
CREATE TABLE proveedores (
    id_proveedor SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    url_portal VARCHAR(255)
);

-- 3. Tabla Intermedia (Precios y Stock Dinámico)
CREATE TABLE producto_proveedor (
    id SERIAL PRIMARY KEY,
    barcode VARCHAR(50) REFERENCES productos(barcode),
    id_proveedor INT REFERENCES proveedores(id_proveedor),
    precio_final DECIMAL(10,2) NOT NULL,
    stock INT DEFAULT 0,
    fecha_actualizacion TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(barcode, id_proveedor) 
);

-- Inserción del proveedor inicial para pruebas
INSERT INTO proveedores (nombre, url_portal) VALUES ('Mediven', 'https://b2b.mediven.cl');
```

## 3. Estrategia de Extracción e Ingesta (ETL)
El proveedor inicial (Mediven) opera bajo un portal B2B cerrado. El script de Python debe contemplar el siguiente flujo:

1.  **Autenticación Automática:** Usar Playwright para inyectar credenciales, resolver el login y mantener la sesión activa (manejo de cookies/tokens).
2.  **Interceptación o Scraping:** Revisar la red (Network/XHR) durante la sesión. Si el portal devuelve JSON, consumir ese endpoint directamente. Si renderiza en HTML tradicional, extraer visualmente las columnas `Barcode`, `Descripción`, `Precio` y `Stock`.
3.  **Lógica de Upsert en PostgreSQL:** El script debe enviar los datos a Supabase utilizando la cláusula `ON CONFLICT` para no duplicar datos y actualizar solo los precios.
    *   En `productos`: `ON CONFLICT (barcode) DO NOTHING`.
    *   En `producto_proveedor`: `ON CONFLICT (barcode, id_proveedor) DO UPDATE SET precio_final = EXCLUDED.precio_final, stock = EXCLUDED.stock, fecha_actualizacion = EXCLUDED.fecha_actualizacion`.

## 4. Lógica SQL de Cotización y Comparación
El motor de búsqueda en el frontend de Next.js ejecutará una consulta relacional que cruce el código de barras buscado con todos sus proveedores asociados, devolviendo siempre la opción más económica en la primera posición.

```sql
SELECT 
    prod.nombre_comercial,
    prov.nombre AS nombre_proveedor,
    pp.precio_final,
    pp.stock,
    pp.fecha_actualizacion
FROM producto_proveedor pp
JOIN productos prod ON pp.barcode = prod.barcode
JOIN proveedores prov ON pp.id_proveedor = prov.id_proveedor
WHERE pp.barcode = 'AQUI_EL_CODIGO_BUSCADO' -- O usar un ILIKE para buscar por nombre
ORDER BY pp.precio_final ASC;
```

## 5. Tareas a Ejecutar por el LLM (Fases de Código)
Por favor, genera el código paso a paso cubriendo las siguientes áreas:

1.  **Script ETL (Python):** Generar el script con Playwright y el cliente de Supabase con una plantilla estructurada para hacer login en un portal B2B genérico, extraer una tabla y realizar el Upsert masivo de los datos.
2.  **Backend/Consultas (Next.js):** Desarrollar las Server Actions o funciones de Supabase en Next.js para ejecutar la consulta de búsqueda (`JOIN` entre las tres tablas).
3.  **Frontend (UI):** Crear el componente principal en React/Tailwind con un campo de búsqueda (por texto o código EAN) y una tabla limpia que renderice los resultados ordenados por precio de menor a mayor.