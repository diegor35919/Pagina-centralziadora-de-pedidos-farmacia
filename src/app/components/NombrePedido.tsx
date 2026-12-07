"use client";

import { useState, useTransition } from "react";
import { renombrarPedido } from "@/app/pedido-actions";

export function NombrePedido({
  pedidoId,
  nombre,
  onGuardado,
  onCerrar,
}: {
  pedidoId: number;
  nombre: string | null;
  onGuardado: (nombre: string | null) => void;
  onCerrar?: () => void;
}) {
  const [valor, setValor] = useState(nombre ?? "");
  const [error, setError] = useState<string | null>(null);
  const [guardando, startTransition] = useTransition();

  function guardar() {
    if (valor.trim() === (nombre ?? "")) {
      onCerrar?.();
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await renombrarPedido(pedidoId, valor).catch(() => null);
      if (!res?.success) {
        setError(res?.error ?? "No se pudo guardar el nombre.");
        return;
      }
      setValor(res.data ?? "");
      onGuardado(res.data ?? null);
      onCerrar?.();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onBlur={guardar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setValor(nombre ?? "");
            onCerrar?.();
          }
        }}
        maxLength={80}
        disabled={guardando}
        autoFocus={Boolean(onCerrar)}
        placeholder="Ponle un nombre (opcional), ej. Reposición lunes"
        aria-label="Nombre del pedido"
        className="w-72 max-w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
      />
      {guardando && <span className="text-xs text-slate-400">Guardando…</span>}
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
