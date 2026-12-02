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
