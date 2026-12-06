import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Encabezado, PiePagina } from "@/app/components/Encabezado";
import { LoadingSpinner } from "@/app/components/LoadingSpinner";
import { PedidoClient } from "@/app/components/PedidoClient";
import { obtenerPedidoBorrador } from "@/app/pedido-actions";

export const maxDuration = 60;

export const metadata: Metadata = {
  title: "Pedido | Cotizador B2B",
};

async function ContenidoPedido() {
  await connection();
  const res = await obtenerPedidoBorrador();
  if (!res.success || !res.data) {
    return (
      <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {res.error ?? "No se pudo cargar el pedido."}
      </p>
    );
  }
  return <PedidoClient inicial={res.data} />;
}

export default function PaginaPedido() {
  return (
    <div className="flex flex-col min-h-screen">
      <Encabezado />
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-8">
        <Suspense fallback={<LoadingSpinner message="Cargando pedido…" />}>
          <ContenidoPedido />
        </Suspense>
      </main>
      <PiePagina />
    </div>
  );
}
