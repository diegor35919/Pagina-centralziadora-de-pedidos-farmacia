"use client";
/**
 * Componente: SearchBar
 * Campo de búsqueda por texto o código EAN con soporte de teclado (Enter).
 */

import { useRef } from "react";

interface SearchBarProps {
  onBuscar: (termino: string) => void;
  isLoading: boolean;
  initialValue?: string;
}

export function SearchBar({ onBuscar, isLoading, initialValue = "" }: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const value = inputRef.current?.value.trim() ?? "";
    if (value) onBuscar(value);
  }

  return (
    <form
      method="GET"
      action="/"
      onSubmit={handleSubmit}
      className="flex flex-col sm:flex-row gap-3 w-full max-w-2xl mx-auto"
      role="search"
    >
      {/* Input principal */}
      <div className="relative flex-1">
        {/* Ícono de lupa */}
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z"
            />
          </svg>
        </span>

        {/* Ícono de barcode (decorativo) */}
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-300 pointer-events-none">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            className="w-5 h-5"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 5h2M3 12h2M3 19h2M19 5h2M19 12h2M19 19h2M7 5v14M10 5v14M14 5v14M17 5v14"
            />
          </svg>
        </span>

        <input
          ref={inputRef}
          type="text"
          name="termino"
          defaultValue={initialValue}
          placeholder="Nombre del medicamento o código EAN…"
          disabled={isLoading}
          autoComplete="off"
          className={[
            "w-full pl-10 pr-10 py-3 rounded-xl border-2 text-slate-800",
            "placeholder:text-slate-400 bg-white shadow-sm",
            "focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:border-emerald-400",
            "transition-all duration-200",
            isLoading
              ? "border-slate-200 bg-slate-50 cursor-not-allowed"
              : "border-slate-200 hover:border-slate-300",
          ].join(" ")}
        />
      </div>

      {/* Botón de búsqueda */}
      <button
        type="submit"
        disabled={isLoading}
        className={[
          "px-6 py-3 rounded-xl font-semibold text-white",
          "transition-all duration-200 shadow-sm",
          "focus:outline-none focus:ring-2 focus:ring-emerald-400 focus:ring-offset-2",
          isLoading
            ? "bg-emerald-300 cursor-not-allowed"
            : "bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98]",
        ].join(" ")}
      >
        {isLoading ? (
          <span className="flex items-center gap-2">
            <svg
              className="w-4 h-4 animate-spin"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8v8H4z"
              />
            </svg>
            Buscando…
          </span>
        ) : (
          "Buscar"
        )}
      </button>
    </form>
  );
}
