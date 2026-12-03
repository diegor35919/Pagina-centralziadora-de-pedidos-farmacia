"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { avisarCambioPedido } from "@/app/components/ContadorPedido";
import { agregarAlPedido } from "@/app/pedido-actions";
import { CANTIDAD_MAXIMA } from "@/lib/pedido";

export function AgregarAlPedido({ barcode, precio }: { barcode: string; precio: number | null }) {
  const [texto, setTexto] = useState("1");
  const [enPedido, setEnPedido] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();

  const cantidad = Number(texto);
  const valida = Number.isInteger(cantidad) && cantidad >= 1 && cantidad <= CANTIDAD_MAXIMA;

  function agregar() {
    if (!valida || pendiente) return;
    setError(null);
    startTransition(async () => {
      const res = await agregarAlPedido(barcode, cantidad, precio).catch(() => null);
      if (!res?.success) {
        setError(res?.error ?? "No se pudo agregar. Intenta nuevamente.");
        return;
      }
      setEnPedido(res.data ?? cantidad);
      setTexto("1");
      avisarCambioPedido();
    });
  }

  return (
    <div className="flex flex-col items-start sm:items-end gap-1">
      <div className="flex items-center gap-1.5">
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
          ✓ {enPedido} en el pedido
        </Link>
      )}
      {error && <p className="text-xs text-red-600 max-w-[16rem]">{error}</p>}
    </div>
  );
}
