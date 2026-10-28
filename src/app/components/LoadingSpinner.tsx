/**
 * Componente: LoadingSpinner
 * Indicador visual de carga para mientras se ejecuta la búsqueda.
 */

interface LoadingSpinnerProps {
  message?: string;
}

export function LoadingSpinner({ message = "Buscando precios…" }: LoadingSpinnerProps) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-4 text-slate-500">
      {/* Spinner animado */}
      <div
        className="w-10 h-10 border-4 border-slate-200 border-t-emerald-500 rounded-full animate-spin"
        role="status"
        aria-label="Cargando"
      />
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}
