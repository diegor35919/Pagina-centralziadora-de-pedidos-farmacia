import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_LINEAS_LISTA, interpretarLista, sumarPorBarcode } from "./lista";

describe("interpretarLista", () => {
  it("lee columnas copiadas desde Excel (tabulación) y omite el encabezado", () => {
    const r = interpretarLista("EAN\tProducto\tCantidad\n7800000000017\tParacetamol 500 mg x 16\t10\n");
    assert.equal(r.length, 1);
    assert.equal(r[0].ean, "7800000000017");
    assert.equal(r[0].cantidad, 10);
    assert.equal(r[0].nombre, null);
  });

  it("acepta punto y coma y comas como separador", () => {
    const r = interpretarLista("7800000000017;5\n7800000000024,3");
    assert.deepEqual(
      r.map((l) => [l.ean, l.cantidad]),
      [
        ["7800000000017", 5],
        ["7800000000024", 3],
      ]
    );
  });

  it("acepta EAN y cantidad separados por espacio", () => {
    const r = interpretarLista("7800000000017 12");
    assert.equal(r[0].ean, "7800000000017");
    assert.equal(r[0].cantidad, 12);
  });

  it("usa cantidad 1 si no viene", () => {
    const r = interpretarLista("7800000000017");
    assert.equal(r[0].cantidad, 1);
    assert.equal(r[0].cantidadValida, true);
  });

  it("no confunde la dosis del nombre con la cantidad", () => {
    const r = interpretarLista("Paracetamol 500 mg");
    assert.equal(r[0].ean, null);
    assert.equal(r[0].nombre, "Paracetamol 500 mg");
    assert.equal(r[0].cantidad, 1);
  });

  it("lee nombre y cantidad en columnas", () => {
    const r = interpretarLista("Paracetamol 500 mg\t20");
    assert.equal(r[0].nombre, "Paracetamol 500 mg");
    assert.equal(r[0].cantidad, 20);
  });

  it("acepta cantidades con decimales en cero que vienen de Excel", () => {
    const r = interpretarLista("7800000000017\t10.00");
    assert.equal(r[0].cantidad, 10);
  });

  it("marca cantidades fuera de rango", () => {
    const r = interpretarLista("7800000000017\t0\n7800000000024\t50000");
    assert.deepEqual(
      r.map((l) => l.cantidadValida),
      [false, false]
    );
  });

  it("ignora líneas vacías y conserva el número de línea", () => {
    const r = interpretarLista("\n7800000000017\t2\n\n   \n7800000000024\t3");
    assert.deepEqual(
      r.map((l) => l.linea),
      [2, 5]
    );
  });

  it("limita la cantidad de líneas", () => {
    const texto = Array.from({ length: MAX_LINEAS_LISTA + 20 }, (_, i) => `${7800000000000 + i}\t1`).join("\n");
    assert.equal(interpretarLista(texto).length, MAX_LINEAS_LISTA);
  });
});

describe("sumarPorBarcode", () => {
  it("suma productos repetidos sin pasar el máximo", () => {
    assert.deepEqual(
      sumarPorBarcode([
        { barcode: "A", cantidad: 2 },
        { barcode: "B", cantidad: 1 },
        { barcode: "A", cantidad: 9998 },
      ]),
      [
        { barcode: "A", cantidad: 9999 },
        { barcode: "B", cantidad: 1 },
      ]
    );
  });
});
