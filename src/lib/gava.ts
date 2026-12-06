/**
 * Consulta en vivo de stock y precio en la tienda Odoo de Gava (www.gava.cl).
 *
 * SOLO SERVIDOR: usa GAVA_USER (o GAVA_GMAIL, como en etl/.env) y GAVA_PASSWORD
 * (sin prefijo NEXT_PUBLIC_). Si no
 * están configuradas, la consulta en vivo de Gava se desactiva.
 *
 * Flujo (igual que etl/providers/gava.py):
 * 1. /web/session/authenticate → cookie session_id (se reutiliza 15 min).
 * 2. product.product search_read por EAN → id de producto y de plantilla.
 * 3. /website_sale/get_combination_info por producto (pocas en paralelo) →
 *    precio de cliente y stock disponible (free_qty).
 */

import type { StockEnVivo } from "@/types";

const PORTAL = (process.env.GAVA_URL || "https://www.gava.cl").replace(/\/$/, "");
const TIMEOUT_MS = 6_000;
const SESION_TTL_MS = 15 * 60_000;
const EN_PARALELO = 12;

let sesion: { cookie: string; expira: number } | null = null;
let baseDatos: string | null = process.env.GAVA_DB || null;

/** Correo de la cuenta: GAVA_USER o, igual que el ETL, GAVA_GMAIL. */
function usuarioGava(): string {
  return (process.env.GAVA_USER || process.env.GAVA_GMAIL || "").trim();
}

export function gavaConfigurado(): boolean {
  return Boolean(usuarioGava() && process.env.GAVA_PASSWORD);
}

class SesionVencida extends Error {}

async function rpc<T>(ruta: string, params: unknown, cookie?: string): Promise<{ resultado: T; res: Response }> {
  const res = await fetch(`${PORTAL}${ruta}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Gava respondió HTTP ${res.status}.`);
  const data = (await res.json()) as {
    result?: T;
    error?: { message?: string; data?: { name?: string; message?: string } };
  };
  if (data.error) {
    const nombre = data.error.data?.name ?? "";
    if (nombre.includes("SessionExpired")) throw new SesionVencida("Sesión de Gava vencida.");
    throw new Error(`Gava: ${data.error.data?.message ?? data.error.message ?? "error"}`.slice(0, 200));
  }
  return { resultado: data.result as T, res };
}

async function iniciarSesion(): Promise<string> {
  if (!baseDatos) {
    const { resultado } = await rpc<string[]>("/web/database/list", {});
    if (resultado?.length !== 1) throw new Error("No se pudo determinar la base de Gava (definir GAVA_DB).");
    baseDatos = resultado[0];
  }
  const { resultado, res } = await rpc<{ uid?: number | false }>("/web/session/authenticate", {
    db: baseDatos,
    login: usuarioGava(),
    password: process.env.GAVA_PASSWORD?.trim(),
  });
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith("session_id="));
  if (!resultado?.uid || !cookie) throw new Error("Gava rechazó el inicio de sesión.");
  return cookie;
}

async function cookieSesion(forzar = false): Promise<string> {
  if (!forzar && sesion && sesion.expira > Date.now()) return sesion.cookie;
  const cookie = await iniciarSesion();
  sesion = { cookie, expira: Date.now() + SESION_TTL_MS };
  return cookie;
}

interface ProductoOdoo {
  id: number;
  barcode: string | false;
  product_tmpl_id: [number, string] | false;
}

interface Combinacion {
  price?: number;
  free_qty?: number;
  is_combination_possible?: boolean;
}

