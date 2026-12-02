-- ============================================================
-- 003 - Acceso al cotizador solo para usuarios autorizados
-- ============================================================
-- El frontend deja de usar la clave service_role y consulta con la sesión
-- del usuario (clave pública + JWT). RLS ya está activo en todas las tablas
-- sin políticas (la clave pública no ve nada); aquí se agrega lectura SOLO
-- para usuarios que estén en la lista usuarios_farmacia.
--
-- Por qué una lista y no "cualquier autenticado": si el registro público de
-- Supabase Auth queda activo, cualquiera podría crearse una cuenta. Con la
-- lista, una cuenta nueva no ve nada hasta que un admin la agregue.
--
-- El ETL usa service_role y no se ve afectado (service_role ignora RLS).

-- 1. Lista de usuarios autorizados
CREATE TABLE IF NOT EXISTS usuarios_farmacia (
    user_id    UUID        PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    nombre     VARCHAR(100),
    creado_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE usuarios_farmacia ENABLE ROW LEVEL SECURITY;

-- Cada usuario puede ver solo su propia fila (para saber si está autorizado).
DROP POLICY IF EXISTS "usuario ve su propia fila" ON usuarios_farmacia;
CREATE POLICY "usuario ve su propia fila" ON usuarios_farmacia
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- 2. Función auxiliar (SECURITY DEFINER para no depender de RLS de la lista)
CREATE OR REPLACE FUNCTION es_usuario_farmacia()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (SELECT 1 FROM usuarios_farmacia WHERE user_id = auth.uid());
$$;
REVOKE ALL ON FUNCTION es_usuario_farmacia() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION es_usuario_farmacia() TO authenticated;

-- 3. Lectura de catálogo y precios solo para usuarios autorizados
ALTER TABLE productos          ENABLE ROW LEVEL SECURITY;
ALTER TABLE proveedores        ENABLE ROW LEVEL SECURITY;
ALTER TABLE producto_proveedor ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lectura usuarios farmacia" ON productos;
CREATE POLICY "lectura usuarios farmacia" ON productos
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));

DROP POLICY IF EXISTS "lectura usuarios farmacia" ON proveedores;
CREATE POLICY "lectura usuarios farmacia" ON proveedores
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));

DROP POLICY IF EXISTS "lectura usuarios farmacia" ON producto_proveedor;
CREATE POLICY "lectura usuarios farmacia" ON producto_proveedor
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));

-- 4. Para autorizar a alguien (después de crearlo en Authentication → Users):
-- INSERT INTO usuarios_farmacia (user_id, nombre)
-- SELECT id, 'Nombre' FROM auth.users WHERE email = 'correo@ejemplo.cl';
