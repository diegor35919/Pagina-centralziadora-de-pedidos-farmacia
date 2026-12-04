ALTER TABLE usuarios_farmacia
    ADD COLUMN IF NOT EXISTS rol VARCHAR(10) NOT NULL DEFAULT 'usuario';
ALTER TABLE usuarios_farmacia DROP CONSTRAINT IF EXISTS usuarios_farmacia_rol_check;
ALTER TABLE usuarios_farmacia
    ADD CONSTRAINT usuarios_farmacia_rol_check CHECK (rol IN ('admin', 'usuario'));
UPDATE usuarios_farmacia SET rol = 'admin'
WHERE NOT EXISTS (SELECT 1 FROM usuarios_farmacia WHERE rol = 'admin');

CREATE OR REPLACE FUNCTION es_admin_farmacia()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (SELECT 1 FROM usuarios_farmacia WHERE user_id = auth.uid() AND rol = 'admin');
$$;

CREATE TABLE IF NOT EXISTS invitaciones_farmacia (
    email        VARCHAR(255) PRIMARY KEY,
    nombre       VARCHAR(100),
    rol          VARCHAR(10)  NOT NULL DEFAULT 'usuario' CHECK (rol IN ('admin', 'usuario')),
    invitado_por UUID         REFERENCES auth.users(id) ON DELETE SET NULL,
    creado_en    TIMESTAMPTZ  NOT NULL DEFAULT now()
);
ALTER TABLE invitaciones_farmacia ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION listar_usuarios_farmacia()
RETURNS TABLE (user_id UUID, email TEXT, nombre TEXT, rol TEXT, creado_en TIMESTAMPTZ, ultimo_ingreso TIMESTAMPTZ, soy_yo BOOLEAN)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    RETURN QUERY
    SELECT u.user_id, a.email::TEXT, u.nombre::TEXT, u.rol::TEXT, u.creado_en, a.last_sign_in_at, u.user_id = auth.uid()
    FROM usuarios_farmacia u
    JOIN auth.users a ON a.id = u.user_id
    ORDER BY u.rol, lower(COALESCE(u.nombre, a.email));
END;
$$;

CREATE OR REPLACE FUNCTION listar_invitaciones_farmacia()
RETURNS TABLE (email TEXT, nombre TEXT, rol TEXT, creado_en TIMESTAMPTZ)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    RETURN QUERY
    SELECT i.email::TEXT, i.nombre::TEXT, i.rol::TEXT, i.creado_en
    FROM invitaciones_farmacia i
    ORDER BY i.creado_en DESC;
END;
$$;

