import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { repartirPedido } from "./pedido";
import type { ItemPedido, OfertaPedido, ResultadoStockEnVivo } from "../types";

const ahora = new Date().toISOString();
const haceDosDias = new Date(Date.now() - 50 * 3_600_000).toISOString();

function oferta(id: number, nombre: string, precio: number, stock: number, fecha = ahora): OfertaPedido {
  return {
    id_proveedor: id,
    nombre_proveedor: nombre,
    url_portal: null,
    precio_final: precio,
    stock,
    fecha_actualizacion: fecha,
  };
}

let siguienteId = 0;

function item(
  barcode: string,
  cantidad: number,
  ofertas: OfertaPedido[],
  fijado: number | null = null,
  precioAlAgregar: number | null = null
): ItemPedido {
  siguienteId += 1;
  return {
    id: siguienteId,
    barcode,
    nombre_comercial: barcode,
    cantidad,
    id_proveedor_fijado: fijado,
    precio_al_agregar: precioAlAgregar,
    ofertas,
  };
}

function enVivo(proveedor: string, barcode: string, stock: number, precio: number | null) {
  const resultado: ResultadoStockEnVivo = {
    proveedor,
    consultadoEn: ahora,
    porBarcode: { [barcode]: { stock, precio } },
  };
  return { [proveedor]: resultado };
}

