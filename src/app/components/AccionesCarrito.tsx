"use client";

import { useState, useTransition } from "react";
import { agregarAlCarrito } from "@/app/carrito-actions";
import { BotonCopiar } from "@/app/components/BotonCopiar";
import { textoParaMediven, type GrupoExportable } from "@/lib/exportarPedido";
import type { ResultadoCarrito } from "@/types";

const CON_CARRITO = new Set(["Gava", "Provefarma"]);

function ResultadoAgregado({
  resultado,
  grupo,
  onCerrar,
}: {
  resultado: ResultadoCarrito;
  grupo: GrupoExportable;
  onCerrar: () => void;
}) {
  const nombres = new Map(grupo.lineas.map((l) => [l.barcode, l.nombre]));
  const pedidas = new Map<string, number>();
  for (const l of grupo.lineas) pedidas.set(l.barcode, (pedidas.get(l.barcode) ?? 0) + l.cantidad);
  const agregados = resultado.lineas.filter((l) => l.estado === "agregado");
  const problemas = resultado.lineas.filter(
    (l) => l.estado !== "agregado" || (l.cantidad !== undefined && l.cantidad < (pedidas.get(l.barcode) ?? 0))
  );
  const todo = problemas.length === 0;

  return (
    <div
      className={`border-b px-4 py-3 text-sm ${
        todo ? "border-emerald-100 bg-emerald-50 text-emerald-900" : "border-amber-100 bg-amber-50 text-amber-900"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          {agregados.length} de {resultado.lineas.length} producto{resultado.lineas.length !== 1 ? "s" : ""} en el
          carrito de {resultado.proveedor}. No se compró nada.
        </p>
        <div className="flex items-center gap-2">
          <a
            href={resultado.urlCarrito}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            Abrir carrito de {resultado.proveedor} ↗
          </a>
          <button
            type="button"
            onClick={onCerrar}
            className="rounded-lg px-2 py-1.5 text-xs font-semibold hover:bg-black/5"
          >
            Cerrar
          </button>
        </div>
      </div>
      {problemas.length > 0 && (
        <ul className="mt-2 flex flex-col gap-0.5 text-xs">
          {problemas.map((l) => (
            <li key={l.barcode}>
              <span className="font-medium">{nombres.get(l.barcode) ?? l.barcode}</span>
              {": "}
              {l.estado === "no_disponible"
                ? `no está disponible en ${resultado.proveedor}.`
                : l.estado === "error"
                  ? `no se pudo agregar${l.mensaje ? ` (${l.mensaje})` : ""}.`
                  : `se agregaron ${l.cantidad} de ${pedidas.get(l.barcode)}${l.mensaje ? ` (${l.mensaje})` : ""}.`}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs opacity-80">Revisa el carrito en el portal y confirma la compra allá.</p>
    </div>
  );
}

export function AccionesCarrito({ grupo }: { grupo: GrupoExportable }) {
  const [confirmando, setConfirmando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoCarrito | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, startTransition] = useTransition();

  if (grupo.proveedor === "Mediven") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-2 text-xs text-slate-600">
        <span>
          Para Mediven: copia la lista, abre <strong>Pedido</strong> en su portal, haz clic en la grilla y pega
          (Ctrl+V).
        </span>
        <BotonCopiar texto={textoParaMediven(grupo)} etiqueta="lista para Mediven" rotulo="Copiar para Mediven" />
      </div>
    );
  }

  if (!CON_CARRITO.has(grupo.proveedor)) return null;

  function agregar() {
    setError(null);
    startTransition(async () => {
      const res = await agregarAlCarrito(
        grupo.proveedor,
        grupo.lineas.map((l) => ({ barcode: l.barcode, cantidad: l.cantidad }))
      ).catch(() => null);
      setConfirmando(false);
      if (!res?.success || !res.data) {
        setError(res?.error ?? `No se pudo conectar con ${grupo.proveedor}.`);
        return;
      }
      setResultado(res.data);
    });
  }

  if (resultado) {
    return <ResultadoAgregado resultado={resultado} grupo={grupo} onCerrar={() => setResultado(null)} />;
  }

  return (
    <div className="border-b border-slate-100 bg-white px-4 py-2 text-xs">
      {confirmando ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-slate-700">
          <span>
            Se pondrán {grupo.lineas.length} producto{grupo.lineas.length !== 1 ? "s" : ""} en el carrito de{" "}
            {grupo.proveedor} con estas cantidades. <strong>No se compra nada</strong>: después lo revisas y confirmas
            en su portal.
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={agregar}
              disabled={ocupado}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {ocupado ? "Agregando…" : "Sí, agregar al carrito"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmando(false)}
              disabled={ocupado}
              className="rounded-lg px-3 py-1.5 font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancelar
            </button>
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {error ? <span className="text-red-700">{error}</span> : <span className="text-slate-500" />}
          <button
            type="button"
            onClick={() => setConfirmando(true)}
            className="rounded-lg border border-emerald-300 px-3 py-1.5 font-semibold text-emerald-700 hover:bg-emerald-50"
          >
            🛒 Añadir al carrito de {grupo.proveedor}
          </button>
        </div>
      )}
    </div>
  );
}
