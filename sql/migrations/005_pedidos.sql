CREATE TABLE IF NOT EXISTS pedidos (
    id          BIGINT       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    estado      VARCHAR(10)  NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador', 'pedido')),
    creado_por  UUID         DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    creado_en   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    cerrado_por UUID         REFERENCES auth.users(id) ON DELETE SET NULL,
    cerrado_en  TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pedidos_un_borrador ON pedidos (estado) WHERE estado = 'borrador';
CREATE INDEX IF NOT EXISTS idx_pedidos_cerrado_en ON pedidos (cerrado_en DESC) WHERE estado = 'pedido';

CREATE TABLE IF NOT EXISTS pedido_items (
    pedido_id           BIGINT         NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    barcode             VARCHAR(50)    NOT NULL REFERENCES productos(barcode),
    cantidad            INT            NOT NULL CHECK (cantidad BETWEEN 1 AND 9999),
    id_proveedor_fijado INT            REFERENCES proveedores(id_proveedor),
    precio_al_agregar   DECIMAL(10, 2) CHECK (precio_al_agregar >= 0),
    agregado_en         TIMESTAMPTZ    NOT NULL DEFAULT now(),
    actualizado_en      TIMESTAMPTZ    NOT NULL DEFAULT now(),
    PRIMARY KEY (pedido_id, barcode)
);

CREATE TABLE IF NOT EXISTS pedido_lineas (
    id               BIGINT         GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    pedido_id        BIGINT         NOT NULL REFERENCES pedidos(id) ON DELETE CASCADE,
    barcode          VARCHAR(50)    NOT NULL,
    nombre_producto  VARCHAR(255)   NOT NULL,
    nombre_proveedor VARCHAR(100)   NOT NULL,
    cantidad         INT            NOT NULL CHECK (cantidad BETWEEN 1 AND 9999),
    precio_unitario  DECIMAL(10, 2) NOT NULL CHECK (precio_unitario >= 0)
);
CREATE INDEX IF NOT EXISTS idx_pedido_lineas_pedido ON pedido_lineas (pedido_id);

ALTER TABLE pedidos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedido_items  ENABLE ROW LEVEL SECURITY;
ALTER TABLE pedido_lineas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "usuarios farmacia" ON pedidos;
CREATE POLICY "usuarios farmacia" ON pedidos
    FOR ALL TO authenticated
    USING ((SELECT es_usuario_farmacia()))
    WITH CHECK ((SELECT es_usuario_farmacia()));

DROP POLICY IF EXISTS "usuarios farmacia" ON pedido_items;
CREATE POLICY "usuarios farmacia" ON pedido_items
    FOR ALL TO authenticated
    USING ((SELECT es_usuario_farmacia()))
    WITH CHECK ((SELECT es_usuario_farmacia()));

DROP POLICY IF EXISTS "usuarios farmacia" ON pedido_lineas;
CREATE POLICY "usuarios farmacia" ON pedido_lineas
    FOR ALL TO authenticated
    USING ((SELECT es_usuario_farmacia()))
    WITH CHECK ((SELECT es_usuario_farmacia()));

REVOKE ALL ON pedidos, pedido_items, pedido_lineas FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON pedidos, pedido_items, pedido_lineas TO authenticated;

CREATE OR REPLACE FUNCTION pedido_borrador_id()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_id BIGINT;
BEGIN
    INSERT INTO pedidos (estado) VALUES ('borrador')
    ON CONFLICT (estado) WHERE estado = 'borrador' DO NOTHING;
    SELECT id INTO v_id FROM pedidos WHERE estado = 'borrador';
    RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION agregar_al_pedido(p_barcode VARCHAR, p_cantidad INT, p_precio NUMERIC)
RETURNS INT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_pedido BIGINT;
    v_cantidad INT;
BEGIN
    FOR intento IN 1..2 LOOP
        v_pedido := pedido_borrador_id();
        PERFORM 1 FROM pedidos WHERE id = v_pedido AND estado = 'borrador' FOR SHARE;
        EXIT WHEN FOUND;
        v_pedido := NULL;
    END LOOP;
    IF v_pedido IS NULL THEN
        RAISE EXCEPTION 'sin_borrador';
    END IF;

    INSERT INTO pedido_items (pedido_id, barcode, cantidad, precio_al_agregar)
    VALUES (v_pedido, p_barcode, LEAST(GREATEST(p_cantidad, 1), 9999), p_precio)
    ON CONFLICT (pedido_id, barcode) DO UPDATE
        SET cantidad = LEAST(pedido_items.cantidad + EXCLUDED.cantidad, 9999),
            actualizado_en = now()
    RETURNING cantidad INTO v_cantidad;
    RETURN v_cantidad;
END;
$$;

CREATE OR REPLACE FUNCTION cerrar_pedido(p_pedido_id BIGINT, p_vistos JSONB, p_lineas JSONB, p_pendientes JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_nuevo BIGINT;
    v_cambiado BOOLEAN;
BEGIN
    PERFORM 1 FROM pedidos WHERE id = p_pedido_id AND estado = 'borrador' FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'pedido_ya_cerrado';
    END IF;

    WITH actuales AS (
        SELECT barcode, cantidad, id_proveedor_fijado FROM pedido_items WHERE pedido_id = p_pedido_id
    ), vistos AS (
        SELECT * FROM jsonb_to_recordset(p_vistos) AS v(barcode VARCHAR, cantidad INT, id_proveedor_fijado INT)
    )
    SELECT EXISTS (
        SELECT 1 FROM actuales a FULL JOIN vistos v ON v.barcode = a.barcode
        WHERE a.barcode IS NULL OR v.barcode IS NULL OR a.cantidad <> v.cantidad
           OR a.id_proveedor_fijado IS DISTINCT FROM v.id_proveedor_fijado
    ) INTO v_cambiado;
    IF v_cambiado THEN
        RAISE EXCEPTION 'pedido_modificado';
    END IF;

    INSERT INTO pedido_lineas (pedido_id, barcode, nombre_producto, nombre_proveedor, cantidad, precio_unitario)
    SELECT p_pedido_id, l.barcode, l.nombre_producto, l.nombre_proveedor, l.cantidad, l.precio_unitario
    FROM jsonb_to_recordset(p_lineas)
        AS l(barcode VARCHAR, nombre_producto VARCHAR, nombre_proveedor VARCHAR, cantidad INT, precio_unitario NUMERIC);

    UPDATE pedidos
    SET estado = 'pedido', cerrado_en = now(), cerrado_por = auth.uid()
    WHERE id = p_pedido_id;

    IF jsonb_array_length(p_pendientes) > 0 THEN
        v_nuevo := pedido_borrador_id();
        INSERT INTO pedido_items (pedido_id, barcode, cantidad, id_proveedor_fijado, precio_al_agregar)
        SELECT v_nuevo, i.barcode, LEAST(GREATEST(p.cantidad, 1), 9999), i.id_proveedor_fijado, i.precio_al_agregar
        FROM pedido_items i
        JOIN jsonb_to_recordset(p_pendientes) AS p(barcode VARCHAR, cantidad INT) ON p.barcode = i.barcode
        WHERE i.pedido_id = p_pedido_id;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION pedido_borrador_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION agregar_al_pedido(VARCHAR, INT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION cerrar_pedido(BIGINT, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION pedido_borrador_id() TO authenticated;
GRANT EXECUTE ON FUNCTION agregar_al_pedido(VARCHAR, INT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION cerrar_pedido(BIGINT, JSONB, JSONB, JSONB) TO authenticated;
