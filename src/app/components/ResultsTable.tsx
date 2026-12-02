"use client";
/**
 * Componente: ResultsTable
 * Muestra los resultados agrupados por producto (mismo EAN). Dentro de cada
 * producto, los proveedores van ordenados de menor a mayor precio y se destaca
 * el más barato y el ahorro frente al más caro.
 *
 * Stock en vivo: si llega `enVivo`, el stock y precio de ese proveedor se
 * reemplazan por los consultados recién en su portal. Las ofertas sin stock
 * van al final y no compiten por "Mejor precio".
 */

import { BotonCopiar } from "@/app/components/BotonCopiar";
import { parseFechaUTC } from "@/lib/fechas";
import type { OfertaProveedor, ProductoCotizado, ResultadoStockEnVivo } from "@/types";

interface ResultsTableProps {
  productos: ProductoCotizado[];
  truncado: boolean;
  terminoBuscado: string;
  /** Stock y precio consultados en vivo, por nombre de proveedor. */
  enVivo?: Record<string, ResultadoStockEnVivo>;
  /** Proveedores con una consulta en vivo en curso. */
  verificando?: string[];
}

interface OfertaMostrada extends OfertaProveedor {
  enVivo: boolean;
}

/** Aplica el stock en vivo y ordena: primero con stock (por precio), luego sin stock. */
function prepararOfertas(
  producto: ProductoCotizado,
  enVivo: Record<string, ResultadoStockEnVivo> | undefined
): OfertaMostrada[] {
  return producto.ofertas
    .map((oferta) => {
      const consulta = enVivo?.[oferta.nombre_proveedor];
      const vivo = consulta?.porBarcode[producto.barcode];
      return vivo && consulta
        ? {
            ...oferta,
            stock: vivo.stock,
            precio_final: vivo.precio ?? oferta.precio_final,
            fecha_actualizacion: consulta.consultadoEn,
            enVivo: true,
          }
        : { ...oferta, enVivo: false };
    })
    .sort(
      (a, b) =>
        Number(b.stock > 0) - Number(a.stock > 0) || a.precio_final - b.precio_final
    );
}

/** Más de esto sin actualizar = el precio puede estar desactualizado. */
const HORAS_DESACTUALIZADO = 24;

// ---------------------------------------------------------------------------
// Helpers de formato
// ---------------------------------------------------------------------------

const formatoCLP = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

function formatPrecio(precio: number): string {
  return formatoCLP.format(precio);
}

function horasDesde(iso: string): number {
  return (Date.now() - parseFechaUTC(iso).getTime()) / 3_600_000;
}

function formatHace(iso: string): string {
  const horas = horasDesde(iso);
  if (Number.isNaN(horas)) return "—";
  if (horas < 1) return `hace ${Math.max(1, Math.round(horas * 60))} min`;
  if (horas < 48) return `hace ${Math.round(horas)} h`;
  return `hace ${Math.round(horas / 24)} días`;
}

function formatFechaCompleta(iso: string): string {
  return new Intl.DateTimeFormat("es-CL", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Santiago",
  }).format(parseFechaUTC(iso));
}

function formatStock(oferta: OfertaProveedor): { label: string; color: string } {
  // Mediven no informa stock: el ETL guarda 100 para todo lo que está en su inventario.
  if (oferta.nombre_proveedor === "Mediven") {
    return { label: "Disponible", color: "text-emerald-700" };
  }
  if (oferta.stock <= 0) return { label: "Sin stock", color: "text-red-600" };
  if (oferta.stock < 10) return { label: `${oferta.stock} (bajo)`, color: "text-amber-700" };
  return { label: oferta.stock.toLocaleString("es-CL"), color: "text-emerald-700" };
}

// ---------------------------------------------------------------------------
// Tarjeta de producto
// ---------------------------------------------------------------------------

