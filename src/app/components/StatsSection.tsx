/**
 * Componente: StatsSection
 * Server Component que carga y muestra estadísticas del catálogo.
 * Diseñado para ser usado dentro de un <Suspense> en la página principal.
 */

import { obtenerEstadisticas } from "@/app/actions";
import { StatsBar } from "@/app/components/StatsBar";

export async function StatsSection() {
  const statsResponse = await obtenerEstadisticas();
  const stats = statsResponse.success ? (statsResponse.data ?? null) : null;
  return <StatsBar stats={stats} />;
}
