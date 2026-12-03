"use client";

import { useState, useTransition } from "react";
import { agregarVarios, resolverLista } from "@/app/pedido-actions";
import { formatPrecio } from "@/lib/formato";
import { interpretarLista, type LineaLista } from "@/lib/lista";
import { CANTIDAD_MAXIMA } from "@/lib/pedido";
import type { ProductoResuelto, ResolucionLinea } from "@/types";

interface FilaRevision {
  linea: LineaLista;
  resolucion: ResolucionLinea;
  elegido: ProductoResuelto | null;
  cantidad: string;
  incluir: boolean;
}

const EJEMPLO = "7800000000017\t10\n7800000000024\t5\nParacetamol 500 mg\t20";

function cantidadValida(texto: string): boolean {
  const n = Number(texto);
  return Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA;
}

function DetalleProducto({ producto }: { producto: ProductoResuelto }) {
  return (
    <div className="min-w-0">
      <p className="font-medium text-slate-900 break-words">{producto.nombre_comercial}</p>
      <p className="text-xs text-slate-500">
        <code className="font-mono">{producto.barcode}</code>
        {producto.mejor_precio !== null && producto.mejor_proveedor
          ? ` · desde ${formatPrecio(producto.mejor_precio)} en ${producto.mejor_proveedor}`
          : " · sin stock informado"}
      </p>
    </div>
  );
}

