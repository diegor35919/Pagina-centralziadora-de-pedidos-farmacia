import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { obtenerAdministracion } from "@/app/admin-actions";
import { AdminClient } from "@/app/components/AdminClient";
import { Encabezado, PiePagina } from "@/app/components/Encabezado";
import { LoadingSpinner } from "@/app/components/LoadingSpinner";

export const metadata: Metadata = {
  title: "Administración | Cotizador B2B",
};

async function ContenidoAdmin() {
  await connection();
  const res = await obtenerAdministracion();
  if (!res.success || !res.data) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {res.error ?? "No se pudo cargar la administración."}
      </p>
    );
  }
  return <AdminClient inicial={res.data} />;
}

export default function PaginaAdmin() {
  return (
    <div className="flex flex-col min-h-screen">
      <Encabezado />
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 flex flex-col gap-5">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Administración</h2>
          <p className="text-sm text-slate-500">Usuarios con acceso y condiciones de despacho de cada proveedor.</p>
        </div>
        <Suspense fallback={<LoadingSpinner message="Cargando…" />}>
          <ContenidoAdmin />
        </Suspense>
      </main>
      <PiePagina />
    </div>
  );
}
