"use server";
/**
 * Server Actions — Cotizador B2B para Farmacia
 *
 * Incluye:
 * - buscarProductos: búsqueda agrupada por producto (llamada desde Client Components)
 * - obtenerEstadisticas: datos del catálogo (llamada desde Server Components)
 */

import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type { ActionResponse, OfertaProveedor, ProductoCotizado, ResultadoBusqueda } from "@/types";

// ---------------------------------------------------------------------------
// Tipos internos de la consulta Supabase
// ---------------------------------------------------------------------------

interface RawOfertaRow {
  barcode: string;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
  proveedores: { nombre: string; url_portal: string | null } | null;
}

/** Máximo de productos distintos por búsqueda (cada uno trae todas sus ofertas). */
const MAX_PRODUCTOS = 60;
/** Máximo de palabras consideradas en una búsqueda por nombre. */
const MAX_PALABRAS = 5;

/**
 * Escapa los comodines de LIKE (% y _) y la barra invertida para que el texto
 * del usuario se busque literalmente.
 */
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ---------------------------------------------------------------------------
// Estadísticas del catálogo
// ---------------------------------------------------------------------------

export interface EstadisticasCatalogo {
  total_productos: number;
  total_proveedores: number;
  ultima_actualizacion: string | null;
}

export async function obtenerEstadisticas(): Promise<ActionResponse<EstadisticasCatalogo>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;

    const [{ count: totalProductos }, { count: totalProveedores }, { data: ultimaActualizacion }] =
      await Promise.all([
        supabase.from("productos").select("*", { count: "exact", head: true }),
        supabase.from("proveedores").select("*", { count: "exact", head: true }),
        supabase
          .from("producto_proveedor")
          .select("fecha_actualizacion")
          .order("fecha_actualizacion", { ascending: false })
          .limit(1),
      ]);

    return {
      success: true,
      data: {
        total_productos:      totalProductos ?? 0,
        total_proveedores:    totalProveedores ?? 0,
        ultima_actualizacion: ultimaActualizacion?.[0]?.fecha_actualizacion ?? null,
      },
    };
  } catch {
    return { success: false, error: "Error al obtener estadísticas." };
  }
}

// ---------------------------------------------------------------------------
// Búsqueda principal de productos (agrupada por producto)
// ---------------------------------------------------------------------------

export async function buscarProductos(
  termino: string
): Promise<ActionResponse<ResultadoBusqueda>> {
  const terminoLimpio = termino.trim().replace(/\s+/g, " ").slice(0, 100);
  if (!terminoLimpio) {
    return { success: false, error: "El término de búsqueda no puede estar vacío." };
  }
  if (terminoLimpio.length < 2) {
    return { success: false, error: "Ingresa al menos 2 caracteres para buscar." };
  }

  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;

    // 1. Productos que coinciden: por EAN exacto o por todas las palabras del nombre.
    let productosQuery = supabase.from("productos").select("barcode, nombre_comercial");
    if (/^\d{8,14}$/.test(terminoLimpio)) {
      productosQuery = productosQuery.eq("barcode", terminoLimpio);
    } else {
      for (const palabra of terminoLimpio.split(" ").slice(0, MAX_PALABRAS)) {
        productosQuery = productosQuery.ilike("nombre_comercial", `%${escaparLike(palabra)}%`);
      }
    }
    const { data: productos, error: errorProductos } = await productosQuery
      .order("nombre_comercial")
      .limit(MAX_PRODUCTOS + 1);

    if (errorProductos) {
      console.error("[Action] Error Supabase (productos):", errorProductos);
      return { success: false, error: "Error al consultar la base de datos." };
    }
    if (!productos || productos.length === 0) {
      return { success: true, data: { productos: [], truncado: false } };
    }

    const truncado = productos.length > MAX_PRODUCTOS;
    const seleccion = productos.slice(0, MAX_PRODUCTOS);

    // 2. Todas las ofertas de esos productos, con su proveedor.
    const { data: ofertas, error: errorOfertas } = await supabase
      .from("producto_proveedor")
      .select("barcode, precio_final, stock, fecha_actualizacion, proveedores!inner (nombre, url_portal)")
      .in(
        "barcode",
        seleccion.map((p) => p.barcode)
      )
      .order("precio_final", { ascending: true });

    if (errorOfertas) {
      console.error("[Action] Error Supabase (ofertas):", errorOfertas);
      return { success: false, error: "Error al consultar la base de datos." };
    }

    // 3. Agrupar por producto.
    const ofertasPorBarcode = new Map<string, OfertaProveedor[]>();
    for (const row of (ofertas ?? []) as unknown as RawOfertaRow[]) {
      if (!row.proveedores) continue;
      const lista = ofertasPorBarcode.get(row.barcode) ?? [];
      lista.push({
        nombre_proveedor: row.proveedores.nombre,
        url_portal: row.proveedores.url_portal,
        precio_final: Number(row.precio_final),
        stock: row.stock,
        fecha_actualizacion: row.fecha_actualizacion,
      });
      ofertasPorBarcode.set(row.barcode, lista);
    }

    const resultado: ProductoCotizado[] = seleccion
      .map((p) => ({
        barcode: p.barcode,
        nombre_comercial: p.nombre_comercial,
        ofertas: ofertasPorBarcode.get(p.barcode) ?? [],
      }))
      .filter((p) => p.ofertas.length > 0)
      // Primero los que se pueden comparar (más proveedores), luego por nombre.
      .sort(
        (a, b) =>
          b.ofertas.length - a.ofertas.length ||
          a.nombre_comercial.localeCompare(b.nombre_comercial, "es")
      );

    return { success: true, data: { productos: resultado, truncado } };
  } catch (err) {
    console.error("[Action] Error inesperado:", err);
    return { success: false, error: "Ocurrió un error inesperado. Por favor intenta nuevamente." };
  }
}