export function PegarLista({ onAgregado, abiertoInicial = false }: { onAgregado: () => void; abiertoInicial?: boolean }) {
  const [abierto, setAbierto] = useState(abiertoInicial);
  const [texto, setTexto] = useState("");
  const [filas, setFilas] = useState<FilaRevision[] | null>(null);
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [ocupado, startTransition] = useTransition();

  function revisar() {
    const lineas = interpretarLista(texto);
    if (lineas.length === 0) {
      setMensaje({ tipo: "error", texto: "No se encontraron productos en el texto pegado." });
      return;
    }
    setMensaje(null);
    startTransition(async () => {
      const res = await resolverLista(lineas.map((l) => ({ ean: l.ean, nombre: l.nombre }))).catch(() => null);
      if (!res?.success || !res.data) {
        setMensaje({ tipo: "error", texto: res?.error ?? "No se pudo revisar la lista. Intenta nuevamente." });
        return;
      }
      setFilas(
        lineas.map((linea, i) => {
          const resolucion = res.data![i];
          const elegido = resolucion.estado === "encontrado" ? resolucion.producto : null;
          return {
            linea,
            resolucion,
            elegido,
            cantidad: String(linea.cantidad),
            incluir: elegido !== null && linea.cantidadValida,
          };
        })
      );
    });
  }

  function actualizar(i: number, cambio: Partial<FilaRevision>) {
    setFilas((prev) => prev && prev.map((f, j) => (j === i ? { ...f, ...cambio } : f)));
  }

  const incluidas = (filas ?? []).filter((f) => f.incluir && f.elegido && cantidadValida(f.cantidad));
  const conError = (filas ?? []).filter((f) => f.incluir && (!f.elegido || !cantidadValida(f.cantidad)));
  const primeraLinea = new Map<string, number>();
  for (const f of filas ?? []) {
    if (f.incluir && f.elegido && !primeraLinea.has(f.elegido.barcode)) primeraLinea.set(f.elegido.barcode, f.linea.linea);
  }

  function agregar() {
    if (incluidas.length === 0 || conError.length > 0) return;
    startTransition(async () => {
      const res = await agregarVarios(
        incluidas.map((f) => ({ barcode: f.elegido!.barcode, cantidad: Number(f.cantidad) }))
      ).catch(() => null);
      if (!res?.success || !res.data) {
        setMensaje({ tipo: "error", texto: res?.error ?? "No se pudo agregar la lista. Intenta nuevamente." });
        return;
      }
      const { agregados, omitidos } = res.data;
      const limite = omitidos.filter((o) => o.motivo === "limite").length;
      const otros = omitidos.length - limite;
      setMensaje({
        tipo: omitidos.length ? "error" : "ok",
        texto:
          `Se agregaron ${agregados} producto${agregados !== 1 ? "s" : ""} al pedido.` +
          (limite ? ` ${limite} no cupieron: el pedido llegó al máximo de productos.` : "") +
          (otros ? ` ${otros} no se pudieron agregar.` : ""),
      });
      setFilas(null);
      setTexto("");
      onAgregado();
    });
  }

  if (!abierto) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          Pegar lista de productos
        </button>
        {mensaje && (
          <p className={`text-sm ${mensaje.tipo === "ok" ? "text-emerald-700" : "text-amber-700"}`}>{mensaje.texto}</p>
        )}
      </div>
    );
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">Pegar lista de productos</h3>
          <p className="text-xs text-slate-500">
            Copia desde Excel las columnas de EAN (o nombre) y cantidad, y pégalas aquí. Un producto por línea.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAbierto(false);
            setFilas(null);
          }}
          className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
        >
          Cerrar
        </button>
      </header>

      {mensaje && (
        <p
          className={`mx-4 mt-3 rounded-lg border px-3 py-2 text-sm ${
            mensaje.tipo === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          {mensaje.texto}
        </p>
      )}

      {filas === null ? (
        <div className="flex flex-col gap-3 p-4">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={8}
            placeholder={EJEMPLO}
            aria-label="Lista de productos"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Si no viene la cantidad se usa 1. Los nombres que coincidan con varios productos se pueden elegir en el
              siguiente paso.
            </p>
            <button
              type="button"
              onClick={revisar}
              disabled={ocupado || texto.trim().length === 0}
              className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {ocupado ? "Revisando…" : "Revisar lista"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          <ul className="divide-y divide-slate-100">
            {filas.map((f, i) => {
              const repetidaDe =
                f.incluir && f.elegido && primeraLinea.get(f.elegido.barcode) !== f.linea.linea
                  ? primeraLinea.get(f.elegido.barcode)
                  : undefined;
              return (
                <li
                  key={f.linea.linea}
                  className={`grid grid-cols-[auto_1fr] md:grid-cols-[auto_minmax(0,1fr)_6rem] items-start gap-x-3 gap-y-2 px-4 py-3 text-sm ${
                    f.incluir ? "" : "bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Incluir línea ${f.linea.linea}`}
                    checked={f.incluir}
                    disabled={!f.elegido}
                    onChange={(e) => actualizar(i, { incluir: e.target.checked })}
                    className="mt-1 h-4 w-4 accent-emerald-600"
                  />
                  <div className="min-w-0 flex flex-col gap-1">
                    <p className="truncate text-xs text-slate-400">
                      Línea {f.linea.linea}: <span className="font-mono">{f.linea.texto}</span>
                    </p>
                    {f.resolucion.estado === "no_encontrado" && (
                      <p className="font-medium text-red-700">
                        {f.linea.ean ? `No hay ningún producto con el EAN ${f.linea.ean}.` : "No se encontró el producto."}
                      </p>
                    )}
                    {f.resolucion.estado === "ambiguo" && (
                      <select
                        aria-label={`Producto de la línea ${f.linea.linea}`}
                        value={f.elegido?.barcode ?? ""}
                        onChange={(e) => {
                          const opcion =
                            f.resolucion.estado === "ambiguo"
                              ? (f.resolucion.opciones.find((o) => o.barcode === e.target.value) ?? null)
                              : null;
                          actualizar(i, { elegido: opcion, incluir: opcion !== null });
                        }}
                        className="w-full max-w-xl rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-sm"
                      >
                        <option value="">Coincide con varios productos: elige uno…</option>
                        {f.resolucion.opciones.map((o) => (
                          <option key={o.barcode} value={o.barcode}>
                            {o.nombre_comercial}
                            {o.mejor_precio !== null ? ` · desde ${formatPrecio(o.mejor_precio)}` : ""}
                          </option>
                        ))}
                      </select>
                    )}
                    {f.elegido && <DetalleProducto producto={f.elegido} />}
                    {repetidaDe !== undefined && (
                      <p className="text-xs text-amber-700">Repetido: se suma con la línea {repetidaDe}.</p>
                    )}
                  </div>
                  <div className="col-start-2 md:col-start-auto">
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label={`Cantidad de la línea ${f.linea.linea}`}
                      min={1}
                      max={CANTIDAD_MAXIMA}
                      value={f.cantidad}
                      onChange={(e) => actualizar(i, { cantidad: e.target.value })}
                      className={`w-24 rounded-lg border px-2 py-1 text-right ${
                        cantidadValida(f.cantidad) ? "border-slate-300" : "border-red-400 bg-red-50"
                      }`}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-4 py-3">
            <p className="text-xs text-slate-500">
              {incluidas.length} de {filas.length} línea{filas.length !== 1 ? "s" : ""} lista
              {incluidas.length !== 1 ? "s" : ""} para agregar
              {conError.length > 0 && ` · ${conError.length} con cantidad o producto por corregir`}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFilas(null)}
                disabled={ocupado}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Volver a editar
              </button>
              <button
                type="button"
                onClick={agregar}
                disabled={ocupado || incluidas.length === 0 || conError.length > 0}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {ocupado ? "Agregando…" : `Agregar ${incluidas.length} al pedido`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
