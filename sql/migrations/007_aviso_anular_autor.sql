CREATE INDEX IF NOT EXISTS idx_pp_proveedor_fecha
    ON producto_proveedor (id_proveedor, fecha_actualizacion DESC);

CREATE OR REPLACE FUNCTION estado_proveedores()
RETURNS TABLE (id_proveedor INT, nombre VARCHAR, ultima_actualizacion TIMESTAMP, productos BIGINT)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
    SELECT p.id_proveedor, p.nombre, max(pp.fecha_actualizacion), count(pp.id)
    FROM proveedores p
    LEFT JOIN producto_proveedor pp ON pp.id_proveedor = p.id_proveedor
    GROUP BY p.id_proveedor, p.nombre
    ORDER BY p.id_proveedor;
$$;

ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_estado_check;
ALTER TABLE pedidos
    ADD CONSTRAINT pedidos_estado_check CHECK (estado IN ('borrador', 'pedido', 'anulado'));
ALTER TABLE pedidos
    ADD COLUMN IF NOT EXISTS anulado_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS anulado_en  TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION nombres_usuarios_farmacia()
RETURNS TABLE (user_id UUID, nombre TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT u.user_id, COALESCE(NULLIF(trim(u.nombre), ''), a.email::TEXT)
    FROM usuarios_farmacia u
    JOIN auth.users a ON a.id = u.user_id
    WHERE es_usuario_farmacia();
$$;

REVOKE ALL ON FUNCTION estado_proveedores() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION nombres_usuarios_farmacia() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION estado_proveedores() TO authenticated;
GRANT EXECUTE ON FUNCTION nombres_usuarios_farmacia() TO authenticated;
