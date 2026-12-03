import type { obtenerUsuarioAutorizado } from "@/lib/supabase/server";

export type ClienteSupabase = Extract<
  Awaited<ReturnType<typeof obtenerUsuarioAutorizado>>,
  { ok: true }
>["supabase"];

export interface ProductoEncontrado {
  barcode: string;
  nombre_comercial: string;
}

const MAX_PALABRAS = 5;

export function esEan(texto: string): boolean {
  return /^\d{8,14}$/.test(texto);
}

function escaparLike(texto: string): string {
  return texto.replace(/[\\%_]/g, (c) => `\\${c}`);
}

async function busquedaSimple(
  supabase: ClienteSupabase,
  termino: string,
  limite: number
): Promise<ProductoEncontrado[]> {
  let consulta = supabase.from("productos").select("barcode, nombre_comercial");
  for (const palabra of termino.split(" ").slice(0, MAX_PALABRAS)) {
    consulta = consulta.ilike("nombre_comercial", `%${escaparLike(palabra)}%`);
  }
  const { data, error } = await consulta.order("nombre_comercial").limit(limite);
  if (error) throw error;
  return data ?? [];
}

export async function encontrarProductos(
  supabase: ClienteSupabase,
  termino: string,
  limite: number
): Promise<{ productos: ProductoEncontrado[]; aproximado: boolean }> {
  if (esEan(termino)) {
    const { data, error } = await supabase
      .from("productos")
      .select("barcode, nombre_comercial")
      .eq("barcode", termino)
      .limit(1);
    if (error) throw error;
    return { productos: data ?? [], aproximado: false };
  }

  const { data, error } = await supabase.rpc("buscar_productos", {
    p_termino: termino,
    p_limite: limite,
  });
  if (error) {
    console.warn("[Búsqueda] buscar_productos no disponible, se usa la búsqueda simple:", error.message);
    return { productos: await busquedaSimple(supabase, termino, limite), aproximado: false };
  }
  const filas = (data ?? []) as { barcode: string; nombre_comercial: string; aproximado: boolean }[];
  return {
    productos: filas.map(({ barcode, nombre_comercial }) => ({ barcode, nombre_comercial })),
    aproximado: filas.some((f) => f.aproximado),
  };
}
