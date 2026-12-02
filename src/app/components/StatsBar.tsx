/**
 * Componente: StatsBar
 * Muestra estadísticas generales del catálogo (productos, proveedores, última actualización).
 * Es un Server Component que recibe los datos como props.
 */

import { parseFechaUTC } from "@/lib/fechas";
import type { EstadisticasCatalogo } from "@/app/actions";

interface StatsBarProps {
  stats: EstadisticasCatalogo | null;
}

function formatFechaCorta(iso: string | null): string {
  if (!iso) return "Sin datos";
  try {
    return new Intl.DateTimeFormat("es-CL", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/Santiago",
    }).format(parseFechaUTC(iso));
  } catch {
    return iso;
  }
}

export function StatsBar({ stats }: StatsBarProps) {
  if (!stats) return null;

  const items = [
    {
      label: "Productos en catálogo",
      value: stats.total_productos.toLocaleString("es-CL"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
        </svg>
      ),
    },
    {
      label: "Proveedores activos",
      value: stats.total_proveedores.toLocaleString("es-CL"),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
        </svg>
      ),
    },
    {
      label: "Última actualización",
      value: formatFechaCorta(stats.ultima_actualizacion),
      icon: (
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full max-w-2xl mx-auto">
      {items.map((item) => (
        <div
          key={item.label}
          className="flex items-center gap-3 bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm"
        >
          <span className="text-emerald-600 shrink-0">{item.icon}</span>
          <div className="min-w-0">
            <p className="text-xs text-slate-500 truncate">{item.label}</p>
            <p className="text-sm font-bold text-slate-800 truncate">{item.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
