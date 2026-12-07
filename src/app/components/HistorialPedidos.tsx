"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { BotonCopiar } from "@/app/components/BotonCopiar";
import { NombrePedido } from "@/app/components/NombrePedido";
import { avisarCambioPedido } from "@/app/components/ContadorPedido";
import { anularPedido, listarPedidos, repetirPedido, restaurarPedido } from "@/app/pedido-actions";
import {
  descargarPedidoExcel,
  nombreArchivo,
  textoParaCopiar,
  type GrupoExportable,
  type PedidoExportable,
} from "@/lib/exportarPedido";
import { parseFechaUTC } from "@/lib/fechas";
import { conIva, formatFechaCompleta, formatPrecio } from "@/lib/formato";
import type { PedidoCerrado } from "@/types";

function agrupar(pedido: PedidoCerrado): GrupoExportable[] {
  const grupos = new Map<string, GrupoExportable>();
  for (const l of pedido.lineas) {
    const grupo = grupos.get(l.nombre_proveedor) ?? { proveedor: l.nombre_proveedor, lineas: [] };
    grupo.lineas.push({
      barcode: l.barcode,
      nombre: l.nombre_producto,
      cantidad: l.cantidad,
      precioUnitario: l.precio_unitario,
    });
    grupos.set(l.nombre_proveedor, grupo);
  }
  return [...grupos.values()]
    .map((g) => ({ ...g, lineas: g.lineas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) }))
    .sort((a, b) => total(b) - total(a));
}

function total(grupo: GrupoExportable): number {
  return grupo.lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0);
}

