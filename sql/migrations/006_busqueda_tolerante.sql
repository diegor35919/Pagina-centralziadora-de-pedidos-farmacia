CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION normalizar_texto(texto TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
STRICT
SET search_path = ''
AS $$
    SELECT lower(extensions.unaccent('extensions.unaccent'::regdictionary, texto));
$$;

CREATE INDEX IF NOT EXISTS idx_productos_nombre_trgm
    ON productos USING gin (normalizar_texto(nombre_comercial) extensions.gin_trgm_ops);

CREATE OR REPLACE FUNCTION buscar_productos(p_termino TEXT, p_limite INT DEFAULT 61)
RETURNS TABLE (barcode VARCHAR, nombre_comercial VARCHAR, aproximado BOOLEAN)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_palabras TEXT[];
    v_limite INT := LEAST(GREATEST(COALESCE(p_limite, 61), 1), 200);
BEGIN
    SELECT array_agg(p) INTO v_palabras
    FROM (
        SELECT p FROM unnest(regexp_split_to_array(normalizar_texto(trim(p_termino)), '\s+')) AS p
        WHERE length(p) > 0
        LIMIT 5
    ) palabras;

    IF v_palabras IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT pr.barcode, pr.nombre_comercial, FALSE
    FROM productos pr
    WHERE NOT EXISTS (
        SELECT 1 FROM unnest(v_palabras) AS w
        WHERE normalizar_texto(pr.nombre_comercial) NOT LIKE '%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'
    )
    ORDER BY pr.nombre_comercial
    LIMIT v_limite;

    IF FOUND THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT s.barcode, s.nombre_comercial, TRUE
    FROM (
        SELECT pr.barcode, pr.nombre_comercial,
               (SELECT min(extensions.word_similarity(w, normalizar_texto(pr.nombre_comercial)))
                FROM unnest(v_palabras) AS w) AS parecido
        FROM productos pr
    ) s
    WHERE s.parecido >= 0.5
    ORDER BY s.parecido DESC, s.nombre_comercial
    LIMIT v_limite;
END;
$$;

REVOKE ALL ON FUNCTION buscar_productos(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION buscar_productos(TEXT, INT) TO authenticated;
GRANT EXECUTE ON FUNCTION normalizar_texto(TEXT) TO authenticated;
