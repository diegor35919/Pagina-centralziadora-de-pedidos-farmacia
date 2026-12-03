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

import { useState } from "react";
import { AgregarAlPedido } from "@/app/components/AgregarAlPedido";
import { BotonCopiar } from "@/app/components/BotonCopiar";
import {
  HORAS_DESACTUALIZADO,
  formatFechaCompleta,
  formatHace,
  formatPrecio,
  formatStock,
  horasDesde,
} from "@/lib/formato";
import { aplicarEnVivo, type ConEnVivo } from "@/lib/ofertas";
import type { OfertaProveedor, ProductoCotizado, ResultadoStockEnVivo } from "@/types";

interface ResultsTableProps {
  productos: ProductoCotizado[];
  truncado: boolean;
  aproximado?: boolean;
  terminoBuscado: string;
  /** Stock y precio consultados en vivo, por nombre de proveedor. */
  enVivo?: Record<string, ResultadoStockEnVivo>;
  /** Proveedores con una consulta en vivo en curso. */
  verificando?: string[];
}

type OfertaMostrada = ConEnVivo<OfertaProveedor>;

/** Aplica el stock en vivo y ordena: primero con stock (por precio), luego sin stock. */
function prepararOfertas(
  producto: ProductoCotizado,
  enVivo: Record<string, ResultadoStockEnVivo> | undefined
): OfertaMostrada[] {
  return aplicarEnVivo(producto.barcode, producto.ofertas, enVivo).sort(
    (a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.precio_final - b.precio_final
  );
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
  const [elegido, setElegido] = useState<number | null>(null);
  const ofertas = prepararOfertas(producto, enVivo);
  const disponibles = ofertas.filter((o) => o.stock > 0);
  const automatica = disponibles[0] ?? null;
  const elegida = ofertas.find((o) => o.id_proveedor === elegido) ?? null;
  const seleccion = elegida ?? automatica;

  function elegir(id: number) {
    setElegido(id === automatica?.id_proveedor ? null : id);
  }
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
        <div className="flex flex-col items-start sm:items-end gap-2 shrink-0">
          {comparable && ahorro > 0 && (
            <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              Ahorras {formatPrecio(ahorro)} ({Math.round((ahorro / peor) * 100)}%)
            </span>
          )}
          {!comparable && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
              Solo un proveedor
            </span>
          )}
          <AgregarAlPedido
            barcode={producto.barcode}
            seleccion={seleccion}
            elegidaAMano={elegida !== null}
            onAgregado={() => setElegido(null)}
          />
        </div>
      </header>

      <ul role="radiogroup" aria-label="Proveedor para el pedido" className="divide-y divide-slate-100">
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
          const seleccionada = seleccion?.id_proveedor === oferta.id_proveedor;

          return (
            <li
              key={oferta.nombre_proveedor}
              role="radio"
              aria-checked={seleccionada}
              tabIndex={0}
              title={seleccionada ? "Proveedor seleccionado para el pedido" : "Elegir este proveedor para el pedido"}
              onClick={() => elegir(oferta.id_proveedor)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  elegir(oferta.id_proveedor);
                }
              }}
              className={`grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_8rem_7rem_8rem] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-400 ${
                seleccionada
                  ? "bg-emerald-50 ring-2 ring-inset ring-emerald-500"
                  : esMejor
                    ? "bg-emerald-50/50 hover:bg-emerald-100"
                    : "hover:bg-slate-100"
              } ${sinStock && !enVerificacion && !seleccionada ? "opacity-60 hover:opacity-100" : ""}`}
            >
              <div className="min-w-0 flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                    seleccionada ? "border-emerald-600" : "border-slate-300"
                  }`}
                >
                  {seleccionada && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                </span>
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
                    onClick={(e) => e.stopPropagation()}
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
  aproximado = false,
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
        {aproximado && (
          <p className="mt-2 text-sm text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
            No hay coincidencias exactas para &quot;{terminoBuscado}&quot;. Estos son los productos con nombre más
            parecido.
          </p>
        )}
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