CREATE OR REPLACE FUNCTION dar_acceso_farmacia(p_email TEXT, p_nombre TEXT, p_rol TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_email TEXT := lower(trim(p_email));
    v_nombre TEXT := NULLIF(trim(p_nombre), '');
    v_usuario UUID;
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    IF p_rol NOT IN ('admin', 'usuario') OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'datos_invalidos';
    END IF;

    SELECT id INTO v_usuario FROM auth.users WHERE lower(email) = v_email;
    IF v_usuario IS NOT NULL THEN
        INSERT INTO usuarios_farmacia (user_id, nombre, rol)
        VALUES (v_usuario, v_nombre, p_rol)
        ON CONFLICT (user_id) DO UPDATE
            SET nombre = COALESCE(EXCLUDED.nombre, usuarios_farmacia.nombre), rol = EXCLUDED.rol;
        DELETE FROM invitaciones_farmacia WHERE email = v_email;
        RETURN 'agregado';
    END IF;

    INSERT INTO invitaciones_farmacia (email, nombre, rol, invitado_por)
    VALUES (v_email, v_nombre, p_rol, auth.uid())
    ON CONFLICT (email) DO UPDATE SET nombre = EXCLUDED.nombre, rol = EXCLUDED.rol;
    RETURN 'invitado';
END;
$$;

CREATE OR REPLACE FUNCTION actualizar_usuario_farmacia(p_user_id UUID, p_nombre TEXT, p_rol TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    IF p_rol NOT IN ('admin', 'usuario') THEN
        RAISE EXCEPTION 'datos_invalidos';
    END IF;
    PERFORM 1 FROM usuarios_farmacia WHERE rol = 'admin' FOR UPDATE;
    IF p_rol = 'usuario'
       AND EXISTS (SELECT 1 FROM usuarios_farmacia WHERE user_id = p_user_id AND rol = 'admin')
       AND (SELECT count(*) FROM usuarios_farmacia WHERE rol = 'admin') <= 1 THEN
        RAISE EXCEPTION 'ultimo_admin';
    END IF;
    UPDATE usuarios_farmacia
    SET nombre = NULLIF(trim(p_nombre), ''), rol = p_rol
    WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION quitar_acceso_farmacia(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    IF p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'no_a_si_mismo';
    END IF;
    PERFORM 1 FROM usuarios_farmacia WHERE rol = 'admin' FOR UPDATE;
    IF EXISTS (SELECT 1 FROM usuarios_farmacia WHERE user_id = p_user_id AND rol = 'admin')
       AND (SELECT count(*) FROM usuarios_farmacia WHERE rol = 'admin') <= 1 THEN
        RAISE EXCEPTION 'ultimo_admin';
    END IF;
    DELETE FROM usuarios_farmacia WHERE user_id = p_user_id;
END;
$$;

CREATE OR REPLACE FUNCTION cancelar_invitacion_farmacia(p_email TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT es_admin_farmacia() THEN
        RAISE EXCEPTION 'solo_admin';
    END IF;
    DELETE FROM invitaciones_farmacia WHERE email = lower(trim(p_email));
END;
$$;

CREATE OR REPLACE FUNCTION aplicar_invitacion_farmacia()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_invitacion invitaciones_farmacia%ROWTYPE;
BEGIN
    SELECT * INTO v_invitacion FROM invitaciones_farmacia WHERE email = lower(NEW.email);
    IF FOUND THEN
        INSERT INTO usuarios_farmacia (user_id, nombre, rol)
        VALUES (NEW.id, v_invitacion.nombre, v_invitacion.rol)
        ON CONFLICT (user_id) DO NOTHING;
        DELETE FROM invitaciones_farmacia WHERE email = v_invitacion.email;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS aplicar_invitacion_farmacia ON auth.users;
CREATE TRIGGER aplicar_invitacion_farmacia
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION aplicar_invitacion_farmacia();

REVOKE ALL ON FUNCTION es_admin_farmacia() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION listar_usuarios_farmacia() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION listar_invitaciones_farmacia() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION dar_acceso_farmacia(TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION actualizar_usuario_farmacia(UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION quitar_acceso_farmacia(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION cancelar_invitacion_farmacia(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION aplicar_invitacion_farmacia() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION es_admin_farmacia() TO authenticated;
GRANT EXECUTE ON FUNCTION listar_usuarios_farmacia() TO authenticated;
GRANT EXECUTE ON FUNCTION listar_invitaciones_farmacia() TO authenticated;
GRANT EXECUTE ON FUNCTION dar_acceso_farmacia(TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION actualizar_usuario_farmacia(UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION quitar_acceso_farmacia(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION cancelar_invitacion_farmacia(TEXT) TO authenticated;

CREATE TABLE IF NOT EXISTS proveedor_condiciones (
    id_proveedor          INT            PRIMARY KEY REFERENCES proveedores(id_proveedor),
    costo_despacho        DECIMAL(10, 2) NOT NULL DEFAULT 0 CHECK (costo_despacho >= 0),
    despacho_gratis_desde DECIMAL(10, 2) CHECK (despacho_gratis_desde >= 0),
    pedido_minimo         DECIMAL(10, 2) NOT NULL DEFAULT 0 CHECK (pedido_minimo >= 0),
    actualizado_por       UUID           REFERENCES auth.users(id) ON DELETE SET NULL,
    actualizado_en        TIMESTAMPTZ    NOT NULL DEFAULT now()
);
ALTER TABLE proveedor_condiciones ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lectura usuarios farmacia" ON proveedor_condiciones;
CREATE POLICY "lectura usuarios farmacia" ON proveedor_condiciones
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));
DROP POLICY IF EXISTS "edicion admin" ON proveedor_condiciones;
CREATE POLICY "edicion admin" ON proveedor_condiciones
    FOR ALL TO authenticated
    USING ((SELECT es_admin_farmacia()))
    WITH CHECK ((SELECT es_admin_farmacia()));
REVOKE ALL ON proveedor_condiciones FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON proveedor_condiciones TO authenticated;

CREATE OR REPLACE FUNCTION lanzar_respaldo()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_token TEXT;
    v_solicitud BIGINT;
BEGIN
    SELECT decrypted_secret INTO v_token
    FROM vault.decrypted_secrets
    WHERE name = 'github_etl_token';
    IF v_token IS NULL THEN
        RAISE EXCEPTION 'Falta el secreto github_etl_token en Vault';
    END IF;

    SELECT net.http_post(
        url := 'https://api.github.com/repos/diegor35919/Pagina-centralziadora-de-pedidos-farmacia/actions/workflows/respaldo_db.yml/dispatches',
        body := jsonb_build_object('ref', 'main'),
        headers := jsonb_build_object(
            'Authorization', 'Bearer ' || v_token,
            'Accept', 'application/vnd.github+json',
            'X-GitHub-Api-Version', '2022-11-28',
            'User-Agent', 'farmacia-respaldo-cron',
            'Content-Type', 'application/json'
        ),
        timeout_milliseconds := 15000
    ) INTO v_solicitud;
    RETURN v_solicitud;
END;
$$;

REVOKE ALL ON FUNCTION lanzar_respaldo() FROM PUBLIC, anon, authenticated;

SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'respaldo-diario';
SELECT cron.schedule('respaldo-diario', '0 7 * * *', $$SELECT public.lanzar_respaldo()$$);
