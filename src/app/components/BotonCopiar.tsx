"use client";
/**
 * Botón pequeño para copiar un texto (nombre o EAN) y pegarlo en el buscador
 * del portal del proveedor. Muestra un ✓ durante 1,5 s al copiar.
 */

import { useState } from "react";

export function BotonCopiar({
  texto,
  etiqueta,
  rotulo,
}: {
  texto: string;
  etiqueta: string;
  rotulo?: string;
}) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
    } catch {
      // Navegadores sin Clipboard API (o sin HTTPS): copia con un textarea temporal.
      const area = document.createElement("textarea");
      area.value = texto;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 1_500);
  }

  return (
    <button
      type="button"
      onClick={copiar}
      title={copiado ? "¡Copiado!" : `Copiar ${etiqueta}`}
      aria-label={copiado ? "Copiado" : `Copiar ${etiqueta}`}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md transition-colors ${
        rotulo ? "border border-slate-300 px-2.5 py-1 text-xs font-semibold" : "p-1"
      } ${
        copiado
          ? "text-emerald-600"
          : `${rotulo ? "text-slate-600" : "text-slate-400"} hover:text-slate-700 hover:bg-slate-100`
      }`}
    >
      {copiado ? (
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
        </svg>
      ) : (
        <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M5 15V5a2 2 0 012-2h10" />
        </svg>
      )}
      {rotulo && <span>{copiado ? "¡Copiado!" : rotulo}</span>}
    </button>
  );
}
