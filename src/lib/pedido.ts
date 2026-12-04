import { HORAS_DESACTUALIZADO, horasDesde, stockConocido } from "./formato";
import { aplicarEnVivo, type ConEnVivo } from "./ofertas";
import type { CondicionProveedor, ItemPedido, OfertaPedido, ResultadoStockEnVivo } from "../types";

export const CANTIDAD_MAXIMA = 9999;
export const MAX_ITEMS_PEDIDO = 150;

type Oferta = ConEnVivo<OfertaPedido>;

export interface LineaReparto {
  barcode: string;
  nombre: string;
  proveedor: string;
  idProveedor: number;
  cantidad: number;
  cantidadPedida: number;
  precioUnitario: number;
  subtotal: number;
  stock: number;
  stockConocido: boolean;
  enVivo: boolean;
  fechaDato: string;
  datoAntiguo: boolean;
  dividido: boolean;
  fijado: boolean;
  fijadoSinStock: boolean;
  fijadoNoDisponible: boolean;
  variacionPrecio: number | null;
  consolidado: boolean;
  ofertas: Oferta[];
}

export interface PendienteReparto {
  barcode: string;
  nombre: string;
  cantidad: number;
  cantidadPedida: number;
  motivo: "sin_stock" | "faltante";
  ofertas: Oferta[];
  idProveedorFijado: number | null;
}

export interface GrupoProveedor {
  proveedor: string;
  idProveedor: number;
  urlPortal: string | null;
  lineas: LineaReparto[];
  total: number;
  unidades: number;
  despacho: number;
  faltaParaDespachoGratis: number | null;
  faltaParaMinimo: number | null;
}

export interface Reparto {
  grupos: GrupoProveedor[];
  pendientes: PendienteReparto[];
  total: number;
  despacho: number;
  totalConDespacho: number;
  ahorro: number;
}

interface Asignacion {
  item: ItemPedido;
  ofertas: Oferta[];
  partes: { oferta: Oferta; cantidad: number }[];
  faltante: number;
  fijado: boolean;
  fijadoNoDisponible: boolean;
  consolidado: boolean;
}

export function costoDespacho(total: number, condicion: CondicionProveedor | undefined): number {
  if (!condicion || total <= 0) return 0;
  if (condicion.despacho_gratis_desde !== null && total >= condicion.despacho_gratis_desde) return 0;
  return condicion.costo_despacho;
}

function totalesPorProveedor(asignaciones: Asignacion[]): Map<number, number> {
  const totales = new Map<number, number>();
  for (const a of asignaciones) {
    for (const { oferta, cantidad } of a.partes) {
      totales.set(oferta.id_proveedor, (totales.get(oferta.id_proveedor) ?? 0) + oferta.precio_final * cantidad);
    }
  }
  return totales;
}

function costoConDespacho(asignaciones: Asignacion[], condiciones: Map<number, CondicionProveedor>): number {
  let costo = 0;
  for (const [proveedor, total] of totalesPorProveedor(asignaciones)) {
    costo += total + costoDespacho(total, condiciones.get(proveedor));
  }
  return costo;
}

