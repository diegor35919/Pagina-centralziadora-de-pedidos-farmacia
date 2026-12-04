/**
 * Cliente Supabase para Server Components y Server Actions.
 *
 * Usa la clave PÚBLICA + la sesión del usuario (cookies). El acceso a los datos
 * lo controla RLS (ver sql/migrations/003_auth_usuarios_farmacia.sql): solo los
 * usuarios en la tabla usuarios_farmacia pueden leer el catálogo.
 * La clave service_role NO debe usarse en el frontend.
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";

export function supabaseUrl(): string {
  return process.env.NEXT_PUBLIC_SUPABASE_URL!;
}

export function supabasePublicKey(): string {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();

  return createServerClient(supabaseUrl(), supabasePublicKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // En Server Components no se pueden escribir cookies; el proxy refresca la sesión.
        }
      },
    },
  });
}

/**
 * Usuario autenticado y autorizado, o el motivo por el que no lo está.
 * Las Server Actions se pueden invocar directamente, así que cada una debe
 * llamar a esto (el proxy no basta como barrera de seguridad).
 */
export async function obtenerUsuarioAutorizado(): Promise<
  | {
      ok: true;
      supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>;
      email: string;
      userId: string;
      esAdmin: boolean;
    }
  | { ok: false; error: string }
> {
  // La validación de sesión debe ocurrir en cada request (nunca prerenderizada ni
  // cacheada): además, Supabase usa Date.now() para revisar si el token expiró,
  // lo que Cache Components no permite durante el prerender.
  await connection();

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { ok: false, error: "Tu sesión expiró. Vuelve a iniciar sesión." };
  }

  const { data: fila } = await supabase
    .from("usuarios_farmacia")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!fila) {
    return {
      ok: false,
      error:
        "Tu cuenta no está autorizada para usar el cotizador. Pide acceso al administrador.",
    };
  }

  return {
    ok: true,
    supabase,
    email: user.email ?? "",
    userId: user.id,
    esAdmin: (fila as { rol?: string }).rol === "admin",
  };
}
