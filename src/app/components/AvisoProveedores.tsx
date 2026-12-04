import { connection } from "next/server";
import { obtenerEstadoProveedores } from "@/app/actions";
import { proveedorAtrasadoSegun } from "@/lib/actualizacion";
import { parseFechaUTC } from "@/lib/fechas";
import { formatFechaCompleta, formatHace } from "@/lib/formato";

export async function AvisoProveedores() {
  await connection();
  const res = await obtenerEstadoProveedores();
  if (!res.success || !res.data) return null;
  const ahora = new Date();
  const atrasados = res.data.filter(
    (p) =>
      p.productos > 0 &&
      proveedorAtrasadoSegun(
        p.nombre,
        p.ultima_actualizacion ? parseFechaUTC(p.ultima_actualizacion) : null,
        ahora
      )
  );
  if (atrasados.length === 0) return null;

  return (
    <div role="status" className="w-full border-b border-amber-200 bg-amber-50">
      <div className="max-w-5xl mx-auto px-4 py-2 text-sm text-amber-900">
        <span className="font-semibold">⚠ Precios posiblemente desactualizados:</span>{" "}
        {atrasados.map((p, i) => (
          <span key={p.id_proveedor}>
            {i > 0 && ", "}
            <span
              className="font-semibold"
              title={p.ultima_actualizacion ? formatFechaCompleta(p.ultima_actualizacion) : undefined}
            >
              {p.nombre}
            </span>{" "}
            ({p.ultima_actualizacion ? `actualizado ${formatHace(p.ultima_actualizacion)}` : "sin fecha"})
          </span>
        ))}
        . Verifica en el portal antes de pedir.
      </div>
    </div>
  );
}
