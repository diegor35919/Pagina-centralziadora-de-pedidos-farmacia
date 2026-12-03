"use server";

import { CANTIDAD_MAXIMA, MAX_ITEMS_PEDIDO } from "@/lib/pedido";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type {
  ActionResponse,
  ItemPedido,
  LineaPedidoCerrado,
  OfertaPedido,
  PedidoBorrador,
  PedidoCerrado,
} from "@/types";

type Supabase = Extract<Awaited<ReturnType<typeof obtenerUsuarioAutorizado>>, { ok: true }>["supabase"];

const ERROR_GENERICO = "No se pudo guardar el cambio. Intenta nuevamente.";
const PEDIDO_CERRADO = "Este pedido ya fue marcado como pedido por otro usuario. Recarga la página.";
const PEDIDO_MODIFICADO =
  "Otro usuario cambió el pedido mientras lo revisabas. Se recargó con los cambios: revísalo y vuelve a marcarlo.";
const HISTORIAL_MAXIMO = 30;

function barcodeValido(barcode: unknown): barcode is string {
  return typeof barcode === "string" && /^[\w-]{1,50}$/.test(barcode);
}

function cantidadValida(cantidad: unknown): cantidad is number {
  return Number.isInteger(cantidad) && (cantidad as number) >= 1 && (cantidad as number) <= CANTIDAD_MAXIMA;
}

async function idBorrador(supabase: Supabase): Promise<number | null> {
  const { data, error } = await supabase
    .from("pedidos")
    .select("id")
    .eq("estado", "borrador")
    .maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

interface FilaItem {
  barcode: string;
  cantidad: number;
  id_proveedor_fijado: number | null;
  precio_al_agregar: number | string | null;
  productos: { nombre_comercial: string } | null;
}

interface FilaOferta {
  barcode: string;
  id_proveedor: number;
  precio_final: number | string;
  stock: number;
  fecha_actualizacion: string;
  proveedores: { nombre: string; url_portal: string | null } | null;
}

export async function obtenerPedidoBorrador(): Promise<ActionResponse<PedidoBorrador>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;

    const id = await idBorrador(supabase);
    if (id === null) return { success: true, data: { id: null, items: [] } };

    const { data: filas, error } = await supabase
      .from("pedido_items")
      .select("barcode, cantidad, id_proveedor_fijado, precio_al_agregar, productos (nombre_comercial)")
      .eq("pedido_id", id)
      .order("agregado_en");
    if (error) throw error;
    const items = (filas ?? []) as unknown as FilaItem[];
    if (items.length === 0) return { success: true, data: { id, items: [] } };

    const { data: ofertas, error: errorOfertas } = await supabase
      .from("producto_proveedor")
      .select("barcode, id_proveedor, precio_final, stock, fecha_actualizacion, proveedores!inner (nombre, url_portal)")
      .in(
        "barcode",
        items.map((i) => i.barcode)
      );
    if (errorOfertas) throw errorOfertas;

    const porBarcode = new Map<string, OfertaPedido[]>();
    for (const o of (ofertas ?? []) as unknown as FilaOferta[]) {
      if (!o.proveedores) continue;
      const lista = porBarcode.get(o.barcode) ?? [];
      lista.push({
        id_proveedor: o.id_proveedor,
        nombre_proveedor: o.proveedores.nombre,
        url_portal: o.proveedores.url_portal,
        precio_final: Number(o.precio_final),
        stock: o.stock,
        fecha_actualizacion: o.fecha_actualizacion,
      });
      porBarcode.set(o.barcode, lista);
    }

    const data: ItemPedido[] = items.map((i) => ({
      barcode: i.barcode,
      nombre_comercial: i.productos?.nombre_comercial ?? i.barcode,
      cantidad: i.cantidad,
      id_proveedor_fijado: i.id_proveedor_fijado,
      precio_al_agregar: i.precio_al_agregar === null ? null : Number(i.precio_al_agregar),
      ofertas: porBarcode.get(i.barcode) ?? [],
    }));
    return { success: true, data: { id, items: data } };
  } catch (err) {
    console.error("[Pedido] Error leyendo el borrador:", err);
    return { success: false, error: "No se pudo cargar el pedido." };
  }
}

