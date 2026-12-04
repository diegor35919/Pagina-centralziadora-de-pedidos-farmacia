import Link from "next/link";
import { Suspense } from "react";
import { cerrarSesion } from "@/app/auth-actions";
import { AvisoProveedores } from "@/app/components/AvisoProveedores";
import { ContadorPedido } from "@/app/components/ContadorPedido";
import { obtenerUsuarioAutorizado } from "@/lib/supabase/server";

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

async function UsuarioActual() {
  const auth = await obtenerUsuarioAutorizado();
  if (!auth.ok) return null;
  return (
    <span className="hidden md:inline text-xs text-slate-500 truncate max-w-[14rem]">
      {auth.email}
    </span>
  );
}

async function EnlaceAdmin() {
  const auth = await obtenerUsuarioAutorizado();
  if (!auth.ok || !auth.esAdmin) return null;
  return (
    <Link
      href="/admin"
      className="hidden sm:inline rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
    >
      Administración
    </Link>
  );
}

export function Encabezado() {
  return (
    <>
      <header className="w-full bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 shrink-0 bg-emerald-600 rounded-xl flex items-center justify-center shadow">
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
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-slate-900 leading-tight">
                Cotizador B2B
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 leading-tight">
                Farmacia — Comparador de precios
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Suspense fallback={null}>
              <UsuarioActual />
            </Suspense>
            <Suspense fallback={null}>
              <EnlaceAdmin />
            </Suspense>
            <Link
              href="/pedidos"
              className="hidden sm:inline rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Historial
            </Link>
            <ContadorPedido />
            <BotonSalir />
          </div>
        </div>
      </header>
      <Suspense fallback={null}>
        <AvisoProveedores />
      </Suspense>
    </>
  );
}

export function PiePagina() {
  return (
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
  );
}
