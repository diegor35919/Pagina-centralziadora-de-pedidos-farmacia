"use server";

import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type { ActionResponse, CondicionProveedor } from "@/types";

export interface UsuarioFarmacia {
  user_id: string;
  email: string;
  nombre: string | null;
  rol: "admin" | "usuario";
  creado_en: string;
  ultimo_ingreso: string | null;
  soy_yo: boolean;
}

export interface InvitacionFarmacia {
  email: string;
  nombre: string | null;
  rol: "admin" | "usuario";
  creado_en: string;
}

export interface ProveedorConCondicion {
  id_proveedor: number;
  nombre: string;
  condicion: CondicionProveedor | null;
}

export interface DatosAdministracion {
  usuarios: UsuarioFarmacia[];
  invitaciones: InvitacionFarmacia[];
  proveedores: ProveedorConCondicion[];
}

const MENSAJES: Record<string, string> = {
  solo_admin: "Solo un administrador puede hacer esto.",
  ultimo_admin: "Debe quedar al menos un administrador.",
  no_a_si_mismo: "No puedes quitarte el acceso a ti mismo.",
  datos_invalidos: "Revisa el correo y el rol.",
};
const ERROR_GENERICO = "No se pudo guardar el cambio. Intenta nuevamente.";

function mensajeDeError(err: unknown): string {
  const texto = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : "";
  const clave = Object.keys(MENSAJES).find((k) => texto.includes(k));
  return clave ? MENSAJES[clave] : ERROR_GENERICO;
}

async function autorizarAdmin() {
  const auth = await obtenerUsuarioAutorizado();
  if (!auth.ok) return { ok: false as const, error: auth.error };
  if (!auth.esAdmin) return { ok: false as const, error: MENSAJES.solo_admin };
  return auth;
}

function rolValido(rol: unknown): rol is "admin" | "usuario" {
  return rol === "admin" || rol === "usuario";
}

function textoCorto(texto: unknown, max: number): string {
  return typeof texto === "string" ? texto.trim().slice(0, max) : "";
}

function montoValido(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor) && valor >= 0 && valor <= 100_000_000;
}

export async function obtenerAdministracion(): Promise<ActionResponse<DatosAdministracion>> {
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { supabase } = auth;
    const [usuarios, invitaciones, proveedores, condiciones] = await Promise.all([
      supabase.rpc("listar_usuarios_farmacia"),
      supabase.rpc("listar_invitaciones_farmacia"),
      supabase.from("proveedores").select("id_proveedor, nombre").order("id_proveedor"),
      supabase.from("proveedor_condiciones").select("id_proveedor, costo_despacho, despacho_gratis_desde, pedido_minimo"),
    ]);
    for (const r of [usuarios, invitaciones, proveedores, condiciones]) {
      if (r.error) throw r.error;
    }
    const porProveedor = new Map(
      (condiciones.data ?? []).map((c) => [
        c.id_proveedor as number,
        {
          id_proveedor: c.id_proveedor as number,
          costo_despacho: Number(c.costo_despacho),
          despacho_gratis_desde: c.despacho_gratis_desde === null ? null : Number(c.despacho_gratis_desde),
          pedido_minimo: Number(c.pedido_minimo),
        },
      ])
    );
    return {
      success: true,
      data: {
        usuarios: (usuarios.data ?? []) as UsuarioFarmacia[],
        invitaciones: (invitaciones.data ?? []) as InvitacionFarmacia[],
        proveedores: (proveedores.data ?? []).map((p) => ({
          id_proveedor: p.id_proveedor,
          nombre: p.nombre,
          condicion: porProveedor.get(p.id_proveedor) ?? null,
        })),
      },
    };
  } catch (err) {
    console.error("[Admin] Error leyendo la administración:", err);
    return { success: false, error: "No se pudo cargar la administración. ¿Se ejecutó la migración 009?" };
  }
}

export async function darAcceso(email: string, nombre: string, rol: string): Promise<ActionResponse<"agregado" | "invitado">> {
  const correo = textoCorto(email, 255).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo) || !rolValido(rol)) {
    return { success: false, error: MENSAJES.datos_invalidos };
  }
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { data, error } = await auth.supabase.rpc("dar_acceso_farmacia", {
      p_email: correo,
      p_nombre: textoCorto(nombre, 100),
      p_rol: rol,
    });
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: data === "agregado" ? "agregado" : "invitado" };
  } catch (err) {
    console.error("[Admin] Error dando acceso:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function actualizarUsuario(userId: string, nombre: string, rol: string): Promise<ActionResponse<null>> {
  if (typeof userId !== "string" || !/^[0-9a-f-]{36}$/i.test(userId) || !rolValido(rol)) {
    return { success: false, error: MENSAJES.datos_invalidos };
  }
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("actualizar_usuario_farmacia", {
      p_user_id: userId,
      p_nombre: textoCorto(nombre, 100),
      p_rol: rol,
    });
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: null };
  } catch (err) {
    console.error("[Admin] Error actualizando usuario:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function quitarAcceso(userId: string): Promise<ActionResponse<null>> {
  if (typeof userId !== "string" || !/^[0-9a-f-]{36}$/i.test(userId)) {
    return { success: false, error: MENSAJES.datos_invalidos };
  }
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("quitar_acceso_farmacia", { p_user_id: userId });
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: null };
  } catch (err) {
    console.error("[Admin] Error quitando acceso:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function cancelarInvitacion(email: string): Promise<ActionResponse<null>> {
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.rpc("cancelar_invitacion_farmacia", { p_email: textoCorto(email, 255) });
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: null };
  } catch (err) {
    console.error("[Admin] Error cancelando invitación:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function guardarCondicion(condicion: CondicionProveedor): Promise<ActionResponse<null>> {
  if (
    !Number.isInteger(condicion?.id_proveedor) ||
    !montoValido(condicion.costo_despacho) ||
    !montoValido(condicion.pedido_minimo) ||
    (condicion.despacho_gratis_desde !== null && !montoValido(condicion.despacho_gratis_desde))
  ) {
    return { success: false, error: "Revisa los montos: deben ser números positivos." };
  }
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.from("proveedor_condiciones").upsert({
      id_proveedor: condicion.id_proveedor,
      costo_despacho: condicion.costo_despacho,
      despacho_gratis_desde: condicion.despacho_gratis_desde,
      pedido_minimo: condicion.pedido_minimo,
      actualizado_por: auth.userId,
      actualizado_en: new Date().toISOString(),
    });
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: null };
  } catch (err) {
    console.error("[Admin] Error guardando condición:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}

export async function eliminarCondicion(idProveedor: number): Promise<ActionResponse<null>> {
  if (!Number.isInteger(idProveedor)) return { success: false, error: ERROR_GENERICO };
  try {
    const auth = await autorizarAdmin();
    if (!auth.ok) return { success: false, error: auth.error };
    const { error } = await auth.supabase.from("proveedor_condiciones").delete().eq("id_proveedor", idProveedor);
    if (error) return { success: false, error: mensajeDeError(error) };
    return { success: true, data: null };
  } catch (err) {
    console.error("[Admin] Error eliminando condición:", err);
    return { success: false, error: ERROR_GENERICO };
  }
}
