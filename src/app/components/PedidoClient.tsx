"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { verificarStockEnVivo } from "@/app/actions";
import { BotonCopiar } from "@/app/components/BotonCopiar";
import { PegarLista } from "@/app/components/PegarLista";
import { avisarCambioPedido } from "@/app/components/ContadorPedido";
import {
  cambiarCantidad,
  cerrarPedido,
  fijarProveedor,
  obtenerPedidoBorrador,
  quitarDelPedido,
  vaciarPedido,
} from "@/app/pedido-actions";
import {
  descargarPedidoExcel,
  nombreArchivo,
  textoParaCopiar,
  type GrupoExportable,
  type PedidoExportable,
} from "@/lib/exportarPedido";
import { formatFechaCompleta, formatHace, formatPrecio, formatStock } from "@/lib/formato";
import type { ConEnVivo } from "@/lib/ofertas";
import {
  CANTIDAD_MAXIMA,
  repartirPedido,
  type GrupoProveedor,
  type LineaReparto,
  type PendienteReparto,
  type Reparto,
} from "@/lib/pedido";
import type { ItemPedido, OfertaPedido, PedidoBorrador, ResultadoStockEnVivo } from "@/types";

const PROVEEDORES_EN_VIVO = ["Provefarma", "Gava"];
const LOTE_EN_VIVO = 60;

type Oferta = ConEnVivo<OfertaPedido>;

function enLotes<T>(lista: T[], tamano: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < lista.length; i += tamano) lotes.push(lista.slice(i, i + tamano));
  return lotes;
}

async function consultarProveedor(
  proveedor: string,
  barcodes: string[]
): Promise<ResultadoStockEnVivo | null> {
  const respuestas = await Promise.all(
    enLotes(barcodes, LOTE_EN_VIVO).map((lote) =>
      verificarStockEnVivo(proveedor, lote)
        .then((r) => r.data ?? null)
        .catch(() => null)
    )
  );
  const validas = respuestas.filter((r): r is ResultadoStockEnVivo => r !== null);
  if (validas.length === 0) return null;
  return {
    proveedor,
    porBarcode: Object.assign({}, ...validas.map((r) => r.porBarcode)),
    consultadoEn: validas[0].consultadoEn,
  };
}

function exportable(reparto: Reparto, fecha: Date): PedidoExportable {
  return {
    titulo: "Pedido por proveedor",
    fecha,
    ahorro: reparto.ahorro,
    despacho: reparto.despacho,
    grupos: reparto.grupos.map(
      (g): GrupoExportable => ({
        proveedor: g.proveedor,
        lineas: g.lineas.map((l) => ({
          barcode: l.barcode,
          nombre: l.nombre,
          cantidad: l.cantidad,
          precioUnitario: l.precioUnitario,
          stock: l.stockConocido ? `${l.stock}${l.enVivo ? " (en vivo)" : ""}` : "No informado",
        })),
      })
    ),
    pendientes: reparto.pendientes.map((p) => ({
      barcode: p.barcode,
      nombre: p.nombre,
      cantidad: p.cantidad,
      motivo:
        p.motivo === "sin_stock"
          ? "Sin stock en ningún proveedor"
          : `Stock insuficiente: faltan ${p.cantidad} de ${p.cantidadPedida}`,
    })),
  };
}

function CampoCantidad({
  valor,
  onConfirmar,
  deshabilitado,
}: {
  valor: number;
  onConfirmar: (n: number) => void;
  deshabilitado?: boolean;
}) {
  const [texto, setTexto] = useState(String(valor));
  const [base, setBase] = useState(valor);
  if (base !== valor) {
    setBase(valor);
    setTexto(String(valor));
  }

  const n = Number(texto);
  const valida = Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAXIMA;

  function confirmar() {
    if (!valida) {
      setTexto(String(valor));
      return;
    }
    if (n !== valor) onConfirmar(n);
  }

  return (
    <input
      type="number"
      inputMode="numeric"
      aria-label="Cantidad"
      min={1}
      max={CANTIDAD_MAXIMA}
      step={1}
      value={texto}
      disabled={deshabilitado}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className={`w-20 rounded-lg border px-2 py-1 text-sm text-right ${
        valida ? "border-slate-300" : "border-red-400 bg-red-50"
      }`}
    />
  );
}

