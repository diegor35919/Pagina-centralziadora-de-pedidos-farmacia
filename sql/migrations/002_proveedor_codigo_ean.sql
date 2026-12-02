-- ============================================================
-- 002 - Mapeo EAN -> código interno por proveedor
-- ============================================================
-- Algunos portales (ej. Global Pharma) no exponen el EAN en su catálogo,
-- solo un código interno. El ETL resuelve el EAN buscando en el portal
-- cada EAN conocido (de otros proveedores) y guarda aquí el resultado.
--   codigo_proveedor = NULL  -> se buscó y el proveedor no lo tiene
--                              (se vuelve a intentar pasados N días)
CREATE TABLE IF NOT EXISTS proveedor_codigo_ean (
    id_proveedor     INT          NOT NULL REFERENCES proveedores(id_proveedor),
    barcode          VARCHAR(50)  NOT NULL,
    codigo_proveedor VARCHAR(50),
    verificado_en    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (id_proveedor, barcode)
);

CREATE INDEX IF NOT EXISTS idx_pce_codigo
    ON proveedor_codigo_ean (id_proveedor, codigo_proveedor);

-- Solo el ETL (service_role) accede a esta tabla; el frontend no la necesita.
ALTER TABLE proveedor_codigo_ean ENABLE ROW LEVEL SECURITY;
