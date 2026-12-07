import type { Row, SheetData } from "write-excel-file/browser";
import { conIva, montoIva } from "./formato";

export interface LineaExportable {
  barcode: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  stock?: string;
}

export interface GrupoExportable {
  proveedor: string;
  lineas: LineaExportable[];
}

export interface PendienteExportable {
  barcode: string;
  nombre: string;
  cantidad: number;
  motivo: string;
}

export interface PedidoExportable {
  titulo: string;
  fecha: Date;
  grupos: GrupoExportable[];
  pendientes?: PendienteExportable[];
  ahorro?: number;
}

const FORMATO_CLP = '"$"#,##0';
const NO_PERMITIDOS = /[\\/?*[\]:]/g;

function encabezados(titulos: string[]): Row {
  return titulos.map((value) => ({ value, fontWeight: "bold", backgroundColor: "#E2E8F0" }));
}

function nombreHoja(nombre: string, usados: Set<string>): string {
  const base = nombre.replace(NO_PERMITIDOS, " ").trim().slice(0, 28) || "Proveedor";
  let candidato = base;
  for (let i = 2; usados.has(candidato.toLowerCase()); i++) candidato = `${base} ${i}`;
  usados.add(candidato.toLowerCase());
  return candidato;
}

function totalGrupo(grupo: GrupoExportable): number {
  return grupo.lineas.reduce((s, l) => s + l.precioUnitario * l.cantidad, 0);
}

function sumarLineas(lineas: LineaExportable[]): LineaExportable[] {
  const suma = new Map<string, LineaExportable>();
  for (const l of lineas) {
    const previa = suma.get(l.barcode);
    suma.set(l.barcode, previa ? { ...previa, cantidad: previa.cantidad + l.cantidad } : { ...l });
  }
  return [...suma.values()];
}

export function textoParaCopiar(grupo: GrupoExportable): string {
  return [
    ["EAN", "Producto", "Cantidad"].join("\t"),
    ...sumarLineas(grupo.lineas).map((l) => [l.barcode, l.nombre, l.cantidad].join("\t")),
  ].join("\n");
}

export function textoParaMediven(grupo: GrupoExportable): string {
  return [
    ["BARCODE", "DESCRIPCION", "CANTIDAD"].join("\t"),
    ...sumarLineas(grupo.lineas).map((l) => [l.barcode, l.nombre.replace(/[\t\n]/g, " "), l.cantidad].join("\t")),
  ].join("\n");
}

export function nombreArchivo(fecha: Date, sufijo = ""): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(fecha);
  return `pedido_${dia}${sufijo}.xlsx`;
}

export async function descargarPedidoExcel(pedido: PedidoExportable, archivo: string): Promise<void> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");
  const usados = new Set<string>(["resumen"]);
  const total = pedido.grupos.reduce((s, g) => s + totalGrupo(g), 0);

  const fecha = new Intl.DateTimeFormat("es-CL", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Santiago",
  }).format(pedido.fecha);

  const filas = pedido.grupos
    .flatMap((g) => g.lineas.map((l) => ({ ...l, proveedor: g.proveedor })))
    .sort((x, y) => x.proveedor.localeCompare(y.proveedor, "es") || x.nombre.localeCompare(y.nombre, "es"));

  const resumen: SheetData = [
    [{ value: pedido.titulo, fontWeight: "bold", fontSize: 14 }],
    [{ value: `Generado: ${fecha}` }],
    [],
    encabezados(["Producto", "Proveedor", "Cantidad", "Precio neto", "Subtotal neto", "EAN"]),
    ...filas.map((l): Row => [
      { value: l.nombre },
      { value: l.proveedor },
      { value: l.cantidad, type: Number },
      { value: l.precioUnitario, type: Number, format: FORMATO_CLP },
      { value: l.precioUnitario * l.cantidad, type: Number, format: FORMATO_CLP },
      { value: l.barcode, type: String },
    ]),
    [
      { value: "Total neto", fontWeight: "bold" },
      null,
      { value: filas.reduce((s, l) => s + l.cantidad, 0), type: Number, fontWeight: "bold" },
      null,
      { value: total, type: Number, format: FORMATO_CLP, fontWeight: "bold" },
    ],
    [{ value: "IVA (19 %)" }, null, null, null, { value: montoIva(total), type: Number, format: FORMATO_CLP }],
    [
      { value: "Total con IVA", fontWeight: "bold" },
      null,
      null,
      null,
      { value: conIva(total), type: Number, format: FORMATO_CLP, fontWeight: "bold" },
    ],
  ];
  if (pedido.ahorro && pedido.ahorro > 0) {
    resumen.push([
      { value: "Ahorro vs. el más caro" },
      null,
      null,
      null,
      { value: pedido.ahorro, type: Number, format: FORMATO_CLP },
    ]);
  }
  if (pedido.pendientes?.length) {
    resumen.push(
      [],
      [{ value: `${pedido.pendientes.length} producto(s) sin stock suficiente no incluidos: ver hoja "Sin stock".` }]
    );
  }

  const conStock = pedido.grupos.some((g) => g.lineas.some((l) => l.stock !== undefined));
  const hojas = [
    { sheet: "Resumen", data: resumen, columns: [{ width: 48 }, { width: 20 }, { width: 11 }, { width: 13 }, { width: 14 }, { width: 16 }] },
    ...pedido.grupos.map((g) => ({
      sheet: nombreHoja(g.proveedor, usados),
      stickyRowsCount: 1,
      columns: [{ width: 16 }, { width: 48 }, { width: 10 }, { width: 14 }, { width: 14 }, ...(conStock ? [{ width: 16 }] : [])],
      data: [
        encabezados(["EAN", "Producto", "Cantidad", "Precio neto", "Subtotal neto", ...(conStock ? ["Stock"] : [])]),
        ...g.lineas.map((l): Row => [
          { value: l.barcode, type: String },
          { value: l.nombre },
          { value: l.cantidad, type: Number },
          { value: l.precioUnitario, type: Number, format: FORMATO_CLP },
          { value: l.precioUnitario * l.cantidad, type: Number, format: FORMATO_CLP },
          ...(conStock ? [{ value: l.stock ?? "" }] : []),
        ]),
        [
          null,
          { value: "Total neto", fontWeight: "bold" },
          { value: g.lineas.reduce((s, l) => s + l.cantidad, 0), type: Number, fontWeight: "bold" },
          null,
          { value: totalGrupo(g), type: Number, format: FORMATO_CLP, fontWeight: "bold" },
        ],
        [null, { value: "IVA (19 %)" }, null, null, { value: montoIva(totalGrupo(g)), type: Number, format: FORMATO_CLP }],
        [
          null,
          { value: "Total con IVA", fontWeight: "bold" },
          null,
          null,
          { value: conIva(totalGrupo(g)), type: Number, format: FORMATO_CLP, fontWeight: "bold" },
        ],
      ] as SheetData,
    })),
    ...(pedido.pendientes?.length
      ? [
          {
            sheet: nombreHoja("Sin stock", usados),
            stickyRowsCount: 1,
            columns: [{ width: 16 }, { width: 48 }, { width: 10 }, { width: 40 }],
            data: [
              encabezados(["EAN", "Producto", "Cantidad", "Motivo"]),
              ...pedido.pendientes.map((p): Row => [
                { value: p.barcode, type: String },
                { value: p.nombre },
                { value: p.cantidad, type: Number },
                { value: p.motivo },
              ]),
            ] as SheetData,
          },
        ]
      : []),
  ];

  await writeXlsxFile(hojas).toFile(archivo);
}
