/**
 * Tipos globales del Cotizador B2B para Farmacia
 */

// ---------------------------------------------------------------------------
// Tablas de base de datos
// ---------------------------------------------------------------------------

export interface Producto {
  barcode: string;
  nombre_comercial: string;
}

export interface Proveedor {
  id_proveedor: number;
  nombre: string;
  url_portal: string | null;
}

export interface ProductoProveedor {
  id: number;
  barcode: string;
  id_proveedor: number;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
}

// ---------------------------------------------------------------------------
// Resultado de la query de cotización (JOIN de las 3 tablas)
// ---------------------------------------------------------------------------

export interface ResultadoCotizacion {
  barcode: string;
  nombre_comercial: string;
  nombre_proveedor: string;
  url_portal: string | null;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
}

// ---------------------------------------------------------------------------
// Resultado agrupado por producto (lo que muestra el cotizador)
// ---------------------------------------------------------------------------

export interface OfertaProveedor {
  id_proveedor: number;
  nombre_proveedor: string;
  url_portal: string | null;
  precio_final: number;
  stock: number;
  fecha_actualizacion: string;
}

export interface ProductoCotizado {
  barcode: string;
  nombre_comercial: string;
  /** Ofertas ordenadas de menor a mayor precio. */
  ofertas: OfertaProveedor[];
}

export interface ResultadoBusqueda {
  productos: ProductoCotizado[];
  /** true si había más coincidencias que el máximo mostrado. */
  truncado: boolean;
  aproximado?: boolean;
}

// ---------------------------------------------------------------------------
// Stock en vivo (consulta directa al portal del proveedor al buscar)
// ---------------------------------------------------------------------------

export interface StockEnVivo {
  stock: number;
  /** Precio actual; null si el portal no lo informó (se mantiene el del ETL). */
  precio: number | null;
}

export interface ResultadoStockEnVivo {
  /** Nombre del proveedor consultado (como aparece en la tabla proveedores). */
  proveedor: string;
  /** Stock y precio por EAN. Los EAN sin mapeo no aparecen. */
  porBarcode: Record<string, StockEnVivo>;
  /** Momento de la consulta (ISO, UTC). */
  consultadoEn: string;
}

export type OfertaPedido = OfertaProveedor;

export interface ItemPedido {
  id: number;
  barcode: string;
  nombre_comercial: string;
  cantidad: number;
  id_proveedor_fijado: number | null;
  precio_al_agregar: number | null;
  ofertas: OfertaPedido[];
}

export interface PedidoBorrador {
  id: number | null;
  nombre: string | null;
  items: ItemPedido[];
}

export interface ProductoResuelto {
  barcode: string;
  nombre_comercial: string;
  mejor_precio: number | null;
  mejor_proveedor: string | null;
}

export type ResolucionLinea =
  | { estado: "encontrado"; producto: ProductoResuelto }
  | { estado: "ambiguo"; opciones: ProductoResuelto[] }
  | { estado: "no_encontrado" };

export interface ResultadoAgregarVarios {
  agregados: number;
  omitidos: { barcode: string; motivo: "no_existe" | "limite" | "error" }[];
}

export interface LineaCarrito {
  barcode: string;
  cantidad: number;
}

export interface ResultadoLineaCarrito {
  barcode: string;
  estado: "agregado" | "no_disponible" | "error";
  cantidad?: number;
  mensaje?: string;
}

export interface ResultadoCarrito {
  proveedor: string;
  urlCarrito: string;
  lineas: ResultadoLineaCarrito[];
}

export interface LineaPedidoCerrado {
  barcode: string;
  nombre_producto: string;
  nombre_proveedor: string;
  cantidad: number;
  precio_unitario: number;
}

export interface PedidoCerrado {
  id: number;
  nombre: string | null;
  estado: "pedido" | "anulado";
  cerrado_en: string;
  cerrado_por: string | null;
  anulado_en: string | null;
  anulado_por: string | null;
  lineas: LineaPedidoCerrado[];
}

// ---------------------------------------------------------------------------
// Estado de la búsqueda en el componente
// ---------------------------------------------------------------------------

export type EstadoBusqueda = "idle" | "loading" | "success" | "error";

export interface EstadoBusquedaState {
  status: EstadoBusqueda;
  resultados: ResultadoCotizacion[];
  error: string | null;
  termino: string;
}

// ---------------------------------------------------------------------------
// Respuesta estandarizada de Server Actions
// ---------------------------------------------------------------------------

export interface ActionResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}
