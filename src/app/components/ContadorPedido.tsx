"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { contarPedido } from "@/app/pedido-actions";

export const EVENTO_PEDIDO = "pedido:cambio";

export function avisarCambioPedido() {
  window.dispatchEvent(new Event(EVENTO_PEDIDO));
}

export function ContadorPedido() {
  const [cantidad, setCantidad] = useState<number | null>(null);

  useEffect(() => {
    let activo = true;
    const actualizar = () => {
      contarPedido()
        .then((res) => {
          if (activo && res.success) setCantidad(res.data ?? 0);
        })
        .catch(() => {});
    };
    actualizar();
    window.addEventListener(EVENTO_PEDIDO, actualizar);
    window.addEventListener("focus", actualizar);
    return () => {
      activo = false;
      window.removeEventListener(EVENTO_PEDIDO, actualizar);
      window.removeEventListener("focus", actualizar);
    };
  }, []);

  return (
    <Link
      href="/pedido"
      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 transition-colors"
    >
      <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
        />
      </svg>
      Pedido
      {cantidad !== null && cantidad > 0 && (
        <span className="rounded-full bg-white/25 px-1.5 text-[11px]">{cantidad}</span>
      )}
    </Link>
  );
}
