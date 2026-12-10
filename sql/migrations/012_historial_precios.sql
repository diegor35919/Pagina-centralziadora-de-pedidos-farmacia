CREATE TABLE IF NOT EXISTS precio_historial (
    id            BIGINT          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    barcode       VARCHAR(50)     NOT NULL,
    id_proveedor  INT             NOT NULL REFERENCES proveedores(id_proveedor),
    precio_final  DECIMAL(10, 2)  NOT NULL,
    registrado_en TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_precio_historial_producto
    ON precio_historial (barcode, id_proveedor, registrado_en DESC);

ALTER TABLE precio_historial ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "lectura usuarios farmacia" ON precio_historial;
CREATE POLICY "lectura usuarios farmacia" ON precio_historial
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));
REVOKE ALL ON precio_historial FROM anon, authenticated;
GRANT SELECT ON precio_historial TO authenticated;

CREATE OR REPLACE FUNCTION registrar_cambio_precio()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_ultimo DECIMAL(10, 2);
BEGIN
    SELECT precio_final INTO v_ultimo
    FROM precio_historial
    WHERE barcode = NEW.barcode AND id_proveedor = NEW.id_proveedor
    ORDER BY registrado_en DESC, id DESC
    LIMIT 1;

    IF v_ultimo IS DISTINCT FROM NEW.precio_final THEN
        INSERT INTO precio_historial (barcode, id_proveedor, precio_final)
        VALUES (NEW.barcode, NEW.id_proveedor, NEW.precio_final);
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION registrar_cambio_precio() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_precio_insertado ON producto_proveedor;
CREATE TRIGGER trg_precio_insertado
    AFTER INSERT ON producto_proveedor
    FOR EACH ROW
    EXECUTE FUNCTION registrar_cambio_precio();

DROP TRIGGER IF EXISTS trg_precio_cambiado ON producto_proveedor;
CREATE TRIGGER trg_precio_cambiado
    AFTER UPDATE OF precio_final ON producto_proveedor
    FOR EACH ROW
    WHEN (OLD.precio_final IS DISTINCT FROM NEW.precio_final)
    EXECUTE FUNCTION registrar_cambio_precio();

INSERT INTO precio_historial (barcode, id_proveedor, precio_final)
SELECT pp.barcode, pp.id_proveedor, pp.precio_final
FROM producto_proveedor pp
WHERE pp.barcode IS NOT NULL
  AND pp.id_proveedor IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM precio_historial h
      WHERE h.barcode = pp.barcode AND h.id_proveedor = pp.id_proveedor
  );
