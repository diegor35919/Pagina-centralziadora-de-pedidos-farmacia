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
import { Encabezado, PiePagina } from "@/app/components/Encabezado";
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
      <Encabezado />

      <Suspense fallback={<div className="flex-1" />}>
        <ContenidoProtegido searchParams={searchParams} />
      </Suspense>

      <PiePagina />
    </div>
  );
}
