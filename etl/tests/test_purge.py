"""Protecciones de la limpieza de precios obsoletos (no deben borrar datos buenos)."""

from core.database import purge_stale_prices


class _Resultado:
    def __init__(self, data):
        self.data = data


class _Query:
    """Imita la cadena de PostgREST: table().select().eq().lt().order().range().execute()."""

    def __init__(self, db, stale_ids):
        self.db = db
        self.stale_ids = stale_ids
        self.borrando = False

    def select(self, *_a, **_k):
        return self

    def eq(self, *_a):
        return self

    def lt(self, columna, valor):
        self.db.lt_args = (columna, valor)
        return self

    def order(self, *_a, **_k):
        return self

    def range(self, inicio, fin):
        self.rango = (inicio, fin)
        return self

    def delete(self):
        self.borrando = True
        return self

    def in_(self, _columna, ids):
        self.ids = ids
        return self

    def execute(self):
        if self.borrando:
            self.db.borrados.extend(self.ids)
            return _Resultado([])
        inicio, fin = self.rango
        return _Resultado([{"id": i} for i in self.stale_ids[inicio : fin + 1]])


class _FakeSupabase:
    def __init__(self, stale_ids):
        self.stale_ids = stale_ids
        self.borrados: list[int] = []
        self.lt_args = None

    def table(self, _nombre):
        return _Query(self, self.stale_ids)


class _NoTocar:
    """Falla si la función intenta usar la base."""

    def __getattr__(self, nombre):
        raise AssertionError(f"no debía consultar la base ({nombre})")


def test_no_borra_si_la_extraccion_fue_incompleta():
    # Había 10.000 precios y la descarga trajo 5.000 (< 80%): no se toca la base.
    borrados = purge_stale_prices(
        _NoTocar(),
        provider_id=1,
        synced_before_iso="2026-12-02T00:00:00+00:00",
        extracted_count=5000,
        previous_count=10000,
    )
    assert borrados == 0


def test_borra_obsoletos_si_la_extraccion_esta_completa():
    db = _FakeSupabase(stale_ids=list(range(1, 596)))
    borrados = purge_stale_prices(
        db,
        provider_id=1,
        synced_before_iso="2026-12-02T00:00:00+00:00",
        extracted_count=12408,
        previous_count=13003,
    )
    assert borrados == 595
    assert sorted(db.borrados) == list(range(1, 596))
    # Solo borra lo anterior al inicio de la sincronización.
    assert db.lt_args == ("fecha_actualizacion", "2026-12-02T00:00:00+00:00")


def test_primera_carga_sin_precios_previos():
    db = _FakeSupabase(stale_ids=[])
    assert (
        purge_stale_prices(
            db,
            provider_id=4,
            synced_before_iso="2026-12-02T00:00:00+00:00",
            extracted_count=100,
            previous_count=0,
        )
        == 0
    )
