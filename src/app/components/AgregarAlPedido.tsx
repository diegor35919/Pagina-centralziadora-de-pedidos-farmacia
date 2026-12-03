"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { avisarCambioPedido } from "@/app/components/ContadorPedido";
import { agregarAlPedido } from "@/app/pedido-actions";
import { formatPrecio, formatStock, stockConocido } from "@/lib/formato";
import { CANTIDAD_MAXIMA } from "@/lib/pedido";
import type { OfertaProveedor } from "@/types";

export function AgregarAlPedido({ barcode, ofertas }: { barcode: string; ofertas: OfertaProveedor[] }) {
  const [texto, setTexto] = useState("1");
  const [proveedor, setProveedor] = useState("auto");
  const [enPedido, setEnPedido] = useState<number | null>(null);
  const [elegidoAlAgregar, setElegidoAlAgregar] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  const cantidad = Number(texto);
  const valida = Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= CANTIDAD_MAXIMA;
  const elegida = ofertas.find((o) => String(o.id_proveedor) === proveedor) ?? null;
  const mejor = ofertas.find((o) => o.stock > 0 || !stockConocido(o)) ?? null;
  const precio = (elegida ?? mejor)?.precio_final ?? null;

  function agregar() {
    if (!valida || pendiente) return;
    setError(null);
    startTransition(async () => {
      const res = await agregarAlPedido(barcode, cantidad, precio, elegida?.id_proveedor ?? null).catch(
        () => null
      );
      if (!res?.success) {
        setError(res?.error ?? "No se pudo agregar. Intenta nuevamente.");
        return;
      }
      setEnPedido(res.data ?? cantidad);
      setElegidoAlAgregar(elegida?.nombre_proveedor ?? null);
      setTexto("1");
      setProveedor("auto");
      avisarCambioPedido();
    });
  }

  return (
    <div className="flex flex-col items-start sm:items-end gap-1">
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {ofertas.length > 1 && (
          <select
            aria-label="Proveedor para el pedido"
            value={proveedor}
            onChange={(e) => setProveedor(e.target.value)}
            className="max-w-[13rem] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
          >
            <option value="auto">Mejor precio con stock</option>
            {ofertas.map((o) => (
              <option key={o.id_proveedor} value={o.id_proveedor}>
                {o.nombre_proveedor} · {formatPrecio(o.precio_final)}
                {formatStock(o).label === "Sin stock" ? " · sin stock" : ""}
              </option>
            ))}
          </select>
        )}
        <label className="sr-only" htmlFor={`cantidad-${barcode}`}>
          Cantidad
        </label>
        <input
          id={`cantidad-${barcode}`}
          type="number"
          inputMode="numeric"
          min={1}
          max={CANTIDAD_MAXIMA}
          step={1}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && agregar()}
          className={`w-16 rounded-lg border px-2 py-1 text-sm text-right ${
            valida ? "border-slate-300" : "border-red-400 bg-red-50"
          }`}
        />
        <button
          type="button"
          onClick={agregar}
          disabled={!valida || pendiente}
          className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
        >
          {pendiente ? "Agregando…" : "+ Agregar"}
        </button>
      </div>
      {enPedido !== null && !error && (
        <Link href="/pedido" className="text-xs font-medium text-emerald-700 hover:underline">
          ✓ {enPedido} en el pedido{elegidoAlAgregar ? ` (${elegidoAlAgregar})` : ""}
        </Link>
      )}
      {error && <p className="text-xs text-red-600 max-w-[16rem]">{error}</p>}
    </div>
  );
}