async function consultar(barcodes: string[], cookie: string): Promise<Map<string, StockEnVivo>> {
  const { resultado: productos } = await rpc<ProductoOdoo[]>(
    "/web/dataset/call_kw",
    {
      model: "product.product",
      method: "search_read",
      args: [[["sale_ok", "=", true], ["barcode", "in", barcodes]]],
      kwargs: { fields: ["barcode", "product_tmpl_id"], limit: barcodes.length * 2 },
    },
    cookie,
  );

  const resultado = new Map<string, StockEnVivo>();
  const pendientes = [...(productos ?? [])];
  const encontrados = pendientes.length;
  let sinPrecio = 0;
  const errores: string[] = [];
  const trabajador = async () => {
    for (let p = pendientes.shift(); p; p = pendientes.shift()) {
      if (!p.barcode || !p.product_tmpl_id) continue;
      try {
        const { resultado: c } = await rpc<Combinacion>(
          "/website_sale/get_combination_info",
          { product_template_id: p.product_tmpl_id[0], product_id: p.id, combination: [], add_qty: 1 },
          cookie,
        );
        const precio = Number(c?.price);
        // Igual que el ETL: sin precio o no comprable = no se cotiza (quedan los datos del ETL).
        if (!c || c.is_combination_possible === false || !Number.isFinite(precio) || precio <= 0) {
          sinPrecio++;
          continue;
        }
        const stock = Number(c.free_qty);
        resultado.set(p.barcode.trim(), {
          precio,
          stock: Number.isFinite(stock) ? Math.max(Math.trunc(stock), 0) : 0,
        });
      } catch (err) {
        // Un producto que falla no invalida al resto, pero queda registrado.
        errores.push(err instanceof Error ? err.message : String(err));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(EN_PARALELO, pendientes.length) }, trabajador));

  if (resultado.size < barcodes.length) {
    console.warn(
      `[Stock en vivo] Gava: ${barcodes.length} EAN pedidos, ${encontrados} encontrados en Odoo, ` +
        `${resultado.size} con datos, ${sinPrecio} sin precio, ${errores.length} con error` +
        (errores.length ? ` (primer error: ${errores[0].slice(0, 200)})` : "")
    );
  }
  return resultado;
}

/** Stock y precio actuales en Gava, por EAN. */
export async function consultarGava(barcodes: string[]): Promise<Map<string, StockEnVivo>> {
  if (barcodes.length === 0) return new Map();
  try {
    return await consultar(barcodes, await cookieSesion());
  } catch (err) {
    if (!(err instanceof SesionVencida)) throw err;
    return consultar(barcodes, await cookieSesion(true));
  }
}

export const URL_CARRITO_GAVA = `${PORTAL}/shop/cart`;

interface RespuestaCarritoGava {
  quantity?: number;
  line_id?: number;
  warning?: string;
  notification_info?: { warning?: string };
}

async function productosPorBarcode(barcodes: string[], cookie: string): Promise<Map<string, number>> {
  const { resultado } = await rpc<{ id: number; barcode: string | false }[]>(
    "/web/dataset/call_kw",
    {
      model: "product.product",
      method: "search_read",
      args: [[["sale_ok", "=", true], ["barcode", "in", barcodes]]],
      kwargs: { fields: ["id", "barcode"], limit: barcodes.length * 2 },
    },
    cookie,
  );
  const ids = new Map<string, number>();
  for (const p of resultado ?? []) {
    if (p.barcode && !ids.has(p.barcode.trim())) ids.set(p.barcode.trim(), p.id);
  }
  return ids;
}

export async function agregarAlCarritoGava(
  lineas: { barcode: string; cantidad: number }[],
): Promise<Map<string, { ok: boolean; cantidad?: number; mensaje?: string }>> {
  const resultado = new Map<string, { ok: boolean; cantidad?: number; mensaje?: string }>();
  if (lineas.length === 0) return resultado;

  let cookie = await cookieSesion();
  let ids: Map<string, number>;
  try {
    ids = await productosPorBarcode(
      lineas.map((l) => l.barcode),
      cookie,
    );
  } catch (err) {
    if (!(err instanceof SesionVencida)) throw err;
    cookie = await cookieSesion(true);
    ids = await productosPorBarcode(
      lineas.map((l) => l.barcode),
      cookie,
    );
  }

  for (const { barcode, cantidad } of lineas) {
    const productId = ids.get(barcode);
    if (productId === undefined) {
      resultado.set(barcode, { ok: false, mensaje: "no_disponible" });
      continue;
    }
    try {
      const { resultado: r } = await rpc<RespuestaCarritoGava>(
        "/shop/cart/update_json",
        { product_id: productId, set_qty: cantidad },
        cookie,
      );
      const final = Number(r?.quantity);
      const aviso = r?.warning || r?.notification_info?.warning;
      resultado.set(
        barcode,
        Number.isFinite(final) && final > 0
          ? { ok: true, cantidad: final, mensaje: aviso || undefined }
          : { ok: false, mensaje: aviso || "Gava no aceptó el producto en el carrito." },
      );
    } catch (err) {
      resultado.set(barcode, { ok: false, mensaje: err instanceof Error ? err.message : "error" });
    }
  }
  return resultado;
}