export async function contarPedido(): Promise<ActionResponse<number>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const id = await idBorrador(auth.supabase);
    if (id === null) return { success: true, data: 0 };
    const { count, error } = await auth.supabase
      .from("pedido_items")
      .select("*", { count: "exact", head: true })
      .eq("pedido_id", id);
    if (error) throw error;
    return { success: true, data: count ?? 0 };
  } catch (err) {
    console.error("[Pedido] Error contando el borrador:", err);
    return { success: false, error: "No se pudo leer el pedido." };
  }
}

export async function agregarAlPedido(
  barcode: string,
  cantidad: number,
  precio: number | null,
  idProveedor: number | null = null
): Promise<ActionResponse<number>> {
  if (idProveedor !== null && !(Number.isInteger(idProveedor) && idProveedor > 0)) {
    return { success: false, error: "Proveedor no válido." };
  }
  if (!barcodeValido(barcode) || !cantidadValida(cantidad)) {
    return { success: false, error: `La cantidad debe ser un número entre 1 y ${CANTIDAD_MAXIMA}.` };
  }
  const precioValido = typeof precio === "number" && Number.isFinite(precio) && precio >= 0 ? precio : null;
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;

    const id = await idBorrador(supabase);
    if (id !== null) {
      const [{ count }, { data: existente }] = await Promise.all([
        supabase.from("pedido_items").select("*", { count: "exact", head: true }).eq("pedido_id", id),
        supabase.from("pedido_items").select("barcode").eq("pedido_id", id).eq("barcode", barcode).maybeSingle(),
      ]);
      if (!existente && (count ?? 0) >= MAX_ITEMS_PEDIDO) {
        return {
          success: false,
          error: `El pedido ya tiene ${MAX_ITEMS_PEDIDO} productos. Márcalo como pedido antes de agregar más.`,
        };
      }
    }

    const { data, error } = await supabase.rpc("agregar_al_pedido", {
      p_barcode: barcode,
      p_cantidad: cantidad,
      p_precio: precioValido,
    });
    if (error) throw error;
    if (idProveedor !== null) {
      const borrador = await idBorrador(supabase);
      if (borrador !== null) {
        const { error: errorFijar } = await supabase
          .from("pedido_items")
          .update({ id_proveedor_fijado: idProveedor, actualizado_en: new Date().toISOString() })
          .eq("pedido_id", borrador)
          .eq("barcode", barcode);
        if (errorFijar) throw errorFijar;
      }
    }
    return { success: true, data: Number(data) };
  } catch (err) {
    console.error("[Pedido] Error agregando producto:", err);
    return { success: false, error: "No se pudo agregar al pedido. Intenta nuevamente." };
  }
}

