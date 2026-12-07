"use server";

import { encontrarProductos, esEan } from "@/lib/busqueda";
import { stockConocido } from "@/lib/formato";
import { MAX_LINEAS_LISTA } from "@/lib/lista";
import { CANTIDAD_MAXIMA, MAX_ITEMS_PEDIDO } from "@/lib/pedido";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type {
  ActionResponse,
  ItemPedido,
  LineaPedidoCerrado,
  OfertaPedido,
  PedidoBorrador,
  PedidoCerrado,
  ProductoResuelto,
  ResolucionLinea,
  ResultadoAgregarVarios,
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
  id: number;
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

    const { data: borrador, error: errorBorrador } = await supabase
      .from("pedidos")
      .select("id, nombre")
      .eq("estado", "borrador")
      .maybeSingle();
    if (errorBorrador) throw errorBorrador;
    if (!borrador) return { success: true, data: { id: null, nombre: null, items: [] } };
    const id: number = borrador.id;
    const nombre: string | null = borrador.nombre ?? null;

    const { data: filas, error } = await supabase
      .from("pedido_items")
      .select("id, barcode, cantidad, id_proveedor_fijado, precio_al_agregar, productos (nombre_comercial)")
      .eq("pedido_id", id)
      .order("agregado_en")
      .order("id");
    if (error) throw error;
    const items = (filas ?? []) as unknown as FilaItem[];
    if (items.length === 0) return { success: true, data: { id, nombre, items: [] } };

    const { data: ofertas, error: errorOfertas } = await supabase
      .from("producto_proveedor")
      .select("barcode, id_proveedor, precio_final, stock, fecha_actualizacion, proveedores!inner (nombre, url_portal)")
      .in(
        "barcode",
        [...new Set(items.map((i) => i.barcode))]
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
      id: i.id,
      barcode: i.barcode,
      nombre_comercial: i.productos?.nombre_comercial ?? i.barcode,
      cantidad: i.cantidad,
      id_proveedor_fijado: i.id_proveedor_fijado,
      precio_al_agregar: i.precio_al_agregar === null ? null : Number(i.precio_al_agregar),
      ofertas: porBarcode.get(i.barcode) ?? [],
    }));
    return { success: true, data: { id, nombre, items: data } };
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
      const existenteQuery = supabase
        .from("pedido_items")
        .select("id")
        .eq("pedido_id", id)
        .eq("barcode", barcode);
      const [{ count }, { data: existente }] = await Promise.all([
        supabase.from("pedido_items").select("*", { count: "exact", head: true }).eq("pedido_id", id),
        (idProveedor === null
          ? existenteQuery.is("id_proveedor_fijado", null)
          : existenteQuery.eq("id_proveedor_fijado", idProveedor)
        ).maybeSingle(),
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
      p_proveedor: idProveedor,
    });
    if (error) throw error;
    return { success: true, data: Number(data) };
  } catch (err) {
    console.error("[Pedido] Error agregando producto:", err);
    return { success: false, error: "No se pudo agregar al pedido. Intenta nuevamente." };
  }
}

function itemValido(itemId: unknown): itemId is number {
  return Number.isInteger(itemId) && (itemId as number) > 0;
}

