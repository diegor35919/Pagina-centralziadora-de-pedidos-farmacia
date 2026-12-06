/**
 * Consulta en vivo de stock y precio en el portal B2B de Provefarma.
 *
 * SOLO SERVIDOR: usa PROVEFARMA_USER / PROVEFARMA_PASSWORD (variables sin prefijo
 * NEXT_PUBLIC_, nunca llegan al navegador). Si no están configuradas, la consulta
 * en vivo se desactiva y la web muestra los datos del último ETL.
 *
 * Flujo (igual que etl/providers/provefarma.py):
 * 1. Login Apex → redirectUrl (frontdoor.jsp) → cookies de sesión (sid).
 * 2. /products?ids=... en lotes de 20 → FS_Status_Code__c, stock y precio.
 */

const PORTAL = "https://b2b.provefarma.cl";
const WEBSTORE = process.env.PROVEFARMA_WEBSTORE_ID || "0ZE5d000000blLKGAY";
const API = `${PORTAL}/webruntime/api/services/data/v68.0/commerce/webstores/${WEBSTORE}`;
const REST = `${PORTAL}/services/data/v68.0/commerce/webstores/${WEBSTORE}`;
const TIMEOUT_CARRITO_MS = 15_000;
export const URL_CARRITO_PROVEFARMA = `${PORTAL}/cart`;
const LOTE = 20;
const TIMEOUT_MS = 4_000;
/** La sesión de Salesforce dura más; se renueva antes por seguridad. */
const SESION_TTL_MS = 15 * 60_000;
/** Solo este estado se puede pedir (ver etl/providers/provefarma.py). */
const ESTADO_VENDIBLE = "VIGENT";

export interface StockProvefarma {
  stock: number;
  precio: number | null;
  vendible: boolean;
}

let sesion: { cookie: string; expira: number } | null = null;

export function provefarmaConfigurado(): boolean {
  return Boolean(process.env.PROVEFARMA_USER && process.env.PROVEFARMA_PASSWORD);
}

function guardarCookies(jar: Map<string, string>, res: Response) {
  for (const c of res.headers.getSetCookie()) {
    const par = c.split(";")[0];
    const i = par.indexOf("=");
    if (i > 0) jar.set(par.slice(0, i).trim(), par.slice(i + 1));
  }
}

