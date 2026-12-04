"use client";

import { useEffect, useState, useTransition } from "react";
import {
  actualizarUsuario,
  cancelarInvitacion,
  darAcceso,
  eliminarCondicion,
  guardarCondicion,
  obtenerAdministracion,
  quitarAcceso,
  type DatosAdministracion,
  type ProveedorConCondicion,
  type UsuarioFarmacia,
} from "@/app/admin-actions";
import { formatFechaCompleta, formatHace } from "@/lib/formato";

type Mensaje = { ok: boolean; texto: string } | null;

function Aviso({ mensaje }: { mensaje: Mensaje }) {
  if (!mensaje) return null;
  return (
    <p
      className={`rounded-lg border px-3 py-2 text-sm ${
        mensaje.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"
      }`}
    >
      {mensaje.texto}
    </p>
  );
}

function SelectorRol({
  valor,
  onCambiar,
  deshabilitado,
}: {
  valor: string;
  onCambiar: (rol: string) => void;
  deshabilitado?: boolean;
}) {
  return (
    <select
      aria-label="Rol"
      value={valor}
      disabled={deshabilitado}
      onChange={(e) => onCambiar(e.target.value)}
      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
    >
      <option value="usuario">Usuario</option>
      <option value="admin">Administrador</option>
    </select>
  );
}

function FilaUsuario({
  usuario,
  ocupado,
  onGuardar,
  onQuitar,
}: {
  usuario: UsuarioFarmacia;
  ocupado: boolean;
  onGuardar: (nombre: string, rol: string) => void;
  onQuitar: () => void;
}) {
  const [nombre, setNombre] = useState(usuario.nombre ?? "");
  const [rol, setRol] = useState<string>(usuario.rol);
  const [confirmando, setConfirmando] = useState(false);
  const cambiado = nombre.trim() !== (usuario.nombre ?? "") || rol !== usuario.rol;

  return (
    <li className="flex flex-col gap-2 px-4 py-3 text-sm md:flex-row md:items-center md:gap-3">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-900 break-all">
          {usuario.email}
          {usuario.soy_yo && <span className="ml-2 text-xs font-semibold text-emerald-700">(tú)</span>}
        </p>
        <p className="text-xs text-slate-500">
          {usuario.ultimo_ingreso
            ? `Último ingreso ${formatHace(usuario.ultimo_ingreso)}`
            : "Todavía no ha iniciado sesión"}
        </p>
      </div>
      <input
        aria-label={`Nombre de ${usuario.email}`}
        value={nombre}
        placeholder="Nombre"
        maxLength={100}
        onChange={(e) => setNombre(e.target.value)}
        className="w-full rounded-lg border border-slate-300 px-2 py-1 md:w-44"
      />
      <SelectorRol valor={rol} onCambiar={setRol} deshabilitado={ocupado} />
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => onGuardar(nombre, rol)}
          disabled={!cambiado || ocupado}
          className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
        >
          Guardar
        </button>
        {!usuario.soy_yo &&
          (confirmando ? (
            <>
              <button
                type="button"
                onClick={onQuitar}
                disabled={ocupado}
                className="rounded-lg bg-red-600 px-3 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                Sí, quitar
              </button>
              <button
                type="button"
                onClick={() => setConfirmando(false)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancelar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmando(true)}
              disabled={ocupado}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Quitar acceso
            </button>
          ))}
      </div>
    </li>
  );
}

function aNumero(texto: string): number | null {
  const limpio = texto.replace(/[$.\s]/g, "").replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

function FilaCondicion({
  proveedor,
  ocupado,
  onGuardar,
  onEliminar,
}: {
  proveedor: ProveedorConCondicion;
  ocupado: boolean;
  onGuardar: (costo: number, gratis: number | null, minimo: number) => void;
  onEliminar: () => void;
}) {
  const c = proveedor.condicion;
  const [costo, setCosto] = useState(c ? String(c.costo_despacho) : "");
  const [gratis, setGratis] = useState(c?.despacho_gratis_desde != null ? String(c.despacho_gratis_desde) : "");
  const [minimo, setMinimo] = useState(c ? String(c.pedido_minimo) : "");

  const nCosto = aNumero(costo) ?? 0;
  const nGratis = aNumero(gratis);
  const nMinimo = aNumero(minimo) ?? 0;
  const valido = !Number.isNaN(nCosto) && !Number.isNaN(nMinimo) && (nGratis === null || !Number.isNaN(nGratis));

  const campo = (valor: string, setValor: (v: string) => void, etiqueta: string, ayuda: string) => (
    <label className="flex flex-col gap-1 text-xs text-slate-600">
      {etiqueta}
      <input
        inputMode="numeric"
        value={valor}
        placeholder={ayuda}
        onChange={(e) => setValor(e.target.value)}
        className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-sm text-slate-900"
      />
    </label>
  );

  return (
    <li className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-end">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-slate-900">{proveedor.nombre}</p>
        <p className="text-xs text-slate-500">{c ? "Configurado" : "Sin configurar: no se considera despacho"}</p>
      </div>
      {campo(costo, setCosto, "Costo de despacho", "Ej: 3000")}
      {campo(gratis, setGratis, "Gratis desde (opcional)", "Ej: 50000")}
      {campo(minimo, setMinimo, "Pedido mínimo", "Ej: 0")}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!valido || ocupado}
          onClick={() => onGuardar(nCosto, nGratis, nMinimo)}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
        >
          Guardar
        </button>
        {c && (
          <button
            type="button"
            disabled={ocupado}
            onClick={onEliminar}
            className="rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
          >
            Quitar
          </button>
        )}
      </div>
    </li>
  );
}

