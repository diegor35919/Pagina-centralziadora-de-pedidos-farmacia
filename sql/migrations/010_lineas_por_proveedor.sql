ALTER TABLE pedido_items DROP CONSTRAINT IF EXISTS pedido_items_pkey;
ALTER TABLE pedido_items ADD COLUMN IF NOT EXISTS id BIGINT GENERATED ALWAYS AS IDENTITY;
ALTER TABLE pedido_items ADD PRIMARY KEY (id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pedido_items_linea
    ON pedido_items (pedido_id, barcode, (COALESCE(id_proveedor_fijado, 0)));

DROP FUNCTION IF EXISTS agregar_al_pedido(VARCHAR, INT, NUMERIC);
CREATE OR REPLACE FUNCTION agregar_al_pedido(
    p_barcode VARCHAR, p_cantidad INT, p_precio NUMERIC, p_proveedor INT DEFAULT NULL
)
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

    INSERT INTO pedido_items (pedido_id, barcode, cantidad, precio_al_agregar, id_proveedor_fijado)
    VALUES (v_pedido, p_barcode, LEAST(GREATEST(p_cantidad, 1), 9999), p_precio, p_proveedor)
    ON CONFLICT (pedido_id, barcode, (COALESCE(id_proveedor_fijado, 0))) DO UPDATE
        SET cantidad = LEAST(pedido_items.cantidad + EXCLUDED.cantidad, 9999),
            actualizado_en = now()
    RETURNING cantidad INTO v_cantidad;
    RETURN v_cantidad;
END;
$$;

CREATE OR REPLACE FUNCTION cambiar_proveedor_item(p_item BIGINT, p_proveedor INT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_item pedido_items%ROWTYPE;
    v_otro BIGINT;
BEGIN
    SELECT i.* INTO v_item
    FROM pedido_items i
    JOIN pedidos p ON p.id = i.pedido_id AND p.estado = 'borrador'
    WHERE i.id = p_item
    FOR UPDATE OF i;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'item_no_encontrado';
    END IF;

    SELECT id INTO v_otro
    FROM pedido_items
    WHERE pedido_id = v_item.pedido_id
      AND barcode = v_item.barcode
      AND COALESCE(id_proveedor_fijado, 0) = COALESCE(p_proveedor, 0)
      AND id <> p_item
    FOR UPDATE;

    IF v_otro IS NOT NULL THEN
        UPDATE pedido_items
        SET cantidad = LEAST(cantidad + v_item.cantidad, 9999), actualizado_en = now()
        WHERE id = v_otro;
        DELETE FROM pedido_items WHERE id = p_item;
    ELSE
        UPDATE pedido_items
        SET id_proveedor_fijado = p_proveedor, actualizado_en = now()
        WHERE id = p_item;
    END IF;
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
        SELECT id, cantidad, id_proveedor_fijado FROM pedido_items WHERE pedido_id = p_pedido_id
    ), vistos AS (
        SELECT * FROM jsonb_to_recordset(p_vistos) AS v(id BIGINT, cantidad INT, id_proveedor_fijado INT)
    )
    SELECT EXISTS (
        SELECT 1 FROM actuales a FULL JOIN vistos v ON v.id = a.id
        WHERE a.id IS NULL OR v.id IS NULL OR a.cantidad <> v.cantidad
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
        JOIN jsonb_to_recordset(p_pendientes) AS p(id BIGINT, cantidad INT) ON p.id = i.id
        WHERE i.pedido_id = p_pedido_id
        ON CONFLICT (pedido_id, barcode, (COALESCE(id_proveedor_fijado, 0))) DO UPDATE
            SET cantidad = LEAST(pedido_items.cantidad + EXCLUDED.cantidad, 9999);
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION agregar_al_pedido(VARCHAR, INT, NUMERIC, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION cambiar_proveedor_item(BIGINT, INT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION cerrar_pedido(BIGINT, JSONB, JSONB, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION agregar_al_pedido(VARCHAR, INT, NUMERIC, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION cambiar_proveedor_item(BIGINT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION cerrar_pedido(BIGINT, JSONB, JSONB, JSONB) TO authenticated;
