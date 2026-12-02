"use client";
/**
 * Componente: CotizadorClient
 * Componente cliente que orquesta el estado de búsqueda.
 * Conecta SearchBar + LoadingSpinner + ResultsTable usando useTransition.
 */

import { useEffect, useState, useTransition } from "react";
import { buscarProductos, verificarStockEnVivo } from "@/app/actions";
import { SearchBar } from "@/app/components/SearchBar";
import { ResultsTable } from "@/app/components/ResultsTable";
import { LoadingSpinner } from "@/app/components/LoadingSpinner";
import type { ResultadoBusqueda, ResultadoStockEnVivo } from "@/types";

/** Proveedor cuyo stock se consulta en vivo al mostrar resultados. */
const PROVEEDOR_EN_VIVO = "Provefarma";

interface ConsultaEnVivo {
  /** Resultado de búsqueda al que corresponde (para descartar respuestas viejas). */
  para: ResultadoBusqueda;
  data: ResultadoStockEnVivo | null;
  aviso: string | null;
}

/** Muestra los resultados y, en paralelo, verifica el stock en vivo. */
function ResultadosConStockEnVivo({
  resultado,
  termino,
}: {
  resultado: ResultadoBusqueda;
  termino: string;
}) {
  const [consulta, setConsulta] = useState<ConsultaEnVivo | null>(null);
  const barcodes = resultado.productos
    .filter((p) => p.ofertas.some((o) => o.nombre_proveedor === PROVEEDOR_EN_VIVO))
    .map((p) => p.barcode);
  const hayQueVerificar = barcodes.length > 0;
  const clave = barcodes.join(",");

  useEffect(() => {
    if (!clave) return;
    let cancelado = false;
    verificarStockEnVivo(clave.split(","))
      .then((res) => {
        if (!cancelado) {
          setConsulta({
            para: resultado,
            data: res.data ?? null,
            aviso: res.success ? (res.data?.aviso ?? null) : (res.error ?? "No se pudo consultar el stock en vivo."),
          });
        }
      })
      .catch(() => {
        if (!cancelado) {
          setConsulta({
            para: resultado,
            data: null,
            aviso: "No se pudo contactar al servidor para consultar el stock en vivo.",
          });
        }
      });
    return () => {
      cancelado = true;
    };
  }, [clave, resultado]);

  const actual = consulta?.para === resultado ? consulta : null;

  return (
    <ResultsTable
      productos={resultado.productos}
      truncado={resultado.truncado}
      terminoBuscado={termino}
      enVivo={actual?.data}
      verificando={hayQueVerificar && !actual ? PROVEEDOR_EN_VIVO : null}
      avisoEnVivo={actual?.aviso ?? null}
    />
  );
}

type UIState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "success"; resultado: ResultadoBusqueda; termino: string }
  | { status: "error"; message: string };

interface CotizadorClientProps {
  initialTerm?: string;
  initialResults?: ResultadoBusqueda | null;
  initialError?: string | null;
}

export function CotizadorClient({
  initialTerm = "",
  initialResults = null,
  initialError = null,
}: CotizadorClientProps) {
  const [state, setState] = useState<UIState>(() => {
    if (initialError) {
      return { status: "error", message: initialError };
    }
    if (initialResults !== null) {
      return { status: "success", resultado: initialResults, termino: initialTerm };
    }
    return { status: "idle" };
  });
  const [isPending, startTransition] = useTransition();

  async function handleBuscar(termino: string) {
    setState({ status: "loading" });

    if (typeof window !== "undefined") {
      const url = termino ? `/?termino=${encodeURIComponent(termino)}` : "/";
      window.history.pushState(null, "", url);
    }

    startTransition(async () => {
      const response = await buscarProductos(termino);

      if (!response.success || !response.data) {
        setState({
          status: "error",
          message: response.error ?? "Error desconocido al buscar.",
        });
        return;
      }

      setState({
        status: "success",
        resultado: response.data,
        termino,
      });
    });
  }

  const isLoading = state.status === "loading" || isPending;

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* Buscador */}
      <SearchBar
        onBuscar={handleBuscar}
        isLoading={isLoading}
        initialValue={initialTerm}
      />

      {/* Estados de la UI */}
      {isLoading && <LoadingSpinner message="Consultando precios en proveedores…" />}

      {state.status === "error" && (
        <div className="flex items-start gap-3 bg-red-50 border border-red-200 text-red-700 rounded-xl px-4 py-3 text-sm">
          <svg className="w-5 h-5 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
          </svg>
          <div>
            <p className="font-semibold">Error en la búsqueda</p>
            <p>{state.message}</p>
          </div>
        </div>
      )}

      {state.status === "success" && !isPending && (
        <ResultadosConStockEnVivo resultado={state.resultado} termino={state.termino} />
      )}

      {state.status === "idle" && (
        <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-16 h-16 opacity-20"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
          <p className="text-sm text-center max-w-xs">
            Ingresa el nombre de un medicamento o su código EAN para comparar precios entre proveedores.
          </p>
        </div>
      )}
    </div>
  );
}
