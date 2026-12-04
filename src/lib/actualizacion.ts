export const HORAS_UTC_PROGRAMADAS = [18, 10];
export const DIAS_UTC_PROGRAMADOS = [1, 2, 3, 4, 5, 6];
export const GRACIA_MS = 3 * 3_600_000;
const DIA_MS = 86_400_000;

export function ultimaEjecucionEsperada(ahora: Date): Date | null {
  const limite = ahora.getTime() - GRACIA_MS;
  const base = new Date(limite);
  for (let d = 0; d <= 8; d++) {
    const dia = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()) - d * DIA_MS);
    if (!DIAS_UTC_PROGRAMADOS.includes(dia.getUTCDay())) continue;
    for (const hora of HORAS_UTC_PROGRAMADAS) {
      const slot = dia.getTime() + hora * 3_600_000;
      if (slot <= limite) return new Date(slot);
    }
  }
  return null;
}

export function proveedorAtrasado(ultima: Date | null, ahora: Date): boolean {
  if (!ultima || Number.isNaN(ultima.getTime())) return true;
  const esperada = ultimaEjecucionEsperada(ahora);
  return esperada !== null && ultima.getTime() < esperada.getTime();
}

export const HORAS_MAXIMAS_POR_PROVEEDOR: Record<string, number> = { "Global Pharma": 48 };

export function proveedorAtrasadoSegun(nombre: string, ultima: Date | null, ahora: Date): boolean {
  const horas = HORAS_MAXIMAS_POR_PROVEEDOR[nombre];
  if (horas === undefined) return proveedorAtrasado(ultima, ahora);
  if (!ultima || Number.isNaN(ultima.getTime())) return true;
  return ahora.getTime() - ultima.getTime() > horas * 3_600_000;
}
