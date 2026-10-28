"use client";
/**
 * Componente: ResultsTable
 * Tabla estilizada con Tailwind que muestra los resultados de la cotización.
 * La primera fila (más económica) se destaca visualmente en verde.
 */

import type { ResultadoCotizacion } from "@/types";

interface ResultsTableProps {
  resultados: ResultadoCotizacion[];
  terminoBuscado: string;
}

// ---------------------------------------------------------------------------
// Helpers de formato
// ---------------------------------------------------------------------------

function formatPrecio(precio: number): string {
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    minimumFractionDigits: 0,
  }).format(precio);
}

function formatFecha(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-CL", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatStock(stock: number): { label: string; color: string } {
  if (stock === 0) return { label: "Sin stock", color: "text-red-500" };
  if (stock < 10) return { label: `${stock} (bajo)`, color: "text-amber-600" };
  return { label: `${stock}`, color: "text-emerald-700" };
}

// ---------------------------------------------------------------------------
// Badge de posición
// ---------------------------------------------------------------------------

function RankBadge({ rank }: { rank: number }) {
  const configs = {
    1: { bg: "bg-emerald-100 text-emerald-800 ring-emerald-500", label: "🏆 Mejor" },
    2: { bg: "bg-slate-100 text-slate-700 ring-slate-400", label: "2°" },
    3: { bg: "bg-amber-50 text-amber-700 ring-amber-400", label: "3°" },
  } as Record<number, { bg: string; label: string }>;

  const cfg = configs[rank] ?? { bg: "bg-slate-50 text-slate-500", label: `${rank}°` };

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ring-1 ${cfg.bg}`}
    >
      {cfg.label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Componente principal
// ---------------------------------------------------------------------------

export function ResultsTable({ resultados, terminoBuscado }: ResultsTableProps) {
  if (resultados.length === 0) {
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
          <span className="font-semibold text-slate-600">
            &quot;{terminoBuscado}&quot;
          </span>
          . Intenta con otro nombre o código EAN.
        </p>
      </div>
    );
  }

  // El precio más bajo (primer elemento, ya ordenado por la query)
  const precioMinimo = resultados[0].precio_final;

  return (
    <div className="w-full">
      {/* Resumen */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
        <div>
          <h2 className="text-lg font-bold text-slate-800">
            Resultados para{" "}
            <span className="text-emerald-600">&quot;{terminoBuscado}&quot;</span>
          </h2>
          <p className="text-sm text-slate-500">
            {resultados.length} proveedor{resultados.length !== 1 ? "es" : ""} encontrado
            {resultados.length !== 1 ? "s" : ""}
          </p>
        </div>

        {/* Precio más bajo destacado */}
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2">
          <span className="text-xs text-emerald-700 font-medium">Mejor precio:</span>
          <span className="text-xl font-extrabold text-emerald-700">
            {formatPrecio(precioMinimo)}
          </span>
        </div>
      </div>

      {/* Tabla — versión escritorio */}
      <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 shadow-sm">
        <table className="w-full text-sm text-left">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-4 py-3 font-semibold text-slate-600 w-8">#</th>
              <th className="px-4 py-3 font-semibold text-slate-600">Nombre Comercial</th>
              <th className="px-4 py-3 font-semibold text-slate-600">Código EAN</th>
              <th className="px-4 py-3 font-semibold text-slate-600">Proveedor</th>
              <th className="px-4 py-3 font-semibold text-slate-600 text-right">Precio</th>
              <th className="px-4 py-3 font-semibold text-slate-600 text-center">Stock</th>
              <th className="px-4 py-3 font-semibold text-slate-600 text-right">Actualizado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {resultados.map((item, idx) => {
              const isBest = idx === 0;
              const stockInfo = formatStock(item.stock);

              return (
                <tr
                  key={`${item.barcode}-${item.nombre_proveedor}`}
                  className={[
                    "transition-colors duration-100",
                    isBest
                      ? "bg-emerald-50 hover:bg-emerald-100"
                      : "bg-white hover:bg-slate-50",
                  ].join(" ")}
                >
                  {/* Rank */}
                  <td className="px-4 py-3">
                    <RankBadge rank={idx + 1} />
                  </td>

                  {/* Nombre comercial */}
                  <td className="px-4 py-3">
                    <span
                      className={`font-medium ${
                        isBest ? "text-emerald-900" : "text-slate-800"
                      }`}
                    >
                      {item.nombre_comercial}
                    </span>
                  </td>

                  {/* Código EAN */}
                  <td className="px-4 py-3">
                    <code className="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-mono">
                      {item.barcode}
                    </code>
                  </td>

                  {/* Proveedor */}
                  <td className="px-4 py-3">
                    {item.url_portal ? (
                      <a
                        href={item.url_portal}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {item.nombre_proveedor}
                      </a>
                    ) : (
                      <span className="text-slate-700 font-medium">
                        {item.nombre_proveedor}
                      </span>
                    )}
                  </td>

                  {/* Precio */}
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`font-bold text-base ${
                        isBest ? "text-emerald-700" : "text-slate-800"
                      }`}
                    >
                      {formatPrecio(item.precio_final)}
                    </span>
                    {isBest && (
                      <span className="ml-2 text-xs bg-emerald-200 text-emerald-800 px-1.5 py-0.5 rounded-full font-semibold">
                        ↓ más bajo
                      </span>
                    )}
                  </td>

                  {/* Stock */}
                  <td className={`px-4 py-3 text-center font-medium ${stockInfo.color}`}>
                    {stockInfo.label}
                  </td>

                  {/* Fecha */}
                  <td className="px-4 py-3 text-right text-xs text-slate-400 whitespace-nowrap">
                    {formatFecha(item.fecha_actualizacion)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Tarjetas — versión móvil */}
      <div className="md:hidden flex flex-col gap-3">
        {resultados.map((item, idx) => {
          const isBest = idx === 0;
          const stockInfo = formatStock(item.stock);

          return (
            <div
              key={`${item.barcode}-${item.nombre_proveedor}-mobile`}
              className={[
                "rounded-2xl border p-4 shadow-sm",
                isBest
                  ? "border-emerald-300 bg-emerald-50"
                  : "border-slate-200 bg-white",
              ].join(" ")}
            >
              {/* Header */}
              <div className="flex items-start justify-between gap-2 mb-3">
                <div className="flex-1">
                  <RankBadge rank={idx + 1} />
                  <p className={`mt-1 font-semibold text-sm ${isBest ? "text-emerald-900" : "text-slate-800"}`}>
                    {item.nombre_comercial}
                  </p>
                  <code className="text-xs text-slate-500 font-mono">{item.barcode}</code>
                </div>
                <div className="text-right">
                  <p className={`font-extrabold text-lg ${isBest ? "text-emerald-700" : "text-slate-800"}`}>
                    {formatPrecio(item.precio_final)}
                  </p>
                  {isBest && (
                    <span className="text-xs text-emerald-700 font-semibold">↓ más bajo</span>
                  )}
                </div>
              </div>

              {/* Detalles */}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                <span>
                  <span className="font-medium">Proveedor:</span>{" "}
                  {item.url_portal ? (
                    <a href={item.url_portal} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">
                      {item.nombre_proveedor}
                    </a>
                  ) : item.nombre_proveedor}
                </span>
                <span>
                  <span className="font-medium">Stock:</span>{" "}
                  <span className={stockInfo.color}>{stockInfo.label}</span>
                </span>
                <span>
                  <span className="font-medium">Actualizado:</span>{" "}
                  {formatFecha(item.fecha_actualizacion)}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Nota aclaratoria */}
      <p className="mt-4 text-xs text-slate-400 text-center">
        Los precios y el stock se actualizan periódicamente. Verifica disponibilidad con el proveedor antes de ordenar.
      </p>
    </div>
  );
}
