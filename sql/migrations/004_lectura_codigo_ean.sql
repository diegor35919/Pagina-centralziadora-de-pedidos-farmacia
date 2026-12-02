-- ============================================================
-- 004 - Lectura del mapeo EAN -> código de proveedor desde la web
-- ============================================================
-- La web consulta en vivo el stock y precio de Provefarma (src/lib/provefarma.ts).
-- Para eso necesita el ID de producto Salesforce de cada EAN, que el ETL guarda
-- en proveedor_codigo_ean. Se da lectura SOLO a usuarios autorizados de la
-- farmacia, igual que el resto del catálogo (ver 003). Nadie puede escribir
-- desde la web: solo el ETL (service_role).
DROP POLICY IF EXISTS "lectura usuarios farmacia" ON proveedor_codigo_ean;
CREATE POLICY "lectura usuarios farmacia" ON proveedor_codigo_ean
    FOR SELECT TO authenticated USING ((SELECT es_usuario_farmacia()));
