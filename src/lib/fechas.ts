/**
 * La BD guarda fecha_actualizacion en UTC sin zona horaria ("2026-12-02T05:16:00").
 * Sin la "Z", el navegador la interpretaría como hora local (3 h de desfase en Chile).
 */
export function parseFechaUTC(iso: string): Date {
  const tieneZona = /[zZ]|[+-]\d{2}:?\d{2}$/.test(iso);
  return new Date(tieneZona ? iso : `${iso}Z`);
}