async function editarItem(
  barcode: string,
  cambios: { cantidad?: number; id_proveedor_fijado?: number | null } | null
): Promise<ActionResponse<null>> {
  if (!barcodeValido(barcode)) return { success: false, error: ERROR_GENERICO };
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;
    const id = await idBorrador(supabase);
    if (id === null) return { success: false, error: PEDIDO_CERRADO };

    const consulta = cambios
      ? supabase
          .from("pedido_items")
          .update({ ...cambios, actualizado_en: new Date().toISOString() })
      : supabase.from("pedido_items").delete();
    const { error } = await consulta.eq("pedido_id", id).eq("barcode", barcode);
    if (error) throw error;
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error editando producto:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function cambiarCantidad(barcode: string, cantidad: number): Promise<ActionResponse<null>> {
  if (!cantidadValida(cantidad)) {
    return { success: false, error: `La cantidad debe ser un número entre 1 y ${CANTIDAD_MAXIMA}.` };
  }
  return editarItem(barcode, { cantidad });
}

export async function fijarProveedor(
  barcode: string,
  idProveedor: number | null
): Promise<ActionResponse<null>> {
  if (idProveedor !== null && !(Number.isInteger(idProveedor) && idProveedor > 0)) {
    return { success: false, error: ERROR_GENERICO };
  }
  return editarItem(barcode, { id_proveedor_fijado: idProveedor });
}

export async function quitarDelPedido(barcode: string): Promise<ActionResponse<null>> {
  return editarItem(barcode, null);
}

export async function vaciarPedido(): Promise<ActionResponse<null>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const id = await idBorrador(auth.supabase);
    if (id === null) return { success: true, data: null };
    const { error } = await auth.supabase.from("pedido_items").delete().eq("pedido_id", id);
    if (error) throw error;
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error vaciando el pedido:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

function lineaValida(l: unknown): l is LineaPedidoCerrado {
  if (!l || typeof l !== "object") return false;
  const x = l as Record<string, unknown>;
  return (
    barcodeValido(x.barcode) &&
    typeof x.nombre_producto === "string" &&
    x.nombre_producto.length > 0 &&
    x.nombre_producto.length <= 255 &&
    typeof x.nombre_proveedor === "string" &&
    x.nombre_proveedor.length > 0 &&
    x.nombre_proveedor.length <= 100 &&
    cantidadValida(x.cantidad) &&
    typeof x.precio_unitario === "number" &&
    Number.isFinite(x.precio_unitario) &&
    x.precio_unitario >= 0
  );
}

export async function cerrarPedido(
  pedidoId: number,
  vistos: { barcode: string; cantidad: number; id_proveedor_fijado: number | null }[],
  lineas: LineaPedidoCerrado[],
  pendientes: { barcode: string; cantidad: number }[]
): Promise<ActionResponse<null>> {
  if (
    !Number.isInteger(pedidoId) ||
    !Array.isArray(lineas) ||
    lineas.length === 0 ||
    lineas.length > MAX_ITEMS_PEDIDO * 4 ||
    !lineas.every(lineaValida) ||
    !Array.isArray(vistos) ||
    !vistos.every(
      (v) =>
        barcodeValido(v?.barcode) &&
        cantidadValida(v?.cantidad) &&
        (v.id_proveedor_fijado === null || Number.isInteger(v.id_proveedor_fijado))
    ) ||
    !Array.isArray(pendientes) ||
    !pendientes.every((p) => barcodeValido(p?.barcode) && cantidadValida(p?.cantidad))
  ) {
    return { success: false, error: "El pedido no tiene productos con proveedor asignado." };
  }
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("cerrar_pedido", {
      p_pedido_id: pedidoId,
      p_vistos: vistos.map((v) => ({
        barcode: v.barcode,
        cantidad: v.cantidad,
        id_proveedor_fijado: v.id_proveedor_fijado,
      })),
      p_lineas: lineas.map((l) => ({
        barcode: l.barcode,
        nombre_producto: l.nombre_producto,
        nombre_proveedor: l.nombre_proveedor,
        cantidad: l.cantidad,
        precio_unitario: l.precio_unitario,
      })),
      p_pendientes: pendientes.map((p) => ({ barcode: p.barcode, cantidad: p.cantidad })),
    });
    if (error) {
      if (error.message?.includes("pedido_ya_cerrado")) return { success: false, error: PEDIDO_CERRADO };
      if (error.message?.includes("pedido_modificado")) return { success: false, error: PEDIDO_MODIFICADO };
      throw error;
    }
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error cerrando el pedido:", err);
    return { success: false, error: "No se pudo marcar como pedido. Intenta nuevamente." };
  }
}

interface FilaPedidoCerrado {
  id: number;
  cerrado_en: string;
  pedido_lineas: {
    barcode: string;
    nombre_producto: string;
    nombre_proveedor: string;
    cantidad: number;
    precio_unitario: number | string;
  }[];
}

export async function listarPedidos(): Promise<ActionResponse<PedidoCerrado[]>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { data, error } = await auth.supabase
      .from("pedidos")
      .select("id, cerrado_en, pedido_lineas (barcode, nombre_producto, nombre_proveedor, cantidad, precio_unitario)")
      .eq("estado", "pedido")
      .order("cerrado_en", { ascending: false })
      .limit(HISTORIAL_MAXIMO);
    if (error) throw error;
    return {
      success: true,
      data: ((data ?? []) as unknown as FilaPedidoCerrado[]).map((p) => ({
        id: p.id,
        cerrado_en: p.cerrado_en,
        lineas: p.pedido_lineas.map((l) => ({ ...l, precio_unitario: Number(l.precio_unitario) })),
      })),
    };
  } catch (err) {
    console.error("[Pedido] Error leyendo el historial:", err);
    return { success: false, error: "No se pudo cargar el historial de pedidos." };
  }
}