async function iniciarSesion(): Promise<string> {
  const jar = new Map<string, string>();
  const res = await fetch(
    `${PORTAL}/webruntime/api/apex/execute?language=es-CL&asGuest=true&htmlEncode=false`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        namespace: "",
        classname: "@udd/01pVY000004GFNN",
        method: "login",
        isContinuation: false,
        params: {
          username: process.env.PROVEFARMA_USER,
          password: process.env.PROVEFARMA_PASSWORD,
        },
        cacheable: false,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    },
  );
  guardarCookies(jar, res);
  const data = (await res.json()) as {
    returnValue?: { isLoggedIn?: boolean; redirectUrl?: string };
  };
  let url = data.returnValue?.isLoggedIn ? data.returnValue.redirectUrl : undefined;
  if (!url) throw new Error("Provefarma rechazó el inicio de sesión.");

  // Seguir las redirecciones a mano para quedarse con las cookies de cada salto.
  for (let salto = 0; url && salto < 8; salto++) {
    const r: Response = await fetch(url, {
      redirect: "manual",
      headers: { Cookie: serializar(jar) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    guardarCookies(jar, r);
    const destino = r.headers.get("location");
    url = destino ? new URL(destino, url).toString() : undefined;
  }
  if (!jar.has("sid")) throw new Error("Provefarma no entregó la cookie de sesión.");
  return serializar(jar);
}

function serializar(jar: Map<string, string>): string {
  return [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
}

async function cookieSesion(forzar = false): Promise<string> {
  if (!forzar && sesion && sesion.expira > Date.now()) return sesion.cookie;
  const cookie = await iniciarSesion();
  sesion = { cookie, expira: Date.now() + SESION_TTL_MS };
  return cookie;
}

interface ProductoSalesforce {
  id: string;
  fields?: Record<string, string | number | null>;
}

async function pedirLote(ids: string[], cookie: string): Promise<Response> {
  return fetch(
    `${API}/products?ids=${ids.map(encodeURIComponent).join("%2C")}&language=es-CL&asGuest=false`,
    {
      headers: { Cookie: cookie, Accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    },
  );
}

function aStock(fields: Record<string, string | number | null>): StockProvefarma {
  const estado = String(fields.FS_Status_Code__c ?? "").trim().toUpperCase();
  const vendible = estado === ESTADO_VENDIBLE;
  const unidades = Number(fields.FS_Quantity_PSL_Extern__c ?? fields.FS_Quantity_PSL_Intern__c ?? 0);
  const precio = Number(fields.FS_Price_Promotion__c);
  return {
    vendible,
    stock: vendible && Number.isFinite(unidades) ? Math.max(Math.trunc(unidades), 0) : 0,
    precio: Number.isFinite(precio) && precio > 0 ? precio : null,
  };
}

/** Stock y precio actuales por ID de producto Salesforce. */
export async function consultarProvefarma(
  ids: string[],
): Promise<Map<string, StockProvefarma>> {
  const resultado = new Map<string, StockProvefarma>();
  if (ids.length === 0) return resultado;

  let cookie = await cookieSesion();
  const lotes: string[][] = [];
  for (let i = 0; i < ids.length; i += LOTE) lotes.push(ids.slice(i, i + LOTE));

  const respuestas = await Promise.all(
    lotes.map(async (lote) => {
      let res = await pedirLote(lote, cookie);
      if (res.status === 401 || res.status === 403) {
        // Sesión vencida en el servidor de Provefarma: se reintenta una vez.
        cookie = await cookieSesion(true);
        res = await pedirLote(lote, cookie);
      }
      if (!res.ok) throw new Error(`Provefarma respondió HTTP ${res.status}.`);
      return (await res.json()) as { products?: ProductoSalesforce[] };
    }),
  );

  for (const { products } of respuestas) {
    for (const p of products ?? []) {
      if (p.id && p.fields) resultado.set(p.id, aStock(p.fields));
    }
  }
  return resultado;
}

function sidDe(cookie: string): string {
  const sid = cookie.match(/(?:^|; )sid=([^;]+)/)?.[1];
  if (!sid) throw new Error("Provefarma no entregó la cookie de sesión.");
  return sid;
}

async function pedirCarrito(ruta: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${REST}${ruta}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${sidDe(cookie)}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(TIMEOUT_CARRITO_MS),
    cache: "no-store",
  });
}

async function mensajeError(res: Response): Promise<string> {
  const texto = await res.text().catch(() => "");
  try {
    const datos = JSON.parse(texto) as { message?: string }[] | { message?: string };
    const mensaje = Array.isArray(datos) ? datos[0]?.message : datos.message;
    if (mensaje) return mensaje.slice(0, 200);
  } catch {}
  return `HTTP ${res.status}`;
}

async function itemsEnCarrito(cookie: string): Promise<Map<string, string>> {
  const items = new Map<string, string>();
  let pagina: string | null = null;
  for (let i = 0; i < 20; i++) {
    const res = await pedirCarrito(
      `/carts/current/cart-items?pageSize=100${pagina ? `&pageToken=${encodeURIComponent(pagina)}` : ""}`,
      cookie,
    );
    if (!res.ok) throw new Error(`Provefarma (carrito): ${await mensajeError(res)}`);
    const datos = (await res.json()) as {
      cartItems?: { cartItem?: { cartItemId?: string; productId?: string } }[];
      nextPageToken?: string | null;
    };
    for (const { cartItem } of datos.cartItems ?? []) {
      if (cartItem?.productId && cartItem.cartItemId) items.set(cartItem.productId, cartItem.cartItemId);
    }
    pagina = datos.nextPageToken ?? null;
    if (!pagina) break;
  }
  return items;
}

export async function agregarAlCarritoProvefarma(
  lineas: { productId: string; cantidad: number }[],
): Promise<Map<string, { ok: boolean; cantidad?: number; mensaje?: string }>> {
  const resultado = new Map<string, { ok: boolean; cantidad?: number; mensaje?: string }>();
  if (lineas.length === 0) return resultado;

  let cookie = await cookieSesion();
  let existentes: Map<string, string>;
  try {
    existentes = await itemsEnCarrito(cookie);
  } catch {
    cookie = await cookieSesion(true);
    existentes = await itemsEnCarrito(cookie);
  }

  for (const { productId, cantidad } of lineas) {
    const cartItemId = existentes.get(productId);
    const res = cartItemId
      ? await pedirCarrito(`/carts/current/cart-items/${encodeURIComponent(cartItemId)}`, cookie, {
          method: "PATCH",
          body: JSON.stringify({ quantity: String(cantidad) }),
        })
      : await pedirCarrito("/carts/current/cart-items", cookie, {
          method: "POST",
          body: JSON.stringify({ productId, quantity: String(cantidad), type: "Product" }),
        });
    if (res.ok) {
      const item = (await res.json().catch(() => ({}))) as { quantity?: string | number };
      const final = Number(item.quantity);
      resultado.set(productId, { ok: true, cantidad: Number.isFinite(final) ? final : cantidad });
    } else {
      resultado.set(productId, { ok: false, mensaje: await mensajeError(res) });
    }
  }
  return resultado;
}