function SelectorProveedor({
  ofertas,
  fijado,
  onCambiar,
  deshabilitado,
}: {
  ofertas: Oferta[];
  fijado: number | null;
  onCambiar: (id: number | null) => void;
  deshabilitado?: boolean;
}) {
  const ordenadas = [...ofertas].sort((a, b) => a.precio_final - b.precio_final);
  return (
    <select
      aria-label="Proveedor"
      value={fijado === null ? "auto" : String(fijado)}
      disabled={deshabilitado}
      onChange={(e) => onCambiar(e.target.value === "auto" ? null : Number(e.target.value))}
      className="w-full max-w-[16rem] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
    >
      <option value="auto">Automático (mejor precio con stock)</option>
      {ordenadas.map((o) => (
        <option key={o.id_proveedor} value={o.id_proveedor}>
          {o.nombre_proveedor} · {formatPrecio(o.precio_final)} · {formatStock(o).label}
        </option>
      ))}
    </select>
  );
}

function Etiqueta({ children, tono }: { children: React.ReactNode; tono: "verde" | "ambar" | "rojo" | "gris" }) {
  const colores = {
    verde: "bg-emerald-50 text-emerald-800 border-emerald-200",
    ambar: "bg-amber-50 text-amber-800 border-amber-200",
    rojo: "bg-red-50 text-red-700 border-red-200",
    gris: "bg-slate-100 text-slate-600 border-slate-200",
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${colores[tono]}`}>
      {children}
    </span>
  );
}

function EtiquetasLinea({ linea, verificando }: { linea: LineaReparto; verificando: boolean }) {
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {linea.enVivo ? (
        <Etiqueta tono="verde">● en vivo</Etiqueta>
      ) : verificando ? (
        <Etiqueta tono="gris">verificando…</Etiqueta>
      ) : linea.datoAntiguo ? (
        <Etiqueta tono="ambar">⚠ dato {formatHace(linea.fechaDato)}</Etiqueta>
      ) : null}
      {!linea.stockConocido && <Etiqueta tono="gris">stock no informado</Etiqueta>}
      {linea.dividido && (
        <Etiqueta tono="ambar">
          Dividido: {linea.cantidad} de {linea.cantidadPedida} aquí
        </Etiqueta>
      )}
      {linea.fijado && <Etiqueta tono="gris">elegido a mano</Etiqueta>}
      {linea.consolidado && <Etiqueta tono="verde">agrupado para ahorrar despacho</Etiqueta>}
      {linea.fijadoSinStock && (
        <Etiqueta tono="rojo">
          {linea.stock <= 0 ? "⚠ sin stock" : `⚠ solo tiene ${linea.stock}`}
        </Etiqueta>
      )}
      {linea.fijadoNoDisponible && (
        <Etiqueta tono="ambar">el proveedor elegido ya no lo ofrece</Etiqueta>
      )}
      {linea.variacionPrecio !== null && (
        <Etiqueta tono={linea.variacionPrecio > 0 ? "rojo" : "verde"}>
          {linea.variacionPrecio > 0 ? "subió" : "bajó"} {formatPrecio(Math.abs(linea.variacionPrecio))} desde que se agregó
        </Etiqueta>
      )}
    </div>
  );
}

interface Acciones {
  onCantidad: (barcode: string, n: number) => void;
  onProveedor: (barcode: string, id: number | null) => void;
  onQuitar: (barcode: string) => void;
  ocupado: boolean;
}

function BotonQuitar({ onClick, deshabilitado }: { onClick: () => void; deshabilitado?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={deshabilitado}
      aria-label="Quitar del pedido"
      title="Quitar del pedido"
      className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
      </svg>
    </button>
  );
}

function FilaLinea({
  linea,
  fijado,
  verificando,
  acciones,
}: {
  linea: LineaReparto;
  fijado: number | null;
  verificando: boolean;
  acciones: Acciones;
}) {
  return (
    <li className="grid grid-cols-[1fr_auto] md:grid-cols-[minmax(0,1fr)_6rem_7rem_7rem_minmax(0,14rem)_2rem] items-center gap-x-3 gap-y-2 px-4 py-3 text-sm">
      <div className="min-w-0 col-span-2 md:col-span-1">
        <p className="font-medium text-slate-900 break-words">{linea.nombre}</p>
        <p className="flex items-center gap-1 text-xs text-slate-500">
          <code className="font-mono">{linea.barcode}</code>
          <BotonCopiar texto={linea.barcode} etiqueta="código EAN" />
        </p>
        <EtiquetasLinea linea={linea} verificando={verificando} />
      </div>
      <div className="flex items-center gap-2 md:justify-end">
        <CampoCantidad
          valor={linea.cantidadPedida}
          deshabilitado={acciones.ocupado}
          onConfirmar={(n) => acciones.onCantidad(linea.barcode, n)}
        />
      </div>
      <div className="text-right">
        <span className="font-semibold text-slate-900">{formatPrecio(linea.precioUnitario)}</span>
        <span className="block text-[11px] text-slate-400">c/u</span>
      </div>
      <div className="text-right font-bold text-slate-900">{formatPrecio(linea.subtotal)}</div>
      <div className="col-span-2 md:col-span-1 flex items-center gap-2">
        <SelectorProveedor
          ofertas={linea.ofertas}
          fijado={fijado}
          deshabilitado={acciones.ocupado}
          onCambiar={(id) => acciones.onProveedor(linea.barcode, id)}
        />
        <span className="md:hidden">
          <BotonQuitar onClick={() => acciones.onQuitar(linea.barcode)} deshabilitado={acciones.ocupado} />
        </span>
      </div>
      <div className="hidden md:block">
        <BotonQuitar onClick={() => acciones.onQuitar(linea.barcode)} deshabilitado={acciones.ocupado} />
      </div>
    </li>
  );
}

function TarjetaProveedor({
  grupo,
  variosProveedores,
  conCondiciones,
  fijados,
  verificando,
  acciones,
}: {
  grupo: GrupoProveedor;
  variosProveedores: boolean;
  conCondiciones: boolean;
  fijados: Map<string, number | null>;
  verificando: boolean;
  acciones: Acciones;
}) {
  const copiable: GrupoExportable = {
    proveedor: grupo.proveedor,
    lineas: grupo.lineas.map((l) => ({
      barcode: l.barcode,
      nombre: l.nombre,
      cantidad: l.cantidad,
      precioUnitario: l.precioUnitario,
    })),
  };
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            {grupo.urlPortal ? (
              <a href={grupo.urlPortal} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">
                {grupo.proveedor}
              </a>
            ) : (
              grupo.proveedor
            )}
          </h3>
          <p className="text-xs text-slate-500">
            {grupo.lineas.length} producto{grupo.lineas.length !== 1 ? "s" : ""} · {grupo.unidades.toLocaleString("es-CL")} unidades
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-right">
            <span className="block text-lg font-extrabold text-slate-900">
              {formatPrecio(grupo.total + grupo.despacho)}
            </span>
            {conCondiciones && (
              <span className="block text-[11px] text-slate-500">
                {grupo.despacho > 0 ? `incluye despacho ${formatPrecio(grupo.despacho)}` : "despacho gratis"}
              </span>
            )}
          </span>
          <BotonCopiar texto={textoParaCopiar(copiable)} etiqueta={`lista de ${grupo.proveedor}`} rotulo="Copiar lista" />
        </div>
      </header>
      {grupo.faltaParaMinimo !== null && (
        <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs font-medium text-red-700">
          No llega al pedido mínimo: faltan {formatPrecio(grupo.faltaParaMinimo)}. Agrega productos o muévelos a otro
          proveedor.
        </p>
      )}
      {grupo.faltaParaDespachoGratis !== null && grupo.faltaParaMinimo === null && (
        <p className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Te faltan {formatPrecio(grupo.faltaParaDespachoGratis)} para el despacho gratis.
        </p>
      )}
      {!conCondiciones && variosProveedores && grupo.lineas.length === 1 && (
        <p className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          Solo 1 producto en este proveedor. Si su despacho tiene costo, revisa si conviene moverlo a otro.
        </p>
      )}
      <ul className="divide-y divide-slate-100">
        {grupo.lineas.map((linea) => (
          <FilaLinea
            key={`${linea.barcode}-${linea.proveedor}`}
            linea={linea}
            fijado={fijados.get(linea.barcode) ?? null}
            verificando={verificando}
            acciones={acciones}
          />
        ))}
      </ul>
    </section>
  );
}

function TarjetaPendientes({ pendientes, acciones }: { pendientes: PendienteReparto[]; acciones: Acciones }) {
  return (
    <section className="rounded-2xl border border-red-200 bg-white shadow-sm overflow-hidden">
      <header className="border-b border-red-100 bg-red-50 px-4 py-3">
        <h3 className="text-base font-bold text-red-800">Sin stock suficiente</h3>
        <p className="text-xs text-red-700">
          No se incluyen en el Excel ni en las listas. Al marcar el pedido, quedan guardados en el próximo pedido.
        </p>
      </header>
      <ul className="divide-y divide-slate-100">
        {pendientes.map((p) => (
          <li
            key={p.barcode}
            className="grid grid-cols-[1fr_auto] md:grid-cols-[minmax(0,1fr)_6rem_minmax(0,14rem)_2rem] items-center gap-x-3 gap-y-2 px-4 py-3 text-sm"
          >
            <div className="min-w-0 col-span-2 md:col-span-1">
              <p className="font-medium text-slate-900 break-words">{p.nombre}</p>
              <p className="flex items-center gap-1 text-xs text-slate-500">
                <code className="font-mono">{p.barcode}</code>
                <BotonCopiar texto={p.barcode} etiqueta="código EAN" />
              </p>
              <p className="mt-1 text-xs font-medium text-red-700">
                {p.motivo === "sin_stock"
                  ? p.ofertas.length
                    ? "Ningún proveedor tiene stock."
                    : "Ningún proveedor lo ofrece actualmente."
                  : `Faltan ${p.cantidad} de ${p.cantidadPedida}: el resto quedó asignado arriba.`}
              </p>
            </div>
            <CampoCantidad
              valor={p.cantidadPedida}
              deshabilitado={acciones.ocupado}
              onConfirmar={(n) => acciones.onCantidad(p.barcode, n)}
            />
            <div className="col-span-2 md:col-span-1 flex items-center gap-2">
              {p.ofertas.length > 0 && (
                <SelectorProveedor
                  ofertas={p.ofertas}
                  fijado={p.idProveedorFijado}
                  deshabilitado={acciones.ocupado}
                  onCambiar={(id) => acciones.onProveedor(p.barcode, id)}
                />
              )}
              <span className="md:hidden">
                <BotonQuitar onClick={() => acciones.onQuitar(p.barcode)} deshabilitado={acciones.ocupado} />
              </span>
            </div>
            <div className="hidden md:block">
              <BotonQuitar onClick={() => acciones.onQuitar(p.barcode)} deshabilitado={acciones.ocupado} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface RespuestaEnVivo {
  clave: string;
  ronda: number;
  resultado: ResultadoStockEnVivo | null;
}

interface Cerrado {
  fecha: Date;
  pedido: PedidoExportable;
  pendientes: number;
}

export function PedidoClient({ inicial }: { inicial: PedidoBorrador }) {
  const [pedido, setPedido] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [ronda, setRonda] = useState(0);
  const [respuestas, setRespuestas] = useState<Record<string, RespuestaEnVivo>>({});
  const [cerrado, setCerrado] = useState<Cerrado | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [ocupado, startTransition] = useTransition();

  const recargar = useCallback(async () => {
    const res = await obtenerPedidoBorrador().catch(() => null);
    if (res?.success && res.data) setPedido(res.data);
    avisarCambioPedido();
  }, []);

  useEffect(() => {
    let activo = true;
    const actualizar = () => {
      obtenerPedidoBorrador()
        .then((res) => {
          if (activo && res.success && res.data) setPedido(res.data);
        })
        .catch(() => {});
    };
    const alVolver = () => {
      if (document.visibilityState === "visible") actualizar();
    };
    actualizar();
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      activo = false;
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);

  const consultas = PROVEEDORES_EN_VIVO.map((proveedor) => ({
    proveedor,
    barcodes: pedido.items
      .filter((i) => i.ofertas.some((o) => o.nombre_proveedor === proveedor))
      .map((i) => i.barcode)
      .sort(),
  })).filter((c) => c.barcodes.length > 0);
  const clave = JSON.stringify(consultas);

  useEffect(() => {
    let cancelado = false;
    for (const { proveedor, barcodes } of JSON.parse(clave) as typeof consultas) {
      consultarProveedor(proveedor, barcodes).then((resultado) => {
        if (cancelado) return;
        setRespuestas((prev) => ({
          ...prev,
          [proveedor]: { clave, ronda, resultado: resultado ?? prev[proveedor]?.resultado ?? null },
        }));
      });
    }
    return () => {
      cancelado = true;
    };
  }, [clave, ronda]);

  const enVivo: Record<string, ResultadoStockEnVivo> = {};
  for (const [proveedor, r] of Object.entries(respuestas)) {
    if (r.resultado) enVivo[proveedor] = r.resultado;
  }
  const verificando = consultas
    .map((c) => c.proveedor)
    .filter((p) => respuestas[p]?.clave !== clave || respuestas[p]?.ronda !== ronda);
  const sinPrimeraRespuesta = consultas.some((c) => !(c.proveedor in respuestas));

  const reparto = repartirPedido(pedido.items, enVivo, pedido.condiciones);
  const conCondiciones = new Set(pedido.condiciones.map((c) => c.id_proveedor));
  const fijados = useMemo(
    () => new Map(pedido.items.map((i) => [i.barcode, i.id_proveedor_fijado])),
    [pedido.items]
  );

  function editar(
    cambio: (items: ItemPedido[]) => ItemPedido[],
    accion: () => Promise<{ success: boolean; error?: string }>
  ) {
    setError(null);
    setConfirmando(false);
    setPedido((p) => ({ ...p, items: cambio(p.items) }));
    startTransition(async () => {
      const res = await accion().catch(() => null);
      if (!res?.success) setError(res?.error ?? "No se pudo guardar el cambio. Intenta nuevamente.");
      await recargar();
    });
  }

  const acciones: Acciones = {
    ocupado,
    onCantidad: (barcode, n) =>
      editar(
        (items) => items.map((i) => (i.barcode === barcode ? { ...i, cantidad: n } : i)),
        () => cambiarCantidad(barcode, n)
      ),
    onProveedor: (barcode, id) =>
      editar(
        (items) => items.map((i) => (i.barcode === barcode ? { ...i, id_proveedor_fijado: id } : i)),
        () => fijarProveedor(barcode, id)
      ),
    onQuitar: (barcode) =>
      editar(
        (items) => items.filter((i) => i.barcode !== barcode),
        () => quitarDelPedido(barcode)
      ),
  };

  function vaciar() {
    if (!window.confirm("¿Quitar todos los productos del pedido?")) return;
    editar(() => [], vaciarPedido);
  }

  async function exportar(datos: PedidoExportable, fecha: Date, sufijo = "") {
    setExportando(true);
    try {
      await descargarPedidoExcel(datos, nombreArchivo(fecha, sufijo));
    } catch (err) {
      console.error(err);
      setError("No se pudo generar el Excel. Intenta nuevamente.");
    } finally {
      setExportando(false);
    }
  }

  function marcarComoPedido() {
    if (pedido.id === null) return;
    const id = pedido.id;
    const fecha = new Date();
    const foto = exportable(reparto, fecha);
    setError(null);
    startTransition(async () => {
      const res = await cerrarPedido(
        id,
        pedido.items.map((i) => ({
          barcode: i.barcode,
          cantidad: i.cantidad,
          id_proveedor_fijado: i.id_proveedor_fijado,
        })),
        reparto.grupos.flatMap((g) =>
          g.lineas.map((l) => ({
            barcode: l.barcode,
            nombre_producto: l.nombre,
            nombre_proveedor: l.proveedor,
            cantidad: l.cantidad,
            precio_unitario: l.precioUnitario,
          }))
        ),
        reparto.pendientes.map((p) => ({ barcode: p.barcode, cantidad: p.cantidad }))
      ).catch(() => null);
      setConfirmando(false);
      if (!res?.success) {
        setError(res?.error ?? "No se pudo marcar como pedido. Intenta nuevamente.");
      } else {
        setCerrado({ fecha, pedido: foto, pendientes: reparto.pendientes.length });
      }
      await recargar();
    });
  }

  const hayLineas = reparto.grupos.length > 0;
  const enVerificacion = verificando.length > 0;
  const bloqueoCierre = sinPrimeraRespuesta;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Pedido por proveedor</h2>
          <p className="text-sm text-slate-500">
            Cada producto va al proveedor más barato que tenga stock suficiente. Puedes cambiarlo a mano.
          </p>
        </div>
        <Link href="/" className="text-sm font-semibold text-emerald-700 hover:underline">
          ← Seguir agregando productos
        </Link>
      </div>

      {cerrado && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <p>
            <span className="font-semibold">Pedido guardado en el historial</span> ({formatFechaCompleta(cerrado.fecha.toISOString())}).
            {cerrado.pendientes > 0 &&
              ` ${cerrado.pendientes} producto${cerrado.pendientes !== 1 ? "s" : ""} sin stock quedaron en el pedido nuevo.`}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={exportando}
              onClick={() => exportar(cerrado.pedido, cerrado.fecha)}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Descargar Excel
            </button>
            <button
              type="button"
              onClick={() => setCerrado(null)}
              className="rounded-lg px-2 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      )}

      <PegarLista onAgregado={() => void recargar()} />

      {pedido.items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-slate-500">
          <p className="text-base font-medium">El pedido está vacío</p>
          <p className="max-w-sm text-sm">
            Busca un producto y presiona «+ Agregar», o pega una lista desde Excel con el botón de arriba.
          </p>
          <Link href="/" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
            Buscar productos
          </Link>
        </div>
      ) : (
        <>
          <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
              <span className="text-2xl font-extrabold text-slate-900">{formatPrecio(reparto.totalConDespacho)}</span>
              {reparto.despacho > 0 && (
                <span className="text-sm text-slate-500">incluye {formatPrecio(reparto.despacho)} de despacho</span>
              )}
              <span className="text-sm text-slate-500">
                {pedido.items.length} producto{pedido.items.length !== 1 ? "s" : ""} · {reparto.grupos.length} proveedor
                {reparto.grupos.length !== 1 ? "es" : ""}
              </span>
              {reparto.ahorro > 0 && (
                <span className="text-sm font-semibold text-emerald-700">
                  Ahorras {formatPrecio(reparto.ahorro)} vs. el más caro
                </span>
              )}
              {enVerificacion && (
                <span className="text-xs text-slate-400 animate-pulse">Verificando stock en vivo…</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRonda((r) => r + 1)}
                disabled={enVerificacion}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                Revisar stock
              </button>
              <button
                type="button"
                onClick={() => exportar(exportable(reparto, new Date()), new Date(), "_borrador")}
                disabled={!hayLineas || exportando}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
              >
                {exportando ? "Generando…" : "Exportar Excel"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmando(true)}
                disabled={!hayLineas || ocupado || bloqueoCierre}
                title={bloqueoCierre ? "Espera a que termine la verificación de stock" : undefined}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Marcar como pedido
              </button>
            </div>
          </div>

          {confirmando && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 px-4 py-4 text-sm text-emerald-900">
              <p className="font-semibold">¿Ya hiciste el pedido en los portales?</p>
              <p className="mt-1">
                Se guardará en el historial con estos precios: {reparto.grupos.map((g) => `${g.proveedor} ${formatPrecio(g.total)}`).join(" · ")}.
                {reparto.pendientes.length > 0 &&
                  ` Los ${reparto.pendientes.length} sin stock pasan al pedido nuevo.`}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={marcarComoPedido}
                  disabled={ocupado}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {ocupado ? "Guardando…" : "Sí, marcar como pedido"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmando(false)}
                  className="rounded-lg px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {reparto.grupos.map((grupo) => (
            <TarjetaProveedor
              key={grupo.proveedor}
              grupo={grupo}
              variosProveedores={reparto.grupos.length > 1}
              conCondiciones={conCondiciones.has(grupo.idProveedor)}
              fijados={fijados}
              verificando={verificando.includes(grupo.proveedor)}
              acciones={acciones}
            />
          ))}

          {reparto.pendientes.length > 0 && <TarjetaPendientes pendientes={reparto.pendientes} acciones={acciones} />}

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <p>
              Stock en vivo de Provefarma y Gava; Mediven no informa stock y Global Pharma se actualiza con el ETL.
              Verifica en el portal antes de confirmar.
            </p>
            <button type="button" onClick={vaciar} disabled={ocupado} className="font-semibold text-red-600 hover:underline disabled:opacity-50">
              Vaciar pedido
            </button>
          </div>
        </>
      )}
    </div>
  );
}
