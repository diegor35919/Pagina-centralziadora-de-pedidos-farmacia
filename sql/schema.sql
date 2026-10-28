-- ============================================================
-- Cotizador B2B para Farmacia - Schema PostgreSQL / Supabase
-- ============================================================

-- 1. Catálogo Maestro de Productos
CREATE TABLE IF NOT EXISTS productos (
    barcode         VARCHAR(50)  PRIMARY KEY,
    nombre_comercial VARCHAR(255) NOT NULL
);

-- 2. Entidades de Proveedores
CREATE TABLE IF NOT EXISTS proveedores (
    id_proveedor SERIAL      PRIMARY KEY,
    nombre       VARCHAR(100) NOT NULL,
    url_portal   VARCHAR(255)
);

-- 3. Tabla Intermedia: Precios y Stock dinámico (relación N:M)
CREATE TABLE IF NOT EXISTS producto_proveedor (
    id                 SERIAL          PRIMARY KEY,
    barcode            VARCHAR(50)     REFERENCES productos(barcode),
    id_proveedor       INT             REFERENCES proveedores(id_proveedor),
    precio_final       DECIMAL(10, 2)  NOT NULL,
    stock              INT             DEFAULT 0,
    fecha_actualizacion TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(barcode, id_proveedor)
);

-- ============================================================
-- Datos iniciales de ejemplo (proveedor Mediven)
-- ============================================================
INSERT INTO proveedores (nombre, url_portal)
VALUES ('Mediven', 'https://b2b.mediven.cl')
ON CONFLICT DO NOTHING;

-- ============================================================
-- Datos de ejemplo para pruebas (ejecutar solo en desarrollo)
-- ============================================================
-- Insertar productos de prueba
INSERT INTO productos (barcode, nombre_comercial) VALUES
    ('7801234567890', 'Paracetamol 500mg Comprimidos x20'),
    ('7809123456789', 'Ibuprofeno 400mg Comprimidos x30'),
    ('7801357924680', 'Amoxicilina 500mg Cápsulas x21'),
    ('7807654321098', 'Loratadina 10mg Comprimidos x10'),
    ('7802468013579', 'Omeprazol 20mg Cápsulas x28')
ON CONFLICT (barcode) DO NOTHING;

-- Insertar precios de ejemplo para proveedor 1 (Mediven)
INSERT INTO producto_proveedor (barcode, id_proveedor, precio_final, stock) VALUES
    ('7801234567890', 1, 1250.00, 150),
    ('7809123456789', 1, 3490.00, 80),
    ('7801357924680', 1, 5800.00, 45),
    ('7807654321098', 1, 2100.00, 200),
    ('7802468013579', 1, 3200.00, 60)
ON CONFLICT (barcode, id_proveedor) DO UPDATE
    SET precio_final       = EXCLUDED.precio_final,
        stock              = EXCLUDED.stock,
        fecha_actualizacion = CURRENT_TIMESTAMP;

-- ============================================================
-- Query de cotización (referencia)
-- ============================================================
-- SELECT
--     prod.nombre_comercial,
--     prov.nombre          AS nombre_proveedor,
--     pp.precio_final,
--     pp.stock,
--     pp.fecha_actualizacion
-- FROM producto_proveedor pp
-- JOIN productos  prod ON pp.barcode       = prod.barcode
-- JOIN proveedores prov ON pp.id_proveedor = prov.id_proveedor
-- WHERE prod.barcode ILIKE '%BUSQUEDA%'
--    OR prod.nombre_comercial ILIKE '%BUSQUEDA%'
-- ORDER BY pp.precio_final ASC;
