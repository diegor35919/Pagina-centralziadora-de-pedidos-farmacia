export const MAX_LINEAS_LISTA = 150;
const CANTIDAD_MAXIMA = 9999;

export interface LineaLista {
  linea: number;
  texto: string;
  ean: string | null;
  nombre: string | null;
  cantidad: number;
  cantidadValida: boolean;
}

const EAN = /^\d{8,14}$/;
const CANTIDAD = /^\d{1,6}(?:[.,]0+)?$/;
const ENCABEZADO = /\b(ean|c[oó]digo|codigo de barras|cantidad|cant\.?|producto|descripci[oó]n|nombre)\b/i;

function columnas(linea: string): string[] {
  if (linea.includes("\t")) return linea.split("\t");
  if (linea.includes(";")) return linea.split(";");
  if (linea.includes(",")) {
    const partes = linea.split(",");
    if (partes.some((p) => EAN.test(p.trim().replace(/\s/g, "")))) return partes;
  }
  return [linea];
}

function aCantidad(texto: string): number {
  return Math.round(Number(texto.replace(",", ".")));
}

function interpretarLinea(texto: string, linea: number): LineaLista | null {
  const cols = columnas(texto)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  if (cols.length === 0) return null;

  let ean: string | null = null;
  let nombre: string | null = null;
  let cantidad: number | null = null;

  if (cols.length > 1) {
    const iEan = cols.findIndex((c) => EAN.test(c.replace(/\s/g, "")));
    if (iEan >= 0) ean = cols[iEan].replace(/\s/g, "");
    for (let i = cols.length - 1; i >= 0; i--) {
      if (i !== iEan && CANTIDAD.test(cols[i])) {
        cantidad = aCantidad(cols[i]);
        cols.splice(i, 1, "");
        break;
      }
    }
    nombre = cols.find((c, i) => i !== iEan && /[a-záéíóúñ]/i.test(c)) ?? null;
  } else {
    const tokens = cols[0].split(/\s+/);
    const iEan = tokens.findIndex((t) => EAN.test(t));
    if (iEan >= 0) {
      ean = tokens[iEan];
      const ultimo = tokens[tokens.length - 1];
      if (tokens.length > 1 && tokens.length - 1 !== iEan && CANTIDAD.test(ultimo)) {
        cantidad = aCantidad(ultimo);
      }
    } else {
      nombre = cols[0];
    }
  }

  if (!ean && cantidad === null && linea === 1 && ENCABEZADO.test(texto)) return null;
  if (!ean && !nombre) return null;

  const final = cantidad ?? 1;
  return {
    linea,
    texto: texto.trim(),
    ean,
    nombre: ean ? null : nombre,
    cantidad: final,
    cantidadValida: Number.isInteger(final) && final >= 1 && final <= CANTIDAD_MAXIMA,
  };
}

export function interpretarLista(texto: string): LineaLista[] {
  const resultado: LineaLista[] = [];
  const lineas = texto.split(/\r?\n/);
  for (let i = 0; i < lineas.length && resultado.length < MAX_LINEAS_LISTA; i++) {
    const interpretada = interpretarLinea(lineas[i], i + 1);
    if (interpretada) resultado.push(interpretada);
  }
  return resultado;
}

export function sumarPorBarcode(items: { barcode: string; cantidad: number }[]): { barcode: string; cantidad: number }[] {
  const suma = new Map<string, number>();
  for (const { barcode, cantidad } of items) {
    suma.set(barcode, Math.min((suma.get(barcode) ?? 0) + cantidad, CANTIDAD_MAXIMA));
  }
  return [...suma].map(([barcode, cantidad]) => ({ barcode, cantidad }));
}