function ProductoCard({
  producto,
  enVivo,
  verificando,
}: {
  producto: ProductoCotizado;
  enVivo?: Record<string, ResultadoStockEnVivo>;
  verificando?: string[];
}) {
  const ofertas = prepararOfertas(producto, enVivo);
  const disponibles = ofertas.filter((o) => o.stock > 0);
  const comparable = ofertas.length > 1;
  const mejor = (disponibles[0] ?? ofertas[0]).precio_final;
  const peor = disponibles.length > 1 ? disponibles[disponibles.length - 1].precio_final : mejor;
  const ahorro = peor - mejor;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <header className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 px-4 py-3 border-b border-slate-100">
        <div className="min-w-0">
          <div className="flex items-start gap-1">
            <h3 className="font-semibold text-slate-900 leading-snug break-words">
              {producto.nombre_comercial}
            </h3>
            <BotonCopiar texto={producto.nombre_comercial} etiqueta="nombre" />
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-0.5">
              <code className="bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-mono">
                {producto.barcode}
              </code>
              <BotonCopiar texto={producto.barcode} etiqueta="código EAN" />
            </span>
            <span>
              {ofertas.length} proveedor{ofertas.length !== 1 ? "es" : ""}
            </span>
          </p>
        </div>
        {comparable && ahorro > 0 && (
          <span className="self-start shrink-0 inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
            Ahorras {formatPrecio(ahorro)} ({Math.round((ahorro / peor) * 100)}%)
          </span>
        )}
        {!comparable && (
          <span className="self-start shrink-0 inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
            Solo un proveedor
          </span>
        )}
      </header>

      <ul className="divide-y divide-slate-100">
        {ofertas.map((oferta, idx) => {
          const sinStock = oferta.stock <= 0;
          const esMejor = idx === 0 && comparable && !sinStock;
          const diferencia = sinStock ? 0 : oferta.precio_final - mejor;
          const enVerificacion =
            !oferta.enVivo && (verificando?.includes(oferta.nombre_proveedor) ?? false);
          const stock = enVerificacion
            ? { label: "verificando…", color: "text-slate-400 animate-pulse" }
            : formatStock(oferta);
          const viejo =
            !oferta.enVivo && horasDesde(oferta.fecha_actualizacion) > HORAS_DESACTUALIZADO;

          return (
            <li
              key={oferta.nombre_proveedor}
              className={`grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_8rem_7rem_8rem] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm ${
                esMejor ? "bg-emerald-50" : ""
              } ${sinStock && !enVerificacion ? "opacity-60" : ""}`}
            >
              <div className="min-w-0 flex items-center gap-2">
                {esMejor && (
                  <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    Mejor precio
                  </span>
                )}
                {oferta.url_portal ? (
                  <a
                    href={oferta.url_portal}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate font-medium text-blue-700 hover:underline"
                  >
                    {oferta.nombre_proveedor}
                  </a>
                ) : (
                  <span className="truncate font-medium text-slate-700">{oferta.nombre_proveedor}</span>
                )}
              </div>

              <div className="text-right">
                <span className={`font-bold ${esMejor ? "text-emerald-700" : "text-slate-900"}`}>
                  {formatPrecio(oferta.precio_final)}
                </span>
                {diferencia > 0 && (
                  <span className="block text-xs text-red-600">+{formatPrecio(diferencia)}</span>
                )}
              </div>

              <span className={`text-xs sm:text-sm sm:text-center font-medium ${stock.color}`}>
                {stock.label}
              </span>

              {oferta.enVivo ? (
                <span
                  title={`Consultado en el portal: ${formatFechaCompleta(oferta.fecha_actualizacion)}`}
                  className="text-xs text-right font-semibold text-emerald-700"
                >
                  ● en vivo
                </span>
              ) : (
                <span
                  title={formatFechaCompleta(oferta.fecha_actualizacion)}
                  className={`text-xs text-right ${viejo ? "font-semibold text-amber-700" : "text-slate-400"}`}
                >
                  {viejo && "⚠ "}
                  {formatHace(oferta.fecha_actualizacion)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export function ResultsTable({
  productos,
  truncado,
  terminoBuscado,
  enVivo,
  verificando,
}: ResultsTableProps) {
  if (productos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-400">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          className="w-12 h-12 opacity-40"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"
          />
        </svg>
        <p className="text-base font-medium">Sin resultados</p>
        <p className="text-sm text-center max-w-xs">
          No se encontraron productos para{" "}
          <span className="font-semibold text-slate-600">&quot;{terminoBuscado}&quot;</span>. Intenta
          con otro nombre o código EAN.
        </p>
      </div>
    );
  }

  const comparables = productos.filter((p) => p.ofertas.length > 1).length;

  return (
    <div className="w-full flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold text-slate-800">
          Resultados para <span className="text-emerald-600">&quot;{terminoBuscado}&quot;</span>
        </h2>
        <p className="text-sm text-slate-500">
          {productos.length} producto{productos.length !== 1 ? "s" : ""}
          {comparables > 0 && ` · ${comparables} con más de un proveedor`}
        </p>
        {truncado && (
          <p className="mt-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Hay más coincidencias de las que se muestran. Agrega más palabras (por ejemplo la dosis o
            el formato) para acotar la búsqueda.
          </p>
        )}
      </div>

      {productos.map((producto) => (
        <ProductoCard
          key={producto.barcode}
          producto={producto}
          enVivo={enVivo}
          verificando={verificando}
        />
      ))}

      <p className="text-xs text-slate-400 text-center">
        Los precios se actualizan automáticamente dos veces al día; los marcados «en vivo» se
        consultaron recién en el portal del proveedor. Verifica disponibilidad antes de ordenar.
      </p>
    </div>
  );
}
