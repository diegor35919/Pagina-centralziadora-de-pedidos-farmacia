"use server";
/**
 * Server Actions — Cotizador B2B para Farmacia
 *
 * Incluye:
 * - buscarProductos: búsqueda agrupada por producto (llamada desde Client Components)
 * - obtenerEstadisticas: datos del catálogo (llamada desde Server Components)
 * - verificarStockEnVivo: stock y precio actuales de Provefarma o Gava para los resultados
 */

import { encontrarProductos, type ProductoEncontrado } from "@/lib/busqueda";
import { consultarGava, gavaConfigurado } from "@/lib/gava";
import { consultarProvefarma, provefarmaConfigurado } from "@/lib/provefarma";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type {
  ActionResponse,
  OfertaProveedor,
  ProductoCotizado,
  ResultadoBusqueda,
  ResultadoStockEnVivo,
  StockEnVivo,
} from "@/types";

// ---------------------------------------------------------------------------
// Tipos internos de la consulta Supabase
// ---------------------------------------------------------------------------

interface RawOfertaRow {
  barcode: string;
  id_proveedor: number;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
  proveedores: { nombre: string; url_portal: string | null } | null;
}

/** Máximo de productos distintos por búsqueda (cada uno trae todas sus ofertas). */
const MAX_PRODUCTOS = 60;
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

    let productos: ProductoEncontrado[];
    let aproximado: boolean;
    try {
      ({ productos, aproximado } = await encontrarProductos(supabase, terminoLimpio, MAX_PRODUCTOS + 1));
    } catch (errorProductos) {
      console.error("[Action] Error Supabase (productos):", errorProductos);
      return { success: false, error: "Error al consultar la base de datos." };
    }
    if (productos.length === 0) {
      return { success: true, data: { productos: [], truncado: false, aproximado: false } };
    }

    const truncado = productos.length > MAX_PRODUCTOS;
    const seleccion = productos.slice(0, MAX_PRODUCTOS);

    // 2. Todas las ofertas de esos productos, con su proveedor.
    const { data: ofertas, error: errorOfertas } = await supabase
      .from("producto_proveedor")
      .select("barcode, id_proveedor, precio_final, stock, fecha_actualizacion, proveedores!inner (nombre, url_portal)")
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
        id_proveedor: row.id_proveedor,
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

    return { success: true, data: { productos: resultado, truncado, aproximado } };
  } catch (err) {
    console.error("[Action] Error inesperado:", err);
    return { success: false, error: "Ocurrió un error inesperado. Por favor intenta nuevamente." };
  }
}

// ---------------------------------------------------------------------------
// Stock en vivo (Provefarma y Gava)
// ---------------------------------------------------------------------------

/** Proveedores que se pueden consultar en vivo desde el servidor. */
const PROVEEDORES_EN_VIVO = ["Provefarma", "Gava"] as const;
type ProveedorEnVivo = (typeof PROVEEDORES_EN_VIVO)[number];

const PROVEFARMA_ID = 3;
/**
 * Tiempo máximo de la consulta en vivo por proveedor; pasado esto se muestran
 * los datos del ETL. Gava consulta producto por producto (~3 s con 60 productos).
 */
const TOPE_EN_VIVO_MS: Record<ProveedorEnVivo, number> = { Provefarma: 4_000, Gava: 6_000 };

function conTope<T>(promesa: Promise<T>, proveedor: ProveedorEnVivo): Promise<T> {
  const ms = TOPE_EN_VIVO_MS[proveedor];
  let tope: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promesa,
    new Promise<never>((_, rechazar) => {
      tope = setTimeout(
        () => rechazar(new Error(`sin respuesta de ${proveedor} en ${ms} ms`)),
        ms
      );
    }),
  ]).finally(() => clearTimeout(tope));
}