function consolidar(asignaciones: Asignacion[], condiciones: Map<number, CondicionProveedor>): Asignacion[] {
  let actuales = asignaciones;
  for (let vuelta = 0; vuelta < 10; vuelta++) {
    const totales = totalesPorProveedor(actuales);
    const costoActual = costoConDespacho(actuales, condiciones);
    let mejor: { propuesta: Asignacion[]; costo: number; obligatorio: boolean } | null = null;

    for (const [proveedor, total] of totales) {
      const enProveedor = actuales.filter((a) => a.partes.some((p) => p.oferta.id_proveedor === proveedor));
      if (enProveedor.some((a) => a.fijado || a.partes.length !== 1)) continue;
      const destinos = new Set([...totales.keys()].filter((p) => p !== proveedor));
      if (destinos.size === 0) continue;

      let posible = true;
      const propuesta = actuales.map((a) => {
        if (!enProveedor.includes(a)) return a;
        const cantidad = a.partes[0].cantidad;
        const destino = a.ofertas
          .filter((o) => destinos.has(o.id_proveedor) && alcanza(o, cantidad) && tieneStock(o))
          .sort((x, y) => x.precio_final - y.precio_final)[0];
        if (!destino) {
          posible = false;
          return a;
        }
        return { ...a, partes: [{ oferta: destino, cantidad }], consolidado: true };
      });
      if (!posible) continue;

      const condicion = condiciones.get(proveedor);
      const obligatorio = condicion !== undefined && total < condicion.pedido_minimo;
      const costo = costoConDespacho(propuesta, condiciones);
      if (!obligatorio && costo >= costoActual - 1) continue;
      if (
        !mejor ||
        (obligatorio && !mejor.obligatorio) ||
        (obligatorio === mejor.obligatorio && costo < mejor.costo)
      ) {
        mejor = { propuesta, costo, obligatorio };
      }
    }

    if (!mejor) break;
    actuales = mejor.propuesta;
  }
  return actuales;
}

function alcanza(oferta: Oferta, cantidad: number): boolean {
  return !stockConocido(oferta) || oferta.stock >= cantidad;
}

function tieneStock(oferta: Oferta): boolean {
  return !stockConocido(oferta) || oferta.stock > 0;
}

function candidatos(ofertas: Oferta[], usados: Map<string, number>): Oferta[] {
  return ofertas
    .filter(tieneStock)
    .sort(
      (a, b) =>
        a.precio_final - b.precio_final ||
        (usados.get(b.nombre_proveedor) ?? 0) - (usados.get(a.nombre_proveedor) ?? 0) ||
        Number(b.enVivo) - Number(a.enVivo) ||
        a.nombre_proveedor.localeCompare(b.nombre_proveedor, "es")
    );
}

function asignar(item: ItemPedido, ofertas: Oferta[], usados: Map<string, number>): Asignacion {
  const base = { item, ofertas, fijado: false, fijadoNoDisponible: false, consolidado: false };

  if (item.id_proveedor_fijado !== null) {
    const fijada = ofertas.find((o) => o.id_proveedor === item.id_proveedor_fijado);
    if (fijada) {
      return { ...base, fijado: true, partes: [{ oferta: fijada, cantidad: item.cantidad }], faltante: 0 };
    }
    base.fijadoNoDisponible = true;
  }

  const lista = candidatos(ofertas, usados);
  const entero = lista.find((o) => alcanza(o, item.cantidad));
  if (entero) {
    return { ...base, partes: [{ oferta: entero, cantidad: item.cantidad }], faltante: 0 };
  }

  const partes: Asignacion["partes"] = [];
  let resto = item.cantidad;
  for (const oferta of lista) {
    if (resto <= 0) break;
    const cantidad = Math.min(oferta.stock, resto);
    partes.push({ oferta, cantidad });
    resto -= cantidad;
  }
  return { ...base, partes, faltante: resto };
}

function asignarTodo(
  items: ItemPedido[],
  ofertasPorItem: Oferta[][],
  usados: Map<string, number>
): Asignacion[] {
  return items.map((item, i) => asignar(item, ofertasPorItem[i], usados));
}

