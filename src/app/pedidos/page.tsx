import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Encabezado, PiePagina } from "@/app/components/Encabezado";
import { HistorialPedidos } from "@/app/components/HistorialPedidos";
import { LoadingSpinner } from "@/app/components/LoadingSpinner";
import { listarPedidos } from "@/app/pedido-actions";

export const metadata: Metadata = {
  title: "Historial de pedidos | Cotizador B2B",
};

async function ContenidoHistorial() {
  await connection();
  const res = await listarPedidos();
  if (!res.success || !res.data) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {res.error ?? "No se pudo cargar el historial."}
      </p>
    );
  }
  return <HistorialPedidos pedidos={res.data} />;
}

export default function PaginaHistorial() {
  return (
    <div className="flex flex-col min-h-screen">
      <Encabezado />
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-8 flex flex-col gap-5">
        <div>
          <h2 className="text-2xl font-extrabold text-slate-900">Historial de pedidos</h2>
          <p className="text-sm text-slate-500">
            Pedidos marcados como hechos, con los precios y proveedores de ese momento.
          </p>
        </div>
        <Suspense fallback={<LoadingSpinner message="Cargando historial…" />}>
          <ContenidoHistorial />
        </Suspense>
      </main>
      <PiePagina />
    </div>
  );
}
