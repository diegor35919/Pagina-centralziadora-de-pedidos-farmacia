/**
 * Página principal — Cotizador B2B para Farmacia
 *
 * Server Component raíz. Las estadísticas se cargan en un Suspense para
 * no bloquear el renderizado de la página principal.
 */

import { Suspense } from "react";
import { StatsSection } from "@/app/components/StatsSection";
import { CotizadorClient } from "@/app/components/CotizadorClient";
import { buscarProductos } from "@/app/actions";
import { cerrarSesion } from "@/app/auth-actions";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";
import type { ResultadoBusqueda } from "@/types";

// Placeholder mientras cargan las estadísticas
function StatsLoading() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl mx-auto animate-pulse">
      {[1, 2, 3].map((i) => (
        <div key={i} className="h-16 bg-slate-200 rounded-xl" />
      ))}
    </div>
  );
}

// Componente que resuelve searchParams de forma asíncrona dentro de Suspense
async function CotizadorSearchSection({
  searchParamsPromise,
}: {
  searchParamsPromise?: Promise<{
    [key: string]: string | string[] | undefined;
  }>;
}) {
  const searchParams = searchParamsPromise
    ? await searchParamsPromise
    : undefined;
  const rawTerm = searchParams?.termino;
  const termino = typeof rawTerm === "string" ? rawTerm.trim() : "";

  let initialResults: ResultadoBusqueda | null = null;
  let initialError: string | null = null;

  if (termino && termino.length >= 2) {
    const res = await buscarProductos(termino);
    if (res.success && res.data) {
      initialResults = res.data;
    } else {
      initialError = res.error || "No se encontraron resultados.";
    }
  }

  return (
    <CotizadorClient
      key={termino}
      initialTerm={termino}
      initialResults={initialResults}
      initialError={initialError}
    />
  );
}

interface PageProps {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}

function BotonSalir() {
  return (
    <form action={cerrarSesion}>
      <button
        type="submit"
        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
      >
        Cerrar sesión
      </button>
    </form>
  );
}

/** Correo del usuario conectado (depende de la sesión: se resuelve por request). */
async function UsuarioActual() {
  const auth = await obtenerUsuarioAutorizado();
  if (!auth.ok) return null;
  return (
    <span className="hidden sm:inline text-xs text-slate-500 truncate max-w-[14rem]">
      {auth.email}
    </span>
  );
}

/**
 * Contenido protegido: solo se muestra a usuarios autorizados. Va dentro de
 * Suspense porque lee la sesión (cookies) en cada request.
 */
async function ContenidoProtegido({
  searchParams,
}: {
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const auth = await obtenerUsuarioAutorizado();

  if (!auth.ok) {
    return (
      <main className="flex-1 w-full max-w-md mx-auto px-4 py-16 text-center flex flex-col gap-3">
        <h2 className="text-xl font-bold text-slate-900">Acceso pendiente</h2>
        <p className="text-slate-600">{auth.error}</p>
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 flex flex-col gap-8">
      {/* Hero */}
      <section className="text-center flex flex-col items-center gap-2">
        <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
          Compara precios <span className="text-emerald-600">al instante</span>
        </h2>
        <p className="text-slate-500 max-w-xl text-base">
          Busca medicamentos por nombre comercial o código EAN y encuentra el
          proveedor con el precio más bajo en tiempo real.
        </p>
      </section>

      {/* Stats del catálogo — cargadas en paralelo sin bloquear */}
      <Suspense fallback={<StatsLoading />}>
        <StatsSection />
      </Suspense>

      {/* Separador */}
      <div className="border-t border-slate-200" />

      {/* Cotizador interactivo (Client Component con SSR streamed) */}
      <section className="flex flex-col gap-4">
        <Suspense fallback={<CotizadorClient initialTerm="" />}>
          <CotizadorSearchSection searchParamsPromise={searchParams} />
        </Suspense>
      </section>
    </main>
  );
}

export default function HomePage({ searchParams }: PageProps) {
  return (
    <div className="flex flex-col min-h-screen">
      {/* ─── Header ─── */}
      <header className="w-full bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Logo */}
            <div className="w-9 h-9 bg-emerald-600 rounded-xl flex items-center justify-center shadow">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                className="w-5 h-5 text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"
                />
              </svg>
            </div>

            {/* Título */}
            <div>
              <h1 className="text-lg font-bold text-slate-900 leading-tight">
                Cotizador B2B
              </h1>
              <p className="text-xs text-slate-500 leading-tight">
                Farmacia — Comparador de precios
              </p>
            </div>
          </div>

          {/* Usuario y salida */}
          <div className="flex items-center gap-3">
            <Suspense fallback={null}>
              <UsuarioActual />
            </Suspense>
            <BotonSalir />
          </div>
        </div>
      </header>

      <Suspense fallback={<div className="flex-1" />}>
        <ContenidoProtegido searchParams={searchParams} />
      </Suspense>

      {/* ─── Footer ─── */}
      <footer className="w-full border-t border-slate-200 bg-white">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
          <p>
            Cotizador B2B para Farmacia — Sistema interno de comparación de
            precios.
          </p>
          <p>
            Precios actualizados vía ETL automático · Powered by{" "}
            <span className="font-semibold text-slate-500">Supabase</span>
          </p>
        </div>
      </footer>
    </div>
  );
}
