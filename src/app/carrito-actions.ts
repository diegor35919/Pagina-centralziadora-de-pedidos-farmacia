"use server";

import { URL_CARRITO_GAVA, agregarAlCarritoGava, gavaConfigurado } from "@/lib/gava";
import {
  URL_CARRITO_PROVEFARMA,
  agregarAlCarritoProvefarma,
  provefarmaConfigurado,
} from "@/lib/provefarma";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type { ActionResponse, LineaCarrito, ResultadoCarrito, ResultadoLineaCarrito } from "@/types";

const PROVEFARMA_ID = 3;
const MAX_LINEAS = 150;
const CANTIDAD_MAXIMA = 9999;

export async function agregarAlCarrito(
  proveedor: string,
  lineas: LineaCarrito[]
): Promise<ActionResponse<ResultadoCarrito>> {
  if (proveedor !== "Gava" && proveedor !== "Provefarma") {
    return { success: false, error: "Este proveedor no permite agregar al carrito desde aquí." };
  }
  if (
    !Array.isArray(lineas) ||
    lineas.length === 0 ||
    lineas.length > MAX_LINEAS ||
    !lineas.every(
      (l) =>
        typeof l?.barcode === "string" &&
        /^\d{8,14}$/.test(l.barcode) &&
        Number.isInteger(l.cantidad) &&
        l.cantidad >= 1 &&
        l.cantidad <= CANTIDAD_MAXIMA
    )
  ) {
    return { success: false, error: "Revisa los productos y cantidades del pedido." };
  }

  const auth = await obtenerUsuarioAutorizado();
  if (!auth.ok) return { success: false, error: auth.error };

  const unicas = new Map<string, number>();
  for (const l of lineas) unicas.set(l.barcode, Math.min((unicas.get(l.barcode) ?? 0) + l.cantidad, CANTIDAD_MAXIMA));
  const pedidas = [...unicas].map(([barcode, cantidad]) => ({ barcode, cantidad }));

  try {
    let resultados: ResultadoLineaCarrito[];
    if (proveedor === "Gava") {
      if (!gavaConfigurado()) return { success: false, error: "Faltan las credenciales de Gava en el servidor." };
      const porBarcode = await agregarAlCarritoGava(pedidas);
      resultados = pedidas.map(({ barcode }) => {
        const r = porBarcode.get(barcode);
        if (!r || r.mensaje === "no_disponible") return { barcode, estado: "no_disponible" };
        return r.ok
          ? { barcode, estado: "agregado", cantidad: r.cantidad, mensaje: r.mensaje }
          : { barcode, estado: "error", mensaje: r.mensaje };
      });
    } else {
      if (!provefarmaConfigurado()) {
        return { success: false, error: "Faltan las credenciales de Provefarma en el servidor." };
      }
      const { data: mapeo, error } = await auth.supabase
        .from("proveedor_codigo_ean")
        .select("barcode, codigo_proveedor")
        .eq("id_proveedor", PROVEFARMA_ID)
        .in(
          "barcode",
          pedidas.map((p) => p.barcode)
        )
        .not("codigo_proveedor", "is", null);
      if (error) throw error;
      const idPorBarcode = new Map((mapeo ?? []).map((m) => [m.barcode, m.codigo_proveedor as string]));
      const conId = pedidas.filter((p) => idPorBarcode.has(p.barcode));
      const porProducto = await agregarAlCarritoProvefarma(
        conId.map((p) => ({ productId: idPorBarcode.get(p.barcode)!, cantidad: p.cantidad }))
      );
      resultados = pedidas.map(({ barcode }) => {
        const id = idPorBarcode.get(barcode);
        const r = id ? porProducto.get(id) : undefined;
        if (!id || !r) return { barcode, estado: "no_disponible" };
        return r.ok
          ? { barcode, estado: "agregado", cantidad: r.cantidad }
          : { barcode, estado: "error", mensaje: r.mensaje };
      });
    }

    const agregados = resultados.filter((r) => r.estado === "agregado").length;
    console.info(`[Carrito] ${proveedor}: ${agregados}/${resultados.length} productos agregados.`);
    return {
      success: true,
      data: {
        proveedor,
        urlCarrito: proveedor === "Gava" ? URL_CARRITO_GAVA : URL_CARRITO_PROVEFARMA,
        lineas: resultados,
      },
    };
  } catch (err) {
    console.error(`[Carrito] Error agregando al carrito de ${proveedor}:`, err);
    return {
      success: false,
      error: `No se pudo conectar con ${proveedor}. Intenta nuevamente en unos minutos.`,
    };
  }
}
