"use server";
/**
 * Server Actions — Cotizador B2B para Farmacia
 *
 * Incluye:
 * - buscarProductos: búsqueda interactiva (llamada desde Client Components)
 * - obtenerSugerencias: autocompletado
 * - obtenerEstadisticas: datos del catálogo (llamada desde Server Components)
 */

import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionResponse, ResultadoCotizacion } from "@/types";

// ---------------------------------------------------------------------------
// Tipos internos de la consulta Supabase
// ---------------------------------------------------------------------------

interface RawCotizacionRow {
  barcode: string;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
  productos: { nombre_comercial: string } | null;
  proveedores: { nombre: string; url_portal: string | null } | null;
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
    const supabase = await createSupabaseServerClient();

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
// Búsqueda principal de productos
// ---------------------------------------------------------------------------

export async function buscarProductos(
  termino: string
): Promise<ActionResponse<ResultadoCotizacion[]>> {
  const terminoLimpio = termino.trim();
  if (!terminoLimpio) {
    return { success: false, error: "El término de búsqueda no puede estar vacío." };
  }
  if (terminoLimpio.length < 2) {
    return { success: false, error: "Ingresa al menos 2 caracteres para buscar." };
  }

  try {
    const supabase = await createSupabaseServerClient();
    const esPosibleBarcode = !terminoLimpio.includes(" ");

    let esBarcode = false;
    if (esPosibleBarcode) {
      const { count } = await supabase
        .from("producto_proveedor")
        .select("barcode", { count: "exact", head: true })
        .eq("barcode", terminoLimpio);
      if (count && count > 0) {
        esBarcode = true;
      }
    }

    let query = supabase
      .from("producto_proveedor")
      .select(`
        barcode,
        precio_final,
        stock,
        fecha_actualizacion,
        productos!inner (
          nombre_comercial
        ),
        proveedores!inner (
          nombre,
          url_portal
        )
      `)
      .order("precio_final", { ascending: true });

    if (esBarcode) {
      query = query.eq("barcode", terminoLimpio);
    } else {
      query = query.ilike("productos.nombre_comercial", `%${terminoLimpio}%`);
    }

    const { data, error } = await query;

    if (error) {
      console.error("[Action] Error Supabase:", error);
      return { success: false, error: `Error al consultar la base de datos: ${error.message}` };
    }

    if (!data || data.length === 0) {
      return { success: true, data: [] };
    }

    const resultados: ResultadoCotizacion[] = (data as unknown as RawCotizacionRow[])
      .filter((row) => row.productos && row.proveedores)
      .map((row) => ({
        barcode:              row.barcode,
        nombre_comercial:     row.productos!.nombre_comercial,
        nombre_proveedor:     row.proveedores!.nombre,
        url_portal:           row.proveedores!.url_portal,
        precio_final:         Number(row.precio_final),
        stock:                row.stock,
        fecha_actualizacion:  row.fecha_actualizacion,
      }));

    return { success: true, data: resultados };
  } catch (err) {
    console.error("[Action] Error inesperado:", err);
    return { success: false, error: "Ocurrió un error inesperado. Por favor intenta nuevamente." };
  }
}

// ---------------------------------------------------------------------------
// Sugerencias de autocompletado
// ---------------------------------------------------------------------------

export async function obtenerSugerencias(
  prefijo: string
): Promise<ActionResponse<Pick<ResultadoCotizacion, "barcode" | "nombre_comercial">[]>> {
  const prefijolimpio = prefijo.trim();
  if (prefijolimpio.length < 2) return { success: true, data: [] };

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase
      .from("productos")
      .select("barcode, nombre_comercial")
      .or(`nombre_comercial.ilike.%${prefijolimpio}%,barcode.ilike.%${prefijolimpio}%`)
      .limit(10);

    if (error) return { success: false, error: error.message };
    return {
      success: true,
      data: (data || []) as Pick<ResultadoCotizacion, "barcode" | "nombre_comercial">[],
    };
  } catch {
    return { success: false, error: "Error al obtener sugerencias." };
  }
}
