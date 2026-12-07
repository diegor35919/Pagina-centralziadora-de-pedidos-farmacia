ALTER TABLE pedidos ADD COLUMN IF NOT EXISTS nombre TEXT;

ALTER TABLE pedidos DROP CONSTRAINT IF EXISTS pedidos_nombre_largo;
ALTER TABLE pedidos ADD CONSTRAINT pedidos_nombre_largo
    CHECK (nombre IS NULL OR char_length(nombre) BETWEEN 1 AND 80);
