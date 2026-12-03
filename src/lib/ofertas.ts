import type { OfertaProveedor, ResultadoStockEnVivo } from "../types";

export type ConEnVivo<T extends OfertaProveedor> = T & { enVivo: boolean };

export function aplicarEnVivo<T extends OfertaProveedor>(
  barcode: string,
  ofertas: T[],
  enVivo: Record<string, ResultadoStockEnVivo> | undefined
): ConEnVivo<T>[] {
  return ofertas.map((oferta) => {
    const consulta = enVivo?.[oferta.nombre_proveedor];
    const vivo = consulta?.porBarcode[barcode];
    return vivo && consulta
      ? {
          ...oferta,
          stock: vivo.stock,
          precio_final: vivo.precio ?? oferta.precio_final,
          fecha_actualizacion: consulta.consultadoEn,
          enVivo: true,
        }
      : { ...oferta, enVivo: false };
  });
}