export function AdminClient({ inicial }: { inicial: DatosAdministracion }) {
  const [datos, setDatos] = useState(inicial);
  const [version, setVersion] = useState(0);
  const [mensaje, setMensaje] = useState<Mensaje>(null);
  const [email, setEmail] = useState("");
  const [nombre, setNombre] = useState("");
  const [rol, setRol] = useState("usuario");
  const [ocupado, startTransition] = useTransition();

  useEffect(() => {
    let activo = true;
    obtenerAdministracion()
      .then((res) => {
        if (activo && res.success && res.data) setDatos(res.data);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [version]);

  function ejecutar(accion: () => Promise<{ success: boolean; error?: string }>, exito: string) {
    setMensaje(null);
    startTransition(async () => {
      const res = await accion().catch(() => null);
      setMensaje(res?.success ? { ok: true, texto: exito } : { ok: false, texto: res?.error ?? "No se pudo guardar." });
      setVersion((v) => v + 1);
    });
  }

  function invitar() {
    setMensaje(null);
    startTransition(async () => {
      const res = await darAcceso(email, nombre, rol).catch(() => null);
      if (!res?.success) {
        setMensaje({ ok: false, texto: res?.error ?? "No se pudo dar acceso." });
        return;
      }
      setMensaje({
        ok: true,
        texto:
          res.data === "agregado"
            ? `${email} ya tenía cuenta: ahora tiene acceso.`
            : `Invitación guardada. Crea la cuenta de ${email} en Supabase (Authentication → Users → Add user) y tendrá acceso automáticamente.`,
      });
      setEmail("");
      setNombre("");
      setRol("usuario");
      setVersion((v) => v + 1);
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <Aviso mensaje={mensaje} />

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-base font-bold text-slate-900">Usuarios con acceso</h3>
          <p className="text-xs text-slate-500">
            Los administradores pueden gestionar usuarios y las condiciones de despacho.
          </p>
        </header>
        <ul className="divide-y divide-slate-100">
          {datos.usuarios.map((u) => (
            <FilaUsuario
              key={`${u.user_id}-${u.nombre}-${u.rol}`}
              usuario={u}
              ocupado={ocupado}
              onGuardar={(n, r) => ejecutar(() => actualizarUsuario(u.user_id, n, r), "Cambios guardados.")}
              onQuitar={() => ejecutar(() => quitarAcceso(u.user_id), `Se quitó el acceso a ${u.email}.`)}
            />
          ))}
        </ul>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-base font-bold text-slate-900">Dar acceso a alguien</h3>
          <p className="text-xs text-slate-500">
            Si la persona ya tiene cuenta, el acceso es inmediato. Si no, queda invitada y obtiene acceso apenas se cree
            su cuenta en Supabase.
          </p>
        </header>
        <div className="flex flex-col gap-2 p-4 md:flex-row md:items-center">
          <input
            type="email"
            aria-label="Correo"
            placeholder="correo@ejemplo.cl"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm md:flex-1"
          />
          <input
            aria-label="Nombre"
            placeholder="Nombre (opcional)"
            value={nombre}
            maxLength={100}
            onChange={(e) => setNombre(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm md:w-48"
          />
          <SelectorRol valor={rol} onCambiar={setRol} deshabilitado={ocupado} />
          <button
            type="button"
            onClick={invitar}
            disabled={ocupado || !email.includes("@")}
            className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            Dar acceso
          </button>
        </div>
        {datos.invitaciones.length > 0 && (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {datos.invitaciones.map((i) => (
              <li key={i.email} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span>
                  <span className="font-medium text-slate-800">{i.email}</span>
                  <span className="text-xs text-slate-500">
                    {" "}
                    · {i.rol === "admin" ? "administrador" : "usuario"} · invitado el {formatFechaCompleta(i.creado_en)} ·
                    falta crear su cuenta
                  </span>
                </span>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => ejecutar(() => cancelarInvitacion(i.email), "Invitación cancelada.")}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancelar invitación
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-100 px-4 py-3">
          <h3 className="text-base font-bold text-slate-900">Despacho y pedido mínimo por proveedor</h3>
          <p className="text-xs text-slate-500">
            El pedido los usa para sumar el despacho y agrupar productos sueltos cuando el despacho cuesta más que la
            diferencia de precio. Montos en pesos.
          </p>
        </header>
        <ul className="divide-y divide-slate-100">
          {datos.proveedores.map((p) => (
            <FilaCondicion
              key={`${p.id_proveedor}-${JSON.stringify(p.condicion)}`}
              proveedor={p}
              ocupado={ocupado}
              onGuardar={(costo, gratis, minimo) =>
                ejecutar(
                  () =>
                    guardarCondicion({
                      id_proveedor: p.id_proveedor,
                      costo_despacho: costo,
                      despacho_gratis_desde: gratis,
                      pedido_minimo: minimo,
                    }),
                  `Condiciones de ${p.nombre} guardadas.`
                )
              }
              onEliminar={() => ejecutar(() => eliminarCondicion(p.id_proveedor), `Condiciones de ${p.nombre} quitadas.`)}
            />
          ))}
        </ul>
      </section>
    </div>
  );
}