describe("repartirPedido", () => {
  it("el mismo producto pedido a varios proveedores queda en cada uno", () => {
    const ofertas = [
      oferta(3, "Provefarma", 5710, 24),
      oferta(4, "Gava", 5867, 194),
      oferta(1, "Mediven", 5932, 100),
      oferta(2, "Global Pharma", 5970, 950),
    ];
    const r = repartirPedido([
      item("XUMADOL", 4, ofertas, 3),
      item("XUMADOL", 4, ofertas, 4),
      item("XUMADOL", 4, ofertas, 1),
      item("XUMADOL", 4, ofertas, 2),
    ]);
    assert.equal(r.grupos.length, 4);
    assert.ok(r.grupos.every((g) => g.lineas.length === 1 && g.lineas[0].cantidad === 4 && g.lineas[0].fijado));
    assert.equal(new Set(r.grupos.flatMap((g) => g.lineas.map((l) => l.itemId))).size, 4);
  });

  it("una línea automática y otra elegida a mano del mismo producto se mantienen separadas", () => {
    const ofertas = [oferta(4, "Gava", 11511, 160), oferta(3, "Provefarma", 12455, 12)];
    const r = repartirPedido([item("NASTIZOL", 5, ofertas), item("NASTIZOL", 10, ofertas, 3)]);
    const gava = r.grupos.find((g) => g.proveedor === "Gava");
    const provefarma = r.grupos.find((g) => g.proveedor === "Provefarma");
    assert.equal(gava?.lineas[0].cantidad, 5);
    assert.equal(gava?.lineas[0].fijado, false);
    assert.equal(provefarma?.lineas[0].cantidad, 10);
    assert.equal(provefarma?.lineas[0].fijado, true);
  });

  it("asigna al más barato con stock y calcula total y ahorro", () => {
    const r = repartirPedido([item("A", 5, [oferta(3, "Provefarma", 100, 10), oferta(4, "Gava", 120, 50)])]);
    assert.equal(r.grupos.length, 1);
    assert.equal(r.grupos[0].proveedor, "Provefarma");
    assert.equal(r.total, 500);
    assert.equal(r.ahorro, 100);
  });

  it("si el más barato no alcanza, usa el siguiente que tenga la cantidad completa", () => {
    const r = repartirPedido([item("B", 20, [oferta(3, "Provefarma", 100, 8), oferta(4, "Gava", 120, 50)])]);
    assert.equal(r.grupos.length, 1);
    assert.equal(r.grupos[0].proveedor, "Gava");
    assert.equal(r.grupos[0].lineas[0].dividido, false);
  });

  it("divide entre proveedores y deja el faltante pendiente", () => {
    const r = repartirPedido([
      item("C", 20, [
        oferta(3, "Provefarma", 100, 8),
        oferta(4, "Gava", 120, 5),
        oferta(2, "Global Pharma", 130, 4),
      ]),
    ]);
    assert.equal(r.grupos.length, 3);
    assert.ok(r.grupos.every((g) => g.lineas[0].dividido));
    assert.equal(r.pendientes.length, 1);
    assert.equal(r.pendientes[0].motivo, "faltante");
    assert.equal(r.pendientes[0].cantidad, 3);
  });

  it("deja pendiente lo que nadie tiene en stock", () => {
    const r = repartirPedido([item("D", 2, [oferta(3, "Provefarma", 100, 0), oferta(4, "Gava", 120, 0)])]);
    assert.equal(r.grupos.length, 0);
    assert.equal(r.pendientes[0].motivo, "sin_stock");
    assert.equal(r.total, 0);
  });

  it("deja pendiente un producto que ningún proveedor ofrece", () => {
    const r = repartirPedido([item("E", 2, [])]);
    assert.equal(r.pendientes[0].motivo, "sin_stock");
    assert.equal(r.pendientes[0].ofertas.length, 0);
  });

  it("considera disponible a Mediven, que no informa stock", () => {
    const r = repartirPedido([item("F", 500, [oferta(1, "Mediven", 90, 100), oferta(3, "Provefarma", 100, 1000)])]);
    assert.equal(r.grupos[0].proveedor, "Mediven");
    assert.equal(r.grupos[0].lineas[0].stockConocido, false);
  });

  it("respeta el proveedor elegido a mano aunque no tenga stock suficiente", () => {
    const r = repartirPedido([item("G", 10, [oferta(3, "Provefarma", 100, 2), oferta(4, "Gava", 120, 50)], 3)]);
    assert.equal(r.grupos[0].proveedor, "Provefarma");
    assert.equal(r.grupos[0].lineas[0].fijado, true);
    assert.equal(r.grupos[0].lineas[0].fijadoSinStock, true);
    assert.equal(r.pendientes.length, 0);
  });

  it("respeta el proveedor elegido a mano aunque sea más caro", () => {
    const r = repartirPedido([item("G2", 1, [oferta(3, "Provefarma", 100, 5), oferta(4, "Gava", 120, 5)], 4)]);
    assert.equal(r.grupos[0].proveedor, "Gava");
    assert.equal(r.grupos[0].lineas[0].fijadoSinStock, false);
    assert.equal(r.ahorro, 0);
  });

  it("reasigna si el proveedor elegido ya no ofrece el producto", () => {
    const r = repartirPedido([item("H", 1, [oferta(4, "Gava", 120, 50)], 3)]);
    assert.equal(r.grupos[0].proveedor, "Gava");
    assert.equal(r.grupos[0].lineas[0].fijadoNoDisponible, true);
  });

  it("con precios iguales prefiere un proveedor que ya está en el pedido", () => {
    const r = repartirPedido([
      item("I1", 1, [oferta(4, "Gava", 100, 5)]),
      item("I2", 1, [oferta(3, "Provefarma", 100, 5), oferta(4, "Gava", 100, 5)]),
    ]);
    assert.equal(r.grupos.length, 1);
    assert.equal(r.grupos[0].proveedor, "Gava");
  });

  it("avisa si el precio cambió desde que se agregó", () => {
    const r = repartirPedido([item("J", 1, [oferta(3, "Provefarma", 110, 5)], null, 100)]);
    assert.equal(r.grupos[0].lineas[0].variacionPrecio, 10);
  });

  it("marca los datos con más de 24 horas", () => {
    const r = repartirPedido([item("K", 1, [oferta(2, "Global Pharma", 100, 5, haceDosDias)])]);
    assert.equal(r.grupos[0].lineas[0].datoAntiguo, true);
  });

  it("usa el stock en vivo: sin stock en el portal pasa al siguiente", () => {
    const r = repartirPedido(
      [item("L", 5, [oferta(3, "Provefarma", 100, 10), oferta(4, "Gava", 120, 50)])],
      enVivo("Provefarma", "L", 0, 95)
    );
    assert.equal(r.grupos[0].proveedor, "Gava");
  });

  it("usa el precio en vivo para elegir", () => {
    const r = repartirPedido(
      [item("M", 5, [oferta(3, "Provefarma", 100, 10), oferta(4, "Gava", 99, 50)])],
      enVivo("Gava", "M", 50, 130)
    );
    assert.equal(r.grupos[0].proveedor, "Provefarma");
  });

  it("ordena los grupos por total y suma el total general", () => {
    const r = repartirPedido([
      item("N1", 1, [oferta(3, "Provefarma", 100, 5)]),
      item("N2", 10, [oferta(4, "Gava", 50, 50)]),
    ]);
    assert.deepEqual(
      r.grupos.map((g) => g.proveedor),
      ["Gava", "Provefarma"]
    );
    assert.equal(r.total, 600);
  });
});