async function editarItem(
  itemId: number,
  cambios: { cantidad: number } | null
): Promise<ActionResponse<null>> {
  if (!itemValido(itemId)) return { success: false, error: ERROR_GENERICO };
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
    const { error } = await consulta.eq("pedido_id", id).eq("id", itemId);
    if (error) throw error;
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error editando producto:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function cambiarCantidad(itemId: number, cantidad: number): Promise<ActionResponse<null>> {
  if (!cantidadValida(cantidad)) {
    return { success: false, error: `La cantidad debe ser un número entre 1 y ${CANTIDAD_MAXIMA}.` };
  }
  return editarItem(itemId, { cantidad });
}

export async function fijarProveedor(
  itemId: number,
  idProveedor: number | null
): Promise<ActionResponse<null>> {
  if (!itemValido(itemId) || (idProveedor !== null && !(Number.isInteger(idProveedor) && idProveedor > 0))) {
    return { success: false, error: ERROR_GENERICO };
  }
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("cambiar_proveedor_item", {
      p_item: itemId,
      p_proveedor: idProveedor,
    });
    if (error) {
      if (error.message?.includes("item_no_encontrado")) return { success: false, error: PEDIDO_CERRADO };
      throw error;
    }
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error cambiando proveedor:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function quitarDelPedido(itemId: number): Promise<ActionResponse<null>> {
  return editarItem(itemId, null);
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
  vistos: { id: number; cantidad: number; id_proveedor_fijado: number | null }[],
  lineas: LineaPedidoCerrado[],
  pendientes: { id: number; cantidad: number }[]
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
        itemValido(v?.id) &&
        cantidadValida(v?.cantidad) &&
        (v.id_proveedor_fijado === null || Number.isInteger(v.id_proveedor_fijado))
    ) ||
    !Array.isArray(pendientes) ||
    !pendientes.every((p) => itemValido(p?.id) && cantidadValida(p?.cantidad))
  ) {
    return { success: false, error: "El pedido no tiene productos con proveedor asignado." };
  }
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("cerrar_pedido", {
      p_pedido_id: pedidoId,
      p_vistos: vistos.map((v) => ({
        id: v.id,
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
      p_pendientes: pendientes.map((p) => ({ id: p.id, cantidad: p.cantidad })),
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
  nombre?: string | null;
  estado: string;
  cerrado_en: string;
  cerrado_por: string | null;
  anulado_en?: string | null;
  anulado_por?: string | null;
  pedido_lineas: {
    barcode: string;
    nombre_producto: string;
    nombre_proveedor: string;
    cantidad: number;
    precio_unitario: number | string;
  }[];
}

async function nombresUsuarios(supabase: Supabase): Promise<Map<string, string>> {
  const { data, error } = await supabase.rpc("nombres_usuarios_farmacia");
  if (error) {
    console.warn("[Pedido] nombres_usuarios_farmacia no disponible:", error.message);
    return new Map();
  }
  return new Map(((data ?? []) as { user_id: string; nombre: string }[]).map((u) => [u.user_id, u.nombre]));
}

async function cambiarEstadoPedido(
  pedidoId: number,
  desde: "pedido" | "anulado",
  hacia: "pedido" | "anulado"
): Promise<ActionResponse<null>> {
  if (!Number.isInteger(pedidoId) || pedidoId <= 0) return { success: false, error: ERROR_GENERICO };
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;
    const usuario = (await supabase.auth.getUser()).data.user?.id ?? null;
    const { data, error } = await supabase
      .from("pedidos")
      .update(
        hacia === "anulado"
          ? { estado: "anulado", anulado_en: new Date().toISOString(), anulado_por: usuario }
          : { estado: "pedido", anulado_en: null, anulado_por: null }
      )
      .eq("id", pedidoId)
      .eq("estado", desde)
      .select("id");
    if (error) throw error;
    if (!data?.length) {
      return {
        success: false,
        error: hacia === "anulado" ? "Ese pedido ya estaba anulado. Recarga la página." : "Ese pedido ya estaba activo. Recarga la página.",
      };
    }
    return { success: true, data: null };
  } catch (err) {
    console.error("[Pedido] Error cambiando el estado:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function anularPedido(pedidoId: number): Promise<ActionResponse<null>> {
  return cambiarEstadoPedido(pedidoId, "pedido", "anulado");
}

export async function restaurarPedido(pedidoId: number): Promise<ActionResponse<null>> {
  return cambiarEstadoPedido(pedidoId, "anulado", "pedido");
}

const NOMBRE_MAXIMO = 80;

export async function renombrarPedido(pedidoId: number, nombre: string): Promise<ActionResponse<string | null>> {
  if (!Number.isInteger(pedidoId) || pedidoId <= 0 || typeof nombre !== "string") {
    return { success: false, error: ERROR_GENERICO };
  }
  const limpio = nombre.replace(/\s+/g, " ").trim();
  if (limpio.length > NOMBRE_MAXIMO) {
    return { success: false, error: `El nombre puede tener hasta ${NOMBRE_MAXIMO} caracteres.` };
  }
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const valor = limpio || null;
    const { data, error } = await auth.supabase
      .from("pedidos")
      .update({ nombre: valor })
      .eq("id", pedidoId)
      .select("id");
    if (error) throw error;
    if (!data?.length) return { success: false, error: "Ese pedido ya no existe. Recarga la página." };
    return { success: true, data: valor };
  } catch (err) {
    console.error("[Pedido] Error renombrando el pedido:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function listarPedidos(): Promise<ActionResponse<PedidoCerrado[]>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { data, error } = await auth.supabase
      .from("pedidos")
      .select("*, pedido_lineas (barcode, nombre_producto, nombre_proveedor, cantidad, precio_unitario)")
      .in("estado", ["pedido", "anulado"])
      .order("cerrado_en", { ascending: false })
      .limit(HISTORIAL_MAXIMO);
    if (error) throw error;
    const nombres = await nombresUsuarios(auth.supabase);
    const nombre = (id: string | null | undefined) => (id ? (nombres.get(id) ?? null) : null);
    return {
      success: true,
      data: ((data ?? []) as unknown as FilaPedidoCerrado[]).map((p) => ({
        id: p.id,
        nombre: p.nombre ?? null,
        estado: p.estado === "anulado" ? "anulado" : "pedido",
        cerrado_en: p.cerrado_en,
        cerrado_por: nombre(p.cerrado_por),
        anulado_en: p.anulado_en ?? null,
        anulado_por: nombre(p.anulado_por),
        lineas: p.pedido_lineas.map((l) => ({ ...l, precio_unitario: Number(l.precio_unitario) })),
      })),
    };
  } catch (err) {
    console.error("[Pedido] Error leyendo el historial:", err);
    return { success: false, error: "No se pudo cargar el historial de pedidos." };
  }
}

const OPCIONES_AMBIGUAS = 5;
const EN_PARALELO = 5;

async function enParalelo<T, R>(lista: T[], tarea: (x: T) => Promise<R>): Promise<R[]> {
  const resultados: R[] = new Array(lista.length);
  let siguiente = 0;
  const trabajador = async () => {
    while (siguiente < lista.length) {
      const i = siguiente++;
      resultados[i] = await tarea(lista[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(EN_PARALELO, lista.length) }, trabajador));
  return resultados;
}

async function mejoresPrecios(
  supabase: Supabase,
  barcodes: string[]
): Promise<Map<string, { precio: number; proveedor: string }>> {
  const mejores = new Map<string, { precio: number; proveedor: string }>();
  if (barcodes.length === 0) return mejores;
  const { data, error } = await supabase
    .from("producto_proveedor")
    .select("barcode, precio_final, stock, proveedores!inner (nombre)")
    .in("barcode", barcodes);
  if (error) throw error;
  for (const fila of (data ?? []) as unknown as {
    barcode: string;
    precio_final: number | string;
    stock: number;
    proveedores: { nombre: string } | null;
  }[]) {
    const proveedor = fila.proveedores?.nombre;
    if (!proveedor) continue;
    if (fila.stock <= 0 && stockConocido({ nombre_proveedor: proveedor })) continue;
    const precio = Number(fila.precio_final);
    const actual = mejores.get(fila.barcode);
    if (!actual || precio < actual.precio) mejores.set(fila.barcode, { precio, proveedor });
  }
  return mejores;
}

function resuelto(
  p: { barcode: string; nombre_comercial: string },
  precios: Map<string, { precio: number; proveedor: string }>
): ProductoResuelto {
  const mejor = precios.get(p.barcode);
  return {
    barcode: p.barcode,
    nombre_comercial: p.nombre_comercial,
    mejor_precio: mejor?.precio ?? null,
    mejor_proveedor: mejor?.proveedor ?? null,
  };
}

export async function resolverLista(
  lineas: { ean: string | null; nombre: string | null }[]
): Promise<ActionResponse<ResolucionLinea[]>> {
  if (!Array.isArray(lineas) || lineas.length === 0 || lineas.length > MAX_LINEAS_LISTA) {
    return { success: false, error: `La lista debe tener entre 1 y ${MAX_LINEAS_LISTA} productos.` };
  }
  const limpias = lineas.map((l) => ({
    ean: typeof l?.ean === "string" && esEan(l.ean) ? l.ean : null,
    nombre: typeof l?.nombre === "string" ? l.nombre.trim().replace(/\s+/g, " ").slice(0, 100) : null,
  }));
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;

    const eans = [...new Set(limpias.flatMap((l) => (l.ean ? [l.ean] : [])))];
    const porEan = new Map<string, { barcode: string; nombre_comercial: string }>();
    if (eans.length > 0) {
      const { data, error } = await supabase
        .from("productos")
        .select("barcode, nombre_comercial")
        .in("barcode", eans);
      if (error) throw error;
      for (const p of data ?? []) porEan.set(p.barcode, p);
    }

    const porNombre = await enParalelo(limpias, async (l) =>
      !l.ean && l.nombre && l.nombre.length >= 2
        ? (await encontrarProductos(supabase, l.nombre, OPCIONES_AMBIGUAS + 1)).productos
        : null
    );

    const candidatos = new Set<string>(porEan.keys());
    for (const lista of porNombre) for (const p of lista ?? []) candidatos.add(p.barcode);
    const precios = await mejoresPrecios(supabase, [...candidatos]);

    const data: ResolucionLinea[] = limpias.map((l, i) => {
      if (l.ean) {
        const p = porEan.get(l.ean);
        return p ? { estado: "encontrado", producto: resuelto(p, precios) } : { estado: "no_encontrado" };
      }
      const encontrados = porNombre[i] ?? [];
      if (encontrados.length === 1) return { estado: "encontrado", producto: resuelto(encontrados[0], precios) };
      if (encontrados.length > 1) {
        return {
          estado: "ambiguo",
          opciones: encontrados.slice(0, OPCIONES_AMBIGUAS).map((p) => resuelto(p, precios)),
        };
      }
      return { estado: "no_encontrado" };
    });
    return { success: true, data };
  } catch (err) {
    console.error("[Pedido] Error revisando la lista:", err);
    return { success: false, error: "No se pudo revisar la lista. Intenta nuevamente." };
  }
}

interface EntradaPedido {
  barcode: string;
  cantidad: number;
  idProveedor?: number | null;
}

function claveEntrada(e: EntradaPedido): string {
  return `${e.barcode}|${e.idProveedor ?? 0}`;
}

async function agregarItems(supabase: Supabase, entrada: EntradaPedido[]): Promise<ResultadoAgregarVarios> {
  const sumadas = new Map<string, EntradaPedido>();
  for (const e of entrada) {
    const clave = claveEntrada(e);
    const previa = sumadas.get(clave);
    sumadas.set(clave, {
      barcode: e.barcode,
      idProveedor: e.idProveedor ?? null,
      cantidad: Math.min((previa?.cantidad ?? 0) + e.cantidad, CANTIDAD_MAXIMA),
    });
  }
  const items = [...sumadas.values()];
  const omitidos: ResultadoAgregarVarios["omitidos"] = [];
  const barcodes = [...new Set(items.map((i) => i.barcode))];

  const { data: existentes, error } = await supabase.from("productos").select("barcode").in("barcode", barcodes);
  if (error) throw error;
  const validos = new Set((existentes ?? []).map((p) => p.barcode));

  const id = await idBorrador(supabase);
  let enPedido = new Set<string>();
  if (id !== null) {
    const { data: actuales, error: errorActuales } = await supabase
      .from("pedido_items")
      .select("barcode, id_proveedor_fijado")
      .eq("pedido_id", id);
    if (errorActuales) throw errorActuales;
    enPedido = new Set(
      (actuales ?? []).map((a) => claveEntrada({ barcode: a.barcode, cantidad: 0, idProveedor: a.id_proveedor_fijado }))
    );
  }

  let cupo = MAX_ITEMS_PEDIDO - enPedido.size;
  const aAgregar: EntradaPedido[] = [];
  for (const item of items) {
    if (!validos.has(item.barcode)) {
      omitidos.push({ barcode: item.barcode, motivo: "no_existe" });
    } else if (enPedido.has(claveEntrada(item))) {
      aAgregar.push(item);
    } else if (cupo > 0) {
      cupo--;
      aAgregar.push(item);
    } else {
      omitidos.push({ barcode: item.barcode, motivo: "limite" });
    }
  }

  const precios = await mejoresPrecios(supabase, [...new Set(aAgregar.map((i) => i.barcode))]);
  const preciosProveedor = new Map<string, number>();
  const conProveedor = aAgregar.filter((i) => i.idProveedor);
  if (conProveedor.length > 0) {
    const { data: ofertas, error: errorOfertas } = await supabase
      .from("producto_proveedor")
      .select("barcode, id_proveedor, precio_final")
      .in("barcode", [...new Set(conProveedor.map((i) => i.barcode))]);
    if (errorOfertas) throw errorOfertas;
    for (const o of ofertas ?? []) {
      preciosProveedor.set(`${o.barcode}|${o.id_proveedor}`, Number(o.precio_final));
    }
  }

  const resultados = await enParalelo(aAgregar, async (item) => {
    const { error: errorAgregar } = await supabase.rpc("agregar_al_pedido", {
      p_barcode: item.barcode,
      p_cantidad: item.cantidad,
      p_precio: item.idProveedor
        ? (preciosProveedor.get(claveEntrada(item)) ?? null)
        : (precios.get(item.barcode)?.precio ?? null),
      p_proveedor: item.idProveedor ?? null,
    });
    if (errorAgregar) console.error("[Pedido] Error agregando", item.barcode, errorAgregar);
    return !errorAgregar;
  });
  resultados.forEach((ok, i) => {
    if (!ok) omitidos.push({ barcode: aAgregar[i].barcode, motivo: "error" });
  });
  return { agregados: resultados.filter(Boolean).length, omitidos };
}

export async function agregarVarios(
  items: { barcode: string; cantidad: number }[]
): Promise<ActionResponse<ResultadoAgregarVarios>> {
  if (
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > MAX_LINEAS_LISTA ||
    !items.every((i) => barcodeValido(i?.barcode) && cantidadValida(i?.cantidad))
  ) {
    return { success: false, error: `Revisa la lista: cantidades entre 1 y ${CANTIDAD_MAXIMA}.` };
  }
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    return { success: true, data: await agregarItems(auth.supabase, items) };
  } catch (err) {
    console.error("[Pedido] Error agregando la lista:", err);
    return { success: false, error: "No se pudo agregar la lista. Intenta nuevamente." };
  }
}

export async function repetirPedido(pedidoId: number): Promise<ActionResponse<ResultadoAgregarVarios>> {
  if (!Number.isInteger(pedidoId) || pedidoId <= 0) return { success: false, error: ERROR_GENERICO };
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;
    const { data, error } = await supabase
      .from("pedidos")
      .select("id, pedido_lineas (barcode, cantidad, nombre_proveedor)")
      .eq("id", pedidoId)
      .in("estado", ["pedido", "anulado"])
      .maybeSingle();
    if (error) throw error;
    const lineas = (data?.pedido_lineas ?? []) as { barcode: string; cantidad: number; nombre_proveedor: string }[];
    if (lineas.length === 0) return { success: false, error: "Ese pedido no tiene productos." };
    const { data: proveedores, error: errorProveedores } = await supabase
      .from("proveedores")
      .select("id_proveedor, nombre");
    if (errorProveedores) throw errorProveedores;
    const idPorNombre = new Map((proveedores ?? []).map((p) => [p.nombre, p.id_proveedor as number]));
    return {
      success: true,
      data: await agregarItems(
        supabase,
        lineas.map((l) => ({
          barcode: l.barcode,
          cantidad: l.cantidad,
          idProveedor: idPorNombre.get(l.nombre_proveedor) ?? null,
        }))
      ),
    };
  } catch (err) {
    console.error("[Pedido] Error repitiendo el pedido:", err);
    return { success: false, error: "No se pudo repetir el pedido. Intenta nuevamente." };
  }
}
