import { parseFechaUTC } from "./fechas";
import type { OfertaProveedor } from "../types";

export const HORAS_DESACTUALIZADO = 24;

const formatoCLP = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

export function formatPrecio(precio: number): string {
  return formatoCLP.format(precio);
}

export const TASA_IVA = 0.19;

export function montoIva(neto: number): number {
  return Math.round(neto * TASA_IVA);
}

export function conIva(neto: number): number {
  return neto + montoIva(neto);
}

export function horasDesde(iso: string): number {
  return (Date.now() - parseFechaUTC(iso).getTime()) / 3_600_000;
}

export function formatHace(iso: string): string {
  const horas = horasDesde(iso);
  if (Number.isNaN(horas)) return "—";
  if (horas < 1) return `hace ${Math.max(1, Math.round(horas * 60))} min`;
  if (horas < 48) return `hace ${Math.round(horas)} h`;
  return `hace ${Math.round(horas / 24)} días`;
}

export function formatFechaCompleta(iso: string): string {
  return new Intl.DateTimeFormat("es-CL", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Santiago",
  }).format(parseFechaUTC(iso));
}

export function stockConocido(oferta: Pick<OfertaProveedor, "nombre_proveedor">): boolean {
  return oferta.nombre_proveedor !== "Mediven";
}

export function formatStock(oferta: OfertaProveedor): { label: string; color: string } {
  if (!stockConocido(oferta)) {
    return { label: "Disponible", color: "text-emerald-700" };
  }
  if (oferta.stock <= 0) return { label: "Sin stock", color: "text-red-600" };
  if (oferta.stock < 10) return { label: `${oferta.stock} (bajo)`, color: "text-amber-700" };
  return { label: oferta.stock.toLocaleString("es-CL"), color: "text-emerald-700" };
}