export function repartirPedido(
  items: ItemPedido[],
  enVivo?: Record<string, ResultadoStockEnVivo>,
  condiciones: CondicionProveedor[] = []
): Reparto {
  const porProveedor = new Map(condiciones.map((c) => [c.id_proveedor, c]));
  const ofertasPorItem = items.map((item) => aplicarEnVivo(item.barcode, item.ofertas, enVivo));

  const usados = new Map<string, number>();
  for (const a of asignarTodo(items, ofertasPorItem, new Map())) {
    for (const { oferta } of a.partes) {
      usados.set(oferta.nombre_proveedor, (usados.get(oferta.nombre_proveedor) ?? 0) + 1);
    }
  }
  const asignaciones = consolidar(asignarTodo(items, ofertasPorItem, usados), porProveedor);

  const grupos = new Map<string, GrupoProveedor>();
  const pendientes: PendienteReparto[] = [];
  let ahorro = 0;

  for (const a of asignaciones) {
    const { item } = a;
    const conStock = a.ofertas.filter(tieneStock);
    const masCaro = conStock.length ? Math.max(...conStock.map((o) => o.precio_final)) : 0;

    for (const { oferta, cantidad } of a.partes) {
      const subtotal = oferta.precio_final * cantidad;
      ahorro += Math.max(masCaro - oferta.precio_final, 0) * cantidad;
      const variacion =
        item.precio_al_agregar !== null ? oferta.precio_final - item.precio_al_agregar : null;
      const linea: LineaReparto = {
        barcode: item.barcode,
        nombre: item.nombre_comercial,
        proveedor: oferta.nombre_proveedor,
        idProveedor: oferta.id_proveedor,
        cantidad,
        cantidadPedida: item.cantidad,
        precioUnitario: oferta.precio_final,
        subtotal,
        stock: oferta.stock,
        stockConocido: stockConocido(oferta),
        enVivo: oferta.enVivo,
        fechaDato: oferta.fecha_actualizacion,
        datoAntiguo: !oferta.enVivo && horasDesde(oferta.fecha_actualizacion) > HORAS_DESACTUALIZADO,
        dividido: a.partes.length > 1,
        fijado: a.fijado,
        fijadoSinStock: a.fijado && !alcanza(oferta, cantidad),
        fijadoNoDisponible: a.fijadoNoDisponible,
        variacionPrecio: variacion !== null && Math.abs(variacion) >= 1 ? variacion : null,
        consolidado: a.consolidado,
        ofertas: a.ofertas,
      };
      const grupo = grupos.get(oferta.nombre_proveedor) ?? {
        proveedor: oferta.nombre_proveedor,
        idProveedor: oferta.id_proveedor,
        urlPortal: oferta.url_portal,
        lineas: [],
        total: 0,
        unidades: 0,
        despacho: 0,
        faltaParaDespachoGratis: null,
        faltaParaMinimo: null,
      };
      grupo.lineas.push(linea);
      grupo.total += subtotal;
      grupo.unidades += cantidad;
      grupos.set(oferta.nombre_proveedor, grupo);
    }

    if (a.faltante > 0) {
      pendientes.push({
        barcode: item.barcode,
        nombre: item.nombre_comercial,
        cantidad: a.faltante,
        cantidadPedida: item.cantidad,
        motivo: a.partes.length ? "faltante" : "sin_stock",
        ofertas: a.ofertas,
        idProveedorFijado: item.id_proveedor_fijado,
      });
    }
  }

  const ordenados = [...grupos.values()]
    .map((g) => {
      const condicion = porProveedor.get(g.idProveedor);
      const despacho = costoDespacho(g.total, condicion);
      return {
        ...g,
        lineas: g.lineas.sort((x, y) => x.nombre.localeCompare(y.nombre, "es")),
        despacho,
        faltaParaDespachoGratis:
          despacho > 0 && condicion?.despacho_gratis_desde != null ? condicion.despacho_gratis_desde - g.total : null,
        faltaParaMinimo:
          condicion && condicion.pedido_minimo > 0 && g.total < condicion.pedido_minimo
            ? condicion.pedido_minimo - g.total
            : null,
      };
    })
    .sort((x, y) => y.total - x.total);

  const total = ordenados.reduce((s, g) => s + g.total, 0);
  const despacho = ordenados.reduce((s, g) => s + g.despacho, 0);
  return {
    grupos: ordenados,
    pendientes: pendientes.sort((x, y) => x.nombre.localeCompare(y.nombre, "es")),
    total,
    despacho,
    totalConDespacho: total + despacho,
    ahorro,
  };
}