function TarjetaPedido({ pedido, onCambio }: { pedido: PedidoCerrado; onCambio: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [editandoNombre, setEditandoNombre] = useState(false);
  const [confirmandoAnular, setConfirmandoAnular] = useState(false);
  const [errorEstado, setErrorEstado] = useState<string | null>(null);
  const [cambiando, startCambio] = useTransition();
  const anulado = pedido.estado === "anulado";

  function cambiarEstado(accion: (id: number) => Promise<{ success: boolean; error?: string }>) {
    setErrorEstado(null);
    startCambio(async () => {
      const res = await accion(pedido.id).catch(() => null);
      setConfirmandoAnular(false);
      if (!res?.success) setErrorEstado(res?.error ?? "No se pudo guardar el cambio. Intenta nuevamente.");
      onCambio();
    });
  }
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState(false);
  const [repeticion, setRepeticion] = useState<{ ok: boolean; texto: string } | null>(null);
  const [repitiendo, startTransition] = useTransition();
  const grupos = agrupar(pedido);
  const totalPedido = grupos.reduce((s, g) => s + total(g), 0);
  const fecha = parseFechaUTC(pedido.cerrado_en);

  async function exportar() {
    setExportando(true);
    setError(false);
    const datos: PedidoExportable = {
      titulo: pedido.nombre ? `${pedido.nombre} (N° ${pedido.id})` : `Pedido N° ${pedido.id}`,
      fecha,
      grupos,
    };
    try {
      await descargarPedidoExcel(datos, nombreArchivo(fecha, `_n${pedido.id}`));
    } catch (err) {
      console.error(err);
      setError(true);
    } finally {
      setExportando(false);
    }
  }

  function repetir() {
    setRepeticion(null);
    startTransition(async () => {
      const res = await repetirPedido(pedido.id).catch(() => null);
      if (!res?.success || !res.data) {
        setRepeticion({ ok: false, texto: res?.error ?? "No se pudo repetir el pedido. Intenta nuevamente." });
        return;
      }
      const { agregados, omitidos } = res.data;
      const noExisten = omitidos.filter((o) => o.motivo === "no_existe").length;
      const limite = omitidos.filter((o) => o.motivo === "limite").length;
      const fallidos = omitidos.length - noExisten - limite;
      setRepeticion({
        ok: true,
        texto:
          `Se agregaron ${agregados} producto${agregados !== 1 ? "s" : ""} al pedido actual con los precios de hoy.` +
          (noExisten ? ` ${noExisten} ya no están en el catálogo.` : "") +
          (limite ? ` ${limite} no cupieron: el pedido llegó al máximo de productos.` : "") +
          (fallidos ? ` ${fallidos} no se pudieron agregar.` : ""),
      });
      avisarCambioPedido();
    });
  }

  return (
    <article
      className={`rounded-2xl border shadow-sm overflow-hidden ${
        anulado ? "border-slate-200 bg-slate-50" : "border-slate-200 bg-white"
      }`}
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <button type="button" onClick={() => setAbierto((a) => !a)} className="flex items-center gap-3 text-left">
          <span className={`text-slate-400 transition-transform ${abierto ? "rotate-90" : ""}`}>▶</span>
          <span>
            <span className="block font-semibold text-slate-900">
              <span className={anulado ? "text-slate-500 line-through" : ""}>
                {pedido.nombre ? `${pedido.nombre} · ` : ""}Pedido N° {pedido.id} · {formatFechaCompleta(pedido.cerrado_en)}
              </span>
              {anulado && (
                <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                  Anulado
                </span>
              )}
            </span>
            <span className="block text-xs text-slate-500">
              {pedido.lineas.length} línea{pedido.lineas.length !== 1 ? "s" : ""} ·{" "}
              {grupos.map((g) => g.proveedor).join(", ")}
              {pedido.cerrado_por && ` · marcado por ${pedido.cerrado_por}`}
            </span>
            {anulado && (
              <span className="block text-xs text-slate-500">
                Anulado{pedido.anulado_por ? ` por ${pedido.anulado_por}` : ""}
                {pedido.anulado_en ? ` el ${formatFechaCompleta(pedido.anulado_en)}` : ""}
              </span>
            )}
          </span>
        </button>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setEditandoNombre((e) => !e)}
            title={pedido.nombre ? "Cambiar el nombre" : "Ponerle nombre"}
            className="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100"
          >
            ✏️ {pedido.nombre ? "Nombre" : "Nombrar"}
          </button>
          <span className="text-right">
            <span className={`block text-lg font-extrabold ${anulado ? "text-slate-400 line-through" : "text-slate-900"}`}>
              {formatPrecio(totalPedido)}
            </span>
            <span className="block text-[11px] text-slate-500">neto · {formatPrecio(conIva(totalPedido))} con IVA</span>
          </span>
          {anulado ? (
            <button
              type="button"
              onClick={() => cambiarEstado(restaurarPedido)}
              disabled={cambiando}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            >
              {cambiando ? "Guardando…" : "Restaurar"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmandoAnular(true)}
              disabled={cambiando}
              className="rounded-lg px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Anular
            </button>
          )}
          <button
            type="button"
            onClick={repetir}
            disabled={repitiendo}
            title="Agrega estos productos y cantidades al pedido actual"
            className="rounded-lg border border-emerald-300 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
          >
            {repitiendo ? "Agregando…" : "Repetir"}
          </button>
          <button
            type="button"
            onClick={exportar}
            disabled={exportando}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            {exportando ? "Generando…" : "Excel"}
          </button>
        </div>
      </header>
      {editandoNombre && (
        <div className="border-t border-slate-100 px-4 py-2">
          <NombrePedido
            pedidoId={pedido.id}
            nombre={pedido.nombre}
            onGuardado={onCambio}
            onCerrar={() => setEditandoNombre(false)}
          />
        </div>
      )}
      {confirmandoAnular && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-800">
          <span>
            ¿Anular el pedido N° {pedido.id}? Queda en el historial como anulado y se puede restaurar.
          </span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => cambiarEstado(anularPedido)}
              disabled={cambiando}
              className="rounded-lg bg-red-600 px-3 py-1 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {cambiando ? "Anulando…" : "Sí, anular"}
            </button>
            <button
              type="button"
              onClick={() => setConfirmandoAnular(false)}
              className="rounded-lg px-3 py-1 font-semibold hover:bg-red-100"
            >
              Cancelar
            </button>
          </span>
        </div>
      )}
      {errorEstado && (
        <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">{errorEstado}</p>
      )}
      {repeticion && (
        <p
          className={`flex flex-wrap items-center gap-x-3 border-t px-4 py-2 text-xs ${
            repeticion.ok ? "border-emerald-100 bg-emerald-50 text-emerald-800" : "border-red-100 bg-red-50 text-red-700"
          }`}
        >
          {repeticion.texto}
          {repeticion.ok && (
            <Link href="/pedido" className="font-semibold underline">
              Ir al pedido →
            </Link>
          )}
        </p>
      )}
      {error && (
        <p className="border-t border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700">
          No se pudo generar el Excel. Intenta nuevamente.
        </p>
      )}
      {abierto && (
        <div className="border-t border-slate-100 divide-y divide-slate-100">
          {grupos.map((g) => (
            <section key={g.proveedor} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-800">{g.proveedor}</h3>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-slate-900">{formatPrecio(total(g))}</span>
                  <BotonCopiar texto={textoParaCopiar(g)} etiqueta={`lista de ${g.proveedor}`} rotulo="Copiar lista" />
                </div>
              </div>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {g.lineas.map((l, i) => (
                  <li key={`${l.barcode}-${i}`} className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_5rem_6rem_7rem] gap-x-3 text-slate-700">
                    <span className="min-w-0 break-words">
                      {l.nombre} <code className="text-xs text-slate-400">{l.barcode}</code>
                    </span>
                    <span className="text-right">{l.cantidad} u</span>
                    <span className="hidden sm:block text-right text-slate-500">{formatPrecio(l.precioUnitario)}</span>
                    <span className="hidden sm:block text-right font-semibold">{formatPrecio(l.precioUnitario * l.cantidad)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

export function HistorialPedidos({ pedidos: iniciales }: { pedidos: PedidoCerrado[] }) {
  const [pedidos, setPedidos] = useState(iniciales);
  const [verAnulados, setVerAnulados] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let activo = true;
    listarPedidos()
      .then((res) => {
        if (activo && res.success && res.data) setPedidos(res.data);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [version]);

  const anulados = pedidos.filter((p) => p.estado === "anulado").length;
  const visibles = verAnulados ? pedidos : pedidos.filter((p) => p.estado !== "anulado");

  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-slate-500">
        <p className="text-base font-medium">Todavía no hay pedidos marcados</p>
        <Link href="/pedido" className="text-sm font-semibold text-emerald-700 hover:underline">
          Ir al pedido actual
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {anulados > 0 && (
        <label className="flex items-center gap-2 self-end text-xs text-slate-600">
          <input
            type="checkbox"
            checked={verAnulados}
            onChange={(e) => setVerAnulados(e.target.checked)}
            className="h-4 w-4 accent-emerald-600"
          />
          Mostrar anulados ({anulados})
        </label>
      )}
      {visibles.length === 0 && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
          Todos los pedidos están anulados.
        </p>
      )}
      {visibles.map((p) => (
        <TarjetaPedido key={p.id} pedido={p} onCambio={() => setVersion((v) => v + 1)} />
      ))}
    </div>
  );
}