/** Provefarma: se consulta por ID Salesforce, que el ETL guarda en proveedor_codigo_ean. */
async function stockProvefarma(
  supabase: Extract<Awaited<ReturnType<typeof obtenerUsuarioAutorizado>>, { ok: true }>["supabase"],
  barcodes: string[]
): Promise<Record<string, StockEnVivo> | null> {
  if (!provefarmaConfigurado()) {
    console.warn("[Stock en vivo] Faltan PROVEFARMA_USER / PROVEFARMA_PASSWORD en el servidor.");
    return null;
  }
  const { data: mapeo, error } = await supabase
    .from("proveedor_codigo_ean")
    .select("barcode, codigo_proveedor")
    .eq("id_proveedor", PROVEFARMA_ID)
    .in("barcode", barcodes)
    .not("codigo_proveedor", "is", null);
  if (error) {
    console.error("[Stock en vivo] Error Supabase leyendo el mapeo de Provefarma:", error);
    return null;
  }
  const barcodePorId = new Map<string, string>();
  for (const fila of mapeo ?? []) {
    if (fila.codigo_proveedor) barcodePorId.set(fila.codigo_proveedor, fila.barcode);
  }
  if (barcodePorId.size === 0) {
    console.warn(`[Stock en vivo] Sin mapeo EAN -> ID Provefarma para ${barcodes.length} EAN.`);
    return null;
  }
  const enVivo = await conTope(consultarProvefarma([...barcodePorId.keys()]), "Provefarma");
  const porBarcode: Record<string, StockEnVivo> = {};
  for (const [id, dato] of enVivo) {
    const barcode = barcodePorId.get(id);
    if (barcode) porBarcode[barcode] = { stock: dato.stock, precio: dato.precio };
  }
  return porBarcode;
}

/** Gava: se consulta directo por EAN en su API de Odoo. */
async function stockGava(barcodes: string[]): Promise<Record<string, StockEnVivo> | null> {
  if (!gavaConfigurado()) {
    console.warn("[Stock en vivo] Faltan GAVA_USER (o GAVA_GMAIL) / GAVA_PASSWORD en el servidor.");
    return null;
  }
  return Object.fromEntries(await conTope(consultarGava(barcodes), "Gava"));
}

/**
 * Consulta en el portal del proveedor el stock y precio actuales de los EAN
 * indicados (los de una búsqueda). Si no se puede (sin credenciales, sin mapeo,
 * error o demora), devuelve null y la web muestra los datos del ETL sin avisos
 * al usuario: el motivo queda en los logs del servidor (Vercel → Logs, buscar
 * "Stock en vivo").
 */
export async function verificarStockEnVivo(
  proveedor: string,
  barcodes: string[]
): Promise<ActionResponse<ResultadoStockEnVivo | null>> {
  if (!PROVEEDORES_EN_VIVO.includes(proveedor as ProveedorEnVivo)) {
    return { success: true, data: null };
  }
  const validos = Array.isArray(barcodes)
    ? [...new Set(barcodes.filter((b) => typeof b === "string" && /^[\w-]{1,50}$/.test(b)))].slice(
        0,
        MAX_PRODUCTOS
      )
    : [];

  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    if (validos.length === 0) return { success: true, data: null };

    const inicio = Date.now();
    const porBarcode =
      proveedor === "Gava"
        ? await stockGava(validos)
        : await stockProvefarma(auth.supabase, validos);
    if (!porBarcode) return { success: true, data: null };
    console.info(
      `[Stock en vivo] ${proveedor}: ${validos.length} EAN -> ${Object.keys(porBarcode).length} con datos en ${Date.now() - inicio} ms`
    );

    return {
      success: true,
      data: { proveedor, porBarcode, consultadoEn: new Date().toISOString() },
    };
  } catch (err) {
    console.error(`[Stock en vivo] Error consultando ${proveedor}:`, err);
    return { success: true, data: null };
  }
}

export interface EstadoProveedor {
  id_proveedor: number;
  nombre: string;
  ultima_actualizacion: string | null;
  productos: number;
}

export async function obtenerEstadoProveedores(): Promise<ActionResponse<EstadoProveedor[]>> {
  try {
    const auth = await obtenerUsuarioAutorizado();
    if (!auth.ok) return { success: false, error: auth.error };
    const { data, error } = await auth.supabase.rpc("estado_proveedores");
    if (error) {
      console.warn("[Proveedores] estado_proveedores no disponible:", error.message);
      return { success: false, error: "Sin datos de actualización." };
    }
    return {
      success: true,
      data: ((data ?? []) as EstadoProveedor[]).map((p) => ({ ...p, productos: Number(p.productos) })),
    };
  } catch (err) {
    console.error("[Proveedores] Error leyendo el estado:", err);
    return { success: false, error: "Sin datos de actualización." };
  }
}
