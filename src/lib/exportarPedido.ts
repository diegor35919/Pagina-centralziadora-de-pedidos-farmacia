import type { Row, SheetData } from "write-excel-file/browser";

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

export function textoParaCopiar(grupo: GrupoExportable): string {
  return [
    ["EAN", "Producto", "Cantidad"].join("\t"),
    ...grupo.lineas.map((l) => [l.barcode, l.nombre, l.cantidad].join("\t")),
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

  const resumen: SheetData = [
    [{ value: pedido.titulo, fontWeight: "bold", fontSize: 14 }],
    [{ value: `Generado: ${fecha}` }],
    [],
    encabezados(["Proveedor", "Productos", "Unidades", "Total"]),
    ...pedido.grupos.map((g): Row => [
      { value: g.proveedor },
      { value: g.lineas.length, type: Number },
      { value: g.lineas.reduce((s, l) => s + l.cantidad, 0), type: Number },
      { value: totalGrupo(g), type: Number, format: FORMATO_CLP },
    ]),
    [
      { value: "Total", fontWeight: "bold" },
      null,
      null,
      { value: total, type: Number, format: FORMATO_CLP, fontWeight: "bold" },
    ],
  ];
  if (pedido.ahorro && pedido.ahorro > 0) {
    resumen.push([
      { value: "Ahorro vs. el más caro" },
      null,
      null,
      { value: pedido.ahorro, type: Number, format: FORMATO_CLP },
    ]);
  }
  resumen.push(
    [],
    [{ value: "Productos", fontWeight: "bold", fontSize: 12 }],
    encabezados(["Producto", "Proveedor", "Cantidad", "Subtotal", "Precio unit.", "EAN"]),
    ...pedido.grupos
      .flatMap((g) => g.lineas.map((l) => ({ ...l, proveedor: g.proveedor })))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es") || a.proveedor.localeCompare(b.proveedor, "es"))
      .map((l): Row => [
        { value: l.nombre },
        { value: l.proveedor },
        { value: l.cantidad, type: Number },
        { value: l.precioUnitario * l.cantidad, type: Number, format: FORMATO_CLP },
        { value: l.precioUnitario, type: Number, format: FORMATO_CLP },
        { value: l.barcode, type: String },
      ])
  );
  if (pedido.pendientes?.length) {
    resumen.push(
      [],
      [{ value: "Sin stock suficiente (no incluidos en el total)", fontWeight: "bold", fontSize: 12 }],
      encabezados(["Producto", "Motivo", "Cantidad", "", "", "EAN"]),
      ...pedido.pendientes.map((p): Row => [
        { value: p.nombre },
        { value: p.motivo },
        { value: p.cantidad, type: Number },
        null,
        null,
        { value: p.barcode, type: String },
      ])
    );
  }

  const conStock = pedido.grupos.some((g) => g.lineas.some((l) => l.stock !== undefined));
  const hojas = [
    { sheet: "Resumen", data: resumen, columns: [{ width: 48 }, { width: 22 }, { width: 11 }, { width: 14 }, { width: 13 }, { width: 16 }] },
    ...pedido.grupos.map((g) => ({
      sheet: nombreHoja(g.proveedor, usados),
      stickyRowsCount: 1,
      columns: [{ width: 16 }, { width: 48 }, { width: 10 }, { width: 14 }, { width: 14 }, ...(conStock ? [{ width: 16 }] : [])],
      data: [
        encabezados(["EAN", "Producto", "Cantidad", "Precio unit.", "Subtotal", ...(conStock ? ["Stock"] : [])]),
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
          { value: "Total", fontWeight: "bold" },
          { value: g.lineas.reduce((s, l) => s + l.cantidad, 0), type: Number, fontWeight: "bold" },
          null,
          { value: totalGrupo(g), type: Number, format: FORMATO_CLP, fontWeight: "bold" },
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
